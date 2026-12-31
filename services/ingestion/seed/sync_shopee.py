"""Isolated Shopee catalog sync job (staging/local, flag-gated, no crown changes).

Usage:
    python -m seed.sync_shopee

Rules:
- Disabled by default (``SHOPEE_SYNC_ENABLED=false``): exits 0 with explicit
  "flag desligada" log and makes ZERO network/DB writes.
- Anti-"mente verde": when enabled, updating 0 offers is an ERROR (raises
  ``ShopeeEmptySyncError`` and exits with code 1), never silent success.
- Catalog only: never touches ``seed_curated_builds``, crowns, or ranking.
- Logs freshness (``collected_at``) and per-guard drop counts on every run.
"""
from __future__ import annotations

import json
import logging
import sys

from pathlib import Path

from adapters.shopee import (
    ShopeeAdapter,
    ShopeeEmptySyncError,
    ShopeeSyncStats,
    is_shopee_sync_enabled,
)

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("pcb.sync_shopee")

SHOPEE_MERCHANT_META = ("shopee", "Shopee", "api", "https://shopee.com.br")
ALLOWLIST_PATH = Path(__file__).resolve().parent / "shopee_official_shops.json"


def load_allowlist_shop_ids(path: Path = ALLOWLIST_PATH) -> set[int]:
    if not path.exists():
        return set()
    data = json.loads(path.read_text(encoding="utf-8"))
    return {
        int(entry["shop_id"])
        for entry in (data.get("shops") or [])
        if entry.get("active", True) and entry.get("shop_id") is not None
    }


def _load_approved_external_id_map(cur) -> dict[str, str]:
    cur.execute(
        """
        SELECT shop_id, item_id, matched_sku
          FROM shopee_candidates
         WHERE status = 'aprovado'
           AND matched_sku IS NOT NULL
        """
    )
    return {f"{sid}:{iid}": sku for sid, iid, sku in cur.fetchall()}


def _ensure_shopee_merchant(cur) -> int:
    slug, name, src, base_url = SHOPEE_MERCHANT_META
    cur.execute(
        """
        INSERT INTO merchants (slug, name, data_source, affiliate_base_url, is_active, last_sync_at)
        VALUES (%s, %s, %s, %s, true, NOW())
        ON CONFLICT (slug) DO UPDATE
          SET name=EXCLUDED.name,
              data_source=EXCLUDED.data_source,
              last_sync_at=NOW(),
              is_active=true
        RETURNING id
        """,
        (slug, name, src, base_url),
    )
    return cur.fetchone()[0]


def run_sync(adapter: ShopeeAdapter | None = None, *, dry_run: bool = False) -> ShopeeSyncStats:
    """Execute one Shopee catalog sync with anti-'mente verde' enforcement."""
    if adapter is None:
        if not is_shopee_sync_enabled():
            stats = ShopeeSyncStats(enabled=False)
            log.info("sync_shopee: SHOPEE_SYNC_ENABLED=false; saindo sem alterar banco.")
            return stats
        allowlist = load_allowlist_shop_ids()
        approved_map: dict[str, str] = {}
        if not dry_run:
            from seed.run_seed import _connect
            conn_tmp = _connect()
            try:
                with conn_tmp.cursor() as cur_tmp:
                    approved_map = _load_approved_external_id_map(cur_tmp)
            except Exception as exc:
                log.warning("sync_shopee: shopee_candidates indisponivel (%s); seguindo so com allowlist.", exc)
            finally:
                conn_tmp.close()
        adapter = ShopeeAdapter(
            enabled=True,
            allowed_shop_ids=allowlist,
            external_id_map=approved_map,
        )

    offers, stats = adapter.fetch_with_stats()
    if not stats.enabled:
        log.info("sync_shopee: flag desligada; saindo sem alterar banco.")
        return stats

    if not offers:
        log.error("sync_shopee: FALHA anti-mente-verde — 0 ofertas validas (%s)", json.dumps(stats.as_dict()))
        raise ShopeeEmptySyncError(
            "Shopee sync enabled but updated 0 valid offers."
        )

    if dry_run:
        stats.updated_offers = len(offers)
        log.info("sync_shopee (dry-run): %s", json.dumps(stats.as_dict()))
        return stats

    from seed.pricing import _variant_by_product
    from seed.run_seed import _connect
    from seed.sync_prices import _upsert_offer

    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("SELECT sku, id FROM products WHERE is_active")
            sku_to_id = {sku: pid for sku, pid in cur.fetchall()}
            vmap = _variant_by_product(cur)
            merch_id = _ensure_shopee_merchant(cur)

            persisted = 0
            for ro in offers:
                pid = sku_to_id.get(ro.product_sku)
                vid = vmap.get(pid) if pid is not None else None
                if pid is None or vid is None:
                    continue
                _upsert_offer(cur, vid, merch_id, ro)
                persisted += 1

            stats.updated_offers = persisted
            if persisted == 0:
                log.error(
                    "sync_shopee: FALHA anti-mente-verde — 0 ofertas persistidas (%s)",
                    json.dumps(stats.as_dict()),
                )
                raise ShopeeEmptySyncError(
                    "Shopee sync enabled but persisted 0 offers to DB."
                )

            log.info("sync_shopee concluido: %s", json.dumps(stats.as_dict()))
            return stats
    finally:
        conn.close()


def main() -> int:
    try:
        run_sync()
        return 0
    except ShopeeEmptySyncError as exc:
        log.error("%s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
