"""Weekly Shopee curation pre-bank scanner (NON-allowlist stores).

Scans ``productOfferV2`` for canonical SKUs, ignores shops already in
``shopee_official_shops.json`` (handled by the automatic track), and upserts
candidates into the isolated ``shopee_candidates`` table — NEVER into ``offers``.

Promotion / lifecycle rules:
- New candidate -> ``status = 'pendente'``.
- Previously ``rejeitado`` that reappears -> ``status = 'pendente'`` with
  ``reappeared_after_rejection = true`` (never auto-enters catalog).
- Previously ``aprovado`` missing from the source for ``EXPIRE_AFTER_DAYS = 7``
  consecutive days -> ``status = 'expirado'`` (leaves automatic sync).
- Emits a curation summary report (JSON + Markdown) prioritizing SKU matches,
  highest commission, and stock >= 3 when available (currently absent in API).
"""
from __future__ import annotations

import json
import logging
import sys
import time
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path

import httpx

from adapters.shopee import (
    SHOPEE_GRAPHQL_URL,
    ShopeeAdapter,
    ShopeeSyncStats,
    build_auth_header,
    is_shopee_sync_enabled,
    match_shopee_node,
)

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("pcb.scan_shopee_candidates")

ALLOWLIST_PATH = Path(__file__).resolve().parent / "shopee_official_shops.json"
EXPIRE_AFTER_DAYS = 7

_QUERY = """query ProductOfferV2($keyword: String, $page: Int, $limit: Int) {
  productOfferV2(keyword: $keyword, page: $page, limit: $limit) {
    nodes {
      itemId
      shopId
      productName
      commissionRate
      commission
      price
      priceMin
      priceMax
      sales
      ratingStar
      productLink
      offerLink
      shopName
      shopType
    }
  }
}"""


def load_allowlist_shop_ids(path: Path = ALLOWLIST_PATH) -> set[int]:
    if not path.exists():
        return set()
    data = json.loads(path.read_text(encoding="utf-8"))
    return {
        int(entry["shop_id"])
        for entry in (data.get("shops") or [])
        if entry.get("active", True) and entry.get("shop_id") is not None
    }


def _dec(val: object) -> Decimal | None:
    if val is None or val == "":
        return None
    try:
        return Decimal(str(val))
    except (InvalidOperation, ValueError):
        return None


def _upsert_candidate(cur, node: dict, matched_sku: str | None, match_method: str) -> str:
    shop_id = int(node["shopId"])
    item_id = int(node["itemId"])
    cur.execute(
        "SELECT id, status FROM shopee_candidates WHERE shop_id=%s AND item_id=%s",
        (shop_id, item_id),
    )
    row = cur.fetchone()
    price = _dec(node.get("price"))
    if price is None or price <= 0:
        return "skipped"

    if row is None:
        cur.execute(
            """
            INSERT INTO shopee_candidates (
              shop_id, item_id, shop_name, title,
              price_brl, price_min_brl, price_max_brl,
              commission_rate, commission_brl, rating_star, sales, stock_qty,
              product_link, offer_link, matched_sku, match_method,
              status, reappeared_after_rejection, first_seen_at, last_seen_at,
              missing_streak_days
            ) VALUES (
              %s, %s, %s, %s,
              %s, %s, %s,
              %s, %s, %s, %s, NULL,
              %s, %s, %s, %s,
              'pendente', false, NOW(), NOW(), 0
            )
            """,
            (
                shop_id, item_id, node.get("shopName"), str(node.get("productName") or ""),
                price, _dec(node.get("priceMin")), _dec(node.get("priceMax")),
                _dec(node.get("commissionRate")), _dec(node.get("commission")),
                _dec(node.get("ratingStar")), node.get("sales"),
                str(node.get("productLink") or ""), node.get("offerLink"),
                matched_sku, match_method,
            ),
        )
        return "new"

    cand_id, current_status = row
    reappeared = current_status == "rejeitado"
    next_status = "pendente" if reappeared else current_status
    cur.execute(
        """
        UPDATE shopee_candidates
           SET shop_name=%s,
               title=%s,
               price_brl=%s,
               price_min_brl=%s,
               price_max_brl=%s,
               commission_rate=%s,
               commission_brl=%s,
               rating_star=%s,
               sales=%s,
               product_link=%s,
               offer_link=%s,
               matched_sku=%s,
               match_method=%s,
               status=%s,
               reappeared_after_rejection=(reappeared_after_rejection OR %s),
               last_seen_at=NOW(),
               missing_streak_days=0
         WHERE id=%s
        """,
        (
            node.get("shopName"), str(node.get("productName") or ""),
            price, _dec(node.get("priceMin")), _dec(node.get("priceMax")),
            _dec(node.get("commissionRate")), _dec(node.get("commission")),
            _dec(node.get("ratingStar")), node.get("sales"),
            str(node.get("productLink") or ""), node.get("offerLink"),
            matched_sku, match_method, next_status, reappeared, cand_id,
        ),
    )
    return "reappeared" if reappeared else "updated"


