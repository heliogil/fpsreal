"""Importador idempotente das ofertas curadas do Mercado Livre (ml_curated.csv).

Uso:
    python -m seed.import_ml_curated           # simulação (dry-run)
    python -m seed.import_ml_curated --apply   # grava no banco (idempotente)

Regras:
- Link de afiliado (https://meli.la/...) é gravado exatamente como está — nunca
  regenerado nem trocado por URL bruta.
- SKUs ausentes em `products` recebem entrada mínima de catálogo (`specs = {}`,
  sem inventar specs/FPS), ficando fora de builds/ranking custo-FPS até terem
  specs e calibração reais.
- Idempotência: upsert em `offers` por `(variant_id, merchant_id)` — rodar 2x
  não duplica oferta.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path

DEFAULT_CSV = Path(__file__).resolve().parent / "ml_curated.csv"
MERCHANT_NAME = "Mercado Livre"

CAT_MAP = {
    "CPU": "cpu",
    "GPU": "gpu",
    "MOTHERBOARD": "motherboard",
    "RAM": "ram",
    "STORAGE": "storage",
    "PSU": "psu",
    "COOLER": "cooler",
    "CASE": "case",
}

BRAND_HINTS = (
    ("AMD", "AMD"),
    ("RYZEN", "AMD"),
    ("RADEON", "AMD"),
    ("INTEL", "Intel"),
    ("CORE ", "Intel"),
    ("ARC ", "Intel"),
    ("GEFORCE", "NVIDIA"),
    ("RTX", "NVIDIA"),
    ("MSI", "MSI"),
    ("ASUS", "ASUS"),
    ("GIGABYTE", "Gigabyte"),
    ("ASROCK", "ASRock"),
    ("CORSAIR", "Corsair"),
    ("KINGSTON", "Kingston"),
    ("CRUCIAL", "Crucial"),
    ("WD ", "Western Digital"),
    ("SAMSUNG", "Samsung"),
    ("XPG", "XPG"),
    ("DEEPCOOL", "DeepCool"),
    ("THERMALRIGHT", "Thermalright"),
    ("COOLER MASTER", "Cooler Master"),
    ("MONTECH", "Montech"),
    ("LIAN LI", "Lian Li"),
    ("NZXT", "NZXT"),
    ("ANTEC", "Antec"),
)


def _infer_brand(name: str) -> str | None:
    up = name.upper()
    for token, brand in BRAND_HINTS:
        if token in up:
            return brand
    return None


def _connect():
    import psycopg2

    dsn = os.environ["DATABASE_URL"]
    for pre in ("postgresql+asyncpg://", "postgresql+psycopg2://"):
        dsn = dsn.replace(pre, "postgresql://")
    return psycopg2.connect(dsn)


def run(csv_path: Path, apply: bool) -> int:
    if not csv_path.is_file():
        print(f"ERRO: CSV não encontrado: {csv_path}", file=sys.stderr)
        return 1

    rows = []
    with csv_path.open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            sku = (row.get("sku") or "").strip()
            cat_raw = (row.get("categoria") or "").strip().upper()
            cat = CAT_MAP.get(cat_raw)
            produto = (row.get("produto") or "").strip()
            link = (row.get("link_afiliado") or "").strip()
            try:
                price = Decimal((row.get("preco_vista") or "").strip().replace(",", "."))
            except InvalidOperation:
                print(f"SKIP preço inválido: {sku}")
                continue
            if not sku or not cat or not produto or not link.startswith("https://") or price <= 0:
                print(f"SKIP linha inválida: {row}")
                continue
            rows.append((sku, cat, produto, price, link))

    con = _connect()
    cur = con.cursor()

    cur.execute("SELECT id FROM merchants WHERE name = %s LIMIT 1", (MERCHANT_NAME,))
    mrow = cur.fetchone()
    if mrow is None:
        raise RuntimeError(f"Merchant '{MERCHANT_NAME}' não encontrado em merchants")
    merchant_id = int(mrow[0])

    created_products: list[str] = []
    existing_products: list[str] = []
    inserted_offers = 0
    updated_offers = 0

    for sku, cat, produto, price, link in rows:
        cur.execute("SELECT id, name FROM products WHERE sku = %s LIMIT 1", (sku,))
        prow = cur.fetchone()
        if prow is None:
            created_products.append(sku)
            if apply:
                brand = _infer_brand(produto)
                cur.execute(
                    """INSERT INTO products (sku, name, category, brand, specs, is_active)
                       VALUES (%s, %s, %s, %s, %s::jsonb, true)
                       RETURNING id""",
                    (sku, produto, cat, brand, json.dumps({})),
                )
                product_id = int(cur.fetchone()[0])
            else:
                product_id = None
        else:
            existing_products.append(sku)
            product_id = int(prow[0])

        if not apply:
            continue

        assert product_id is not None
        cur.execute(
            "SELECT id FROM variants WHERE product_id = %s ORDER BY id ASC LIMIT 1",
            (product_id,),
        )
        vrow = cur.fetchone()
        if vrow is None:
            cur.execute(
                "INSERT INTO variants (product_id, name, attributes) VALUES (%s, %s, '{}'::jsonb) RETURNING id",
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
                (variant_id, merchant_id, price, link, link),
            )
            inserted_offers += 1
        else:
            offer_id = int(orow[0])
            cur.execute(
                """UPDATE offers
                      SET price_brl = %s,
                          url = %s,
                          affiliate_url = %s,
                          is_available = true,
                          last_seen_at = NOW(),
                          updated_at = NOW()
                    WHERE id = %s""",
                (price, link, link, offer_id),
            )
            updated_offers += 1

    if apply:
        con.commit()

    cur.execute(
        """SELECT m.name, count(o.id) FILTER (WHERE o.is_available) AS active_offers
             FROM merchants m
             LEFT JOIN offers o ON o.merchant_id = m.id
            GROUP BY m.id, m.name
            ORDER BY m.id"""
    )
    summary = cur.fetchall()
    con.close()

    mode = "APPLY" if apply else "DRY-RUN"
    print(f"[{mode}] linhas_csv={len(rows)} existentes={len(existing_products)} novos_minimos={len(created_products)} "
          f"inseridas={inserted_offers} atualizadas={updated_offers}")
    print("Ofertas ativas por merchant:", summary)
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", type=Path, default=DEFAULT_CSV)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()
    sys.exit(run(args.csv, args.apply))
