"""Sync real affiliate prices & product photos from KaBuM (Awin) + Mercado Livre.

Usage inside pcb_api:
    python -m seed.sync_prices

Safe to run on a cron before approvals arrive: when both adapters return 0
offers, sample ('amostra') offers are kept untouched so the site never breaks.
As soon as >=1 real offer lands, sample offers are deactivated and curated
builds (total_price_brl / fps_per_brl) are refreshed.
"""
from __future__ import annotations

import json
import logging
import sys

from adapters.base import RawOffer
from adapters.kabum import KabumAdapter
from adapters.mercadolivre import MercadoLivreAdapter
from adapters.terabyte import TerabyteAdapter
from seed.pricing import _variant_by_product, seed_curated_builds
from seed.run_seed import _connect

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("pcb.sync_prices")

_MERCHANT_META = {
    "kabum": ("KaBuM!", "feed", "https://www.kabum.com.br"),
    "mercadolivre": ("Mercado Livre", "api", "https://www.mercadolivre.com.br"),
    "terabyte": ("TerabyteShop", "feed", "https://www.terabyteshop.com.br"),
}


def _ensure_merchant(cur, slug: str) -> int:
    name, src, base_url = _MERCHANT_META[slug]
    cur.execute(
        """
        INSERT INTO merchants (slug, name, data_source, affiliate_base_url, is_active)
        VALUES (%s, %s, %s, %s, true)
        ON CONFLICT (slug) DO UPDATE
          SET name=EXCLUDED.name, data_source=EXCLUDED.data_source, is_active=true
        RETURNING id
        """,
        (slug, name, src, base_url),
    )
    return cur.fetchone()[0]


def _upsert_offer(cur, vid: int, merch_id: int, ro: RawOffer) -> None:
    cur.execute(
        "SELECT id, price_brl FROM offers WHERE variant_id=%s AND merchant_id=%s",
        (vid, merch_id),
    )
    existing = cur.fetchone()
    cur.execute(
        """
        INSERT INTO offers
          (variant_id, merchant_id, external_id, url, affiliate_url,
           price_brl, is_available, last_seen_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, NOW())
        ON CONFLICT (variant_id, merchant_id) DO UPDATE
          SET external_id=EXCLUDED.external_id,
              url=EXCLUDED.url,
              affiliate_url=EXCLUDED.affiliate_url,
              price_brl=EXCLUDED.price_brl,
              is_available=EXCLUDED.is_available,
              last_seen_at=NOW()
        RETURNING id
        """,
        (
            vid, merch_id, ro.external_id, ro.url, ro.affiliate_url,
            ro.price_brl, ro.in_stock,
        ),
    )
    offer_id = cur.fetchone()[0]
    if existing is None or existing[1] != ro.price_brl:
        cur.execute(
            "INSERT INTO price_history (offer_id, price_brl) VALUES (%s, %s)",
            (offer_id, ro.price_brl),
        )


def run() -> int:
    raw_offers: list[RawOffer] = []
    for adapter in (KabumAdapter(), MercadoLivreAdapter(), TerabyteAdapter()):
        try:
            raw_offers.extend(adapter.fetch())
        except Exception as exc:
            log.warning("Adapter %s falhou: %s", adapter.merchant_slug, exc)

    if not raw_offers:
        log.info("Nenhuma oferta real ainda (aguardando aprovações); mantendo estado atual.")
        return 0

    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("SELECT sku, id, specs FROM products WHERE is_active")
            rows = cur.fetchall()
            sku_to_id = {sku: pid for sku, pid, _ in rows}
            specs_by_id = {pid: (specs or {}) for _, pid, specs in rows}
            vmap = _variant_by_product(cur)

            merch_ids: dict[str, int] = {}
            synced = 0
            for ro in raw_offers:
                pid = sku_to_id.get(ro.product_sku)
                vid = vmap.get(pid) if pid is not None else None
                if pid is None or vid is None:
                    continue
                if ro.merchant_slug not in merch_ids:
                    merch_ids[ro.merchant_slug] = _ensure_merchant(cur, ro.merchant_slug)
                _upsert_offer(cur, vid, merch_ids[ro.merchant_slug], ro)
                synced += 1

                if ro.image_url and not specs_by_id.get(pid, {}).get("image_url"):
                    patch = json.dumps({"image_url": ro.image_url})
                    cur.execute(
                        "UPDATE products SET specs = specs || %s::jsonb, updated_at=NOW() WHERE id=%s",
                        (patch, pid),
                    )
                    specs_by_id[pid]["image_url"] = ro.image_url

            if synced > 0:
                cur.execute(
                    """
                    UPDATE offers o SET is_available = false
                    FROM merchants m
                    WHERE o.merchant_id = m.id AND m.slug = 'amostra' AND o.is_available
                    """
                )
                seed_curated_builds(cur, sku_to_id)
                log.info("Sync concluído: %d ofertas reais gravadas.", synced)
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(run())