def run_scan(report_dir: Path | None = None) -> dict:
    if not is_shopee_sync_enabled():
        log.info("scan_shopee_candidates: SHOPEE_SYNC_ENABLED=false; saindo.")
        return {"enabled": False}

    import os
    from seed.catalog_data import build_products
    from seed.run_seed import _connect

    app_id = os.environ.get("SHOPEE_APP_ID", "").strip()
    secret = os.environ.get("SHOPEE_APP_SECRET", "").strip()
    if not app_id or not secret:
        raise RuntimeError("SHOPEE_APP_ID / SHOPEE_APP_SECRET ausentes.")

    allowlist = load_allowlist_shop_ids()
    catalog = [p for p in build_products() if p.get("sku") != "cooler-stock-amd"]
    seen_pairs: set[tuple[int, int]] = set()
    counts = {"new": 0, "updated": 0, "reappeared": 0, "matched_sku": 0, "expired": 0, "skipped_allowlist": 0}
    top_candidates: list[dict] = []

    conn = _connect()
    try:
        with conn, conn.cursor() as cur, httpx.Client(timeout=20.0) as client:
            for prod in catalog:
                payload = json.dumps(
                    {"query": _QUERY, "variables": {"keyword": prod["name"], "page": 1, "limit": 10}},
                    separators=(",", ":"),
                )
                nodes = None
                for attempt in range(1, 4):
                    time.sleep(0.25 if attempt == 1 else 0.8 * (2 ** (attempt - 2)))
                    headers = {
                        "Content-Type": "application/json",
                        "Authorization": build_auth_header(app_id, secret, payload),
                    }
                    try:
                        resp = client.post(SHOPEE_GRAPHQL_URL, content=payload, headers=headers)
                        resp.raise_for_status()
                        body = resp.json()
                        if body.get("errors"):
                            if attempt < 3 and any("10000" in str(e) for e in body["errors"]):
                                continue
                            raise RuntimeError(str(body["errors"][0].get("message", "GraphQL error")))
                        nodes = (((body.get("data") or {}).get("productOfferV2") or {}).get("nodes")) or []
                        break
                    except Exception as exc:
                        if attempt >= 3:
                            log.warning("Erro varrendo %s: %s", prod["sku"], exc)
                if nodes is None:
                    continue

                for node in nodes:
                    shop_id = node.get("shopId")
                    item_id = node.get("itemId")
                    if shop_id is None or item_id is None:
                        continue
                    if int(shop_id) in allowlist:
                        counts["skipped_allowlist"] += 1
                        continue
                    seen_pairs.add((int(shop_id), int(item_id)))

                    tmp_stats = ShopeeSyncStats(enabled=True)
                    matched = match_shopee_node(node, [prod], tmp_stats)
                    matched_sku = matched[0] if matched else None
                    match_method = "deterministic_title" if matched else "none"
                    if matched_sku:
                        counts["matched_sku"] += 1

                    outcome = _upsert_candidate(cur, node, matched_sku, match_method)
                    if outcome in counts:
                        counts[outcome] += 1

            # Expire approved candidates missing for >= EXPIRE_AFTER_DAYS consecutive days
            cur.execute(
                """
                UPDATE shopee_candidates
                   SET missing_streak_days = GREATEST(
                       missing_streak_days,
                       EXTRACT(DAY FROM (NOW() - last_seen_at))::int
                   ),
                   status = CASE
                       WHEN status = 'aprovado'
                            AND EXTRACT(DAY FROM (NOW() - last_seen_at)) >= %s
                       THEN 'expirado'
                       ELSE status
                   END
                 WHERE status IN ('aprovado', 'pendente')
                   AND last_seen_at < NOW() - INTERVAL '1 day'
                RETURNING id, status
                """,
                (EXPIRE_AFTER_DAYS,),
            )
            counts["expired"] = sum(1 for _cid, st in cur.fetchall() if st == "expirado")

            # Top candidates for human batch approval (stock >=3 signal absent in API)
            cur.execute(
                """
                SELECT shop_id, item_id, shop_name, matched_sku, price_brl,
                       commission_rate, commission_brl, rating_star, stock_qty,
                       reappeared_after_rejection, product_link, title
                  FROM shopee_candidates
                 WHERE status = 'pendente'
                 ORDER BY (matched_sku IS NOT NULL) DESC,
                          (COALESCE(stock_qty, 0) >= 3) DESC,
                          COALESCE(commission_brl, 0) DESC,
                          COALESCE(rating_star, 0) DESC
                 LIMIT 25
                """
            )
            for r in cur.fetchall():
                top_candidates.append({
                    "shop_id": r[0], "item_id": r[1], "shop_name": r[2],
                    "matched_sku": r[3], "price_brl": str(r[4]),
                    "commission_rate": str(r[5]) if r[5] is not None else None,
                    "commission_brl": str(r[6]) if r[6] is not None else None,
                    "rating_star": str(r[7]) if r[7] is not None else None,
                    "stock_qty": r[8],
                    "reappeared_after_rejection": r[9],
                    "product_link": r[10],
                    "title": r[11],
                })
    finally:
        conn.close()

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "stock_field_available": False,
        "expire_after_days": EXPIRE_AFTER_DAYS,
        "allowlist_shop_ids_skipped": sorted(allowlist),
        "counts": counts,
        "top_candidates": top_candidates,
    }
    if report_dir is not None:
        report_dir.mkdir(parents=True, exist_ok=True)
        (report_dir / "shopee_curation_latest.json").write_text(
            json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
        )
    log.info("scan_shopee_candidates concluido: %s", json.dumps(counts))
    return report


if __name__ == "__main__":
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    run_scan(out_dir)
