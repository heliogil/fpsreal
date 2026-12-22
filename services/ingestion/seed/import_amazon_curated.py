"""Importador idempotente do merchant Amazon link-only (amazon_curated.csv).

Uso:
    python -m seed.import_amazon_curated           # dry-run
    python -m seed.import_amazon_curated --apply   # grava no banco (idempotente)

Conformidade (Políticas do Programa de Associados Amazon, 14/04/2026):
- Enquanto a Creators API não estiver ativa (exige 10 vendas/30 dias), ofertas
  Amazon são ESTRITAMENTE link-only: nenhum preço, disponibilidade, imagem salva
  ou avaliação pode ser exposto em superfície pública.
- `preco_interno_brl` é gravado em `offers.price_brl` APENAS para uso interno de
  posicionamento relativo (regra 2b). Os routers públicos (`products.py`,
  `offers.py`), `crown_reis.py` e `best_by_budget.py` bloqueiam e omitem
  explicitamente `price_brl` e `in_stock` para `merchants.slug = 'amazon'`.
"""
from __future__ import annotations

import argparse
import csv
import os
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path

DEFAULT_CSV = Path(__file__).resolve().parent / "amazon_curated.csv"
MERCHANT_SLUG = "amazon"
MERCHANT_NAME = "Amazon"
REQUIRED_TAG = "reidofps-20"


def _connect():
    import psycopg2

    dsn = os.environ["DATABASE_URL"]
    for pre in ("postgresql+asyncpg://", "postgresql+psycopg2://"):
        dsn = dsn.replace(pre, "postgresql://")
    return psycopg2.connect(dsn)


def ensure_amazon_merchant(cur) -> int:
    cur.execute("SELECT id FROM merchants WHERE slug = %s LIMIT 1", (MERCHANT_SLUG,))
    row = cur.fetchone()
    if row is not None:
        return int(row[0])
    cur.execute(
        """INSERT INTO merchants (name, slug, affiliate_base_url, is_active)
           VALUES (%s, %s, %s, true)
           RETURNING id""",
        (MERCHANT_NAME, MERCHANT_SLUG, f"https://www.amazon.com.br/?tag={REQUIRED_TAG}"),
    )
    return int(cur.fetchone()[0])


def run(csv_path: Path, apply: bool) -> int:
    if not csv_path.is_file():
        print(f"ERRO: CSV não encontrado: {csv_path}", file=sys.stderr)
        return 1

    rows = []
    with csv_path.open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            sku = (row.get("sku") or "").strip()
            link = (row.get("url_afiliado") or "").strip()
            raw_price = (row.get("preco_interno_brl") or "").strip().replace(",", ".")
            if not sku or not link.startswith("https://"):
                print(f"SKIP linha inválida: {sku}")
                continue
            if REQUIRED_TAG not in link and "amzn.to/" not in link:
                print(f"SKIP link sem tag={REQUIRED_TAG} nem encurtador amzn.to: {sku}")
                continue
            try:
                price = Decimal(raw_price) if raw_price else Decimal("0.01")
            except InvalidOperation:
                print(f"SKIP preco_interno_brl inválido: {sku}")
                continue
            if price <= 0:
                price = Decimal("0.01")
            rows.append((sku, price, link))

    con = _connect()
    cur = con.cursor()
    merchant_id = ensure_amazon_merchant(cur)

    inserted = 0
    updated = 0
    skipped_missing_sku: list[str] = []

    for sku, internal_price, link in rows:
        cur.execute("SELECT id, name FROM products WHERE sku = %s LIMIT 1", (sku,))
        prow = cur.fetchone()
        if prow is None:
            skipped_missing_sku.append(sku)
            continue
        product_id, produto = int(prow[0]), prow[1]
        if not apply:
            continue
        cur.execute(
            "SELECT id FROM variants WHERE product_id = %s ORDER BY id ASC LIMIT 1",
            (product_id,),
        )
        vrow = cur.fetchone()
        if vrow is None:
            cur.execute(
                "INSERT INTO variants (product_id, variant_name, is_active) VALUES (%s, %s, true) RETURNING id",
                (product_id, produto),
            )
            variant_id = int(cur.fetchone()[0])
        else:
            variant_id = int(vrow[0])

        cur.execute(
            "SELECT id FROM offers WHERE variant_id = %s AND merchant_id = %s ORDER BY id ASC LIMIT 1",
            (variant_id, merchant_id),
        )
        orow = cur.fetchone()
        if orow is None:
            cur.execute(
                """INSERT INTO offers
                     (variant_id, merchant_id, price_brl, url, affiliate_url, is_available, last_seen_at)
                   VALUES (%s, %s, %s, %s, %s, true, NOW())""",
                (variant_id, merchant_id, internal_price, link, link),
            )
            inserted += 1
        else:
            offer_id = int(orow[0])
            cur.execute(
                """UPDATE offers
                      SET price_brl = %s,
                          url = %s,
                          affiliate_url = %s,
                          is_available = true,
                          last_seen_at = NOW()
                    WHERE id = %s""",
                (internal_price, link, link, offer_id),
            )
            updated += 1

    if apply:
        con.commit()
    con.close()

    mode = "APPLY" if apply else "DRY-RUN"
    print(
        f"[{mode}] merchant=amazon (id={merchant_id}) linhas_csv={len(rows)} "
        f"inseridas={inserted} atualizadas={updated} skus_ausentes={len(skipped_missing_sku)}"
    )
    if skipped_missing_sku:
        print("SKUs ausentes (nao importados):", skipped_missing_sku)
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", type=Path, default=DEFAULT_CSV)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()
    sys.exit(run(args.csv, args.apply))
