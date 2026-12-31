"""Re-match SOMENTE LEITURA da Secao B (shopee_candidates pendentes sem SKU).

NAO aprova, NAO rejeita, NAO altera nenhum candidato no banco.
Uso:
    python -m seed.rematch_wave_br_medio
"""
from __future__ import annotations

import json

from adapters.matcher import match_product
from seed.run_seed import _connect


def main() -> int:
    con = _connect()
    try:
        cur = con.cursor()
        cur.execute(
            "SELECT id, title, price_brl, shop_name, item_id "
            "FROM shopee_candidates WHERE status='pendente' AND matched_sku IS NULL ORDER BY id"
        )
        rows = cur.fetchall()
        cur.execute("SELECT sku, name, category, specs FROM products WHERE is_active")
        catalog = [
            {"sku": s, "name": n, "category": c, "specs": sp or {}}
            for s, n, c, sp in cur.fetchall()
        ]

        matched = []
        unmatched = 0
        for cid, title, price, shop_name, item_id in rows:
            p_val = float(price) if price is not None else 0.0
            m = match_product(title or "", p_val, catalog)
            if m:
                matched.append({
                    "id": cid,
                    "item_id": item_id,
                    "shop_name": shop_name,
                    "title": title,
                    "price_brl": p_val,
                    "matched_sku": m["sku"],
                })
            else:
                unmatched += 1
        print(json.dumps({
            "total_secao_b": len(rows),
            "matched_count": len(matched),
            "unmatched_count": unmatched,
            "matches": matched,
        }, ensure_ascii=False, indent=2))
        return 0
    finally:
        con.close()


if __name__ == "__main__":
    raise SystemExit(main())
