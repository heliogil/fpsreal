"""Ingestao deterministica e isolada da semente de catalogo amplo (Opcao C).

- Le o sitemap XML do MeuPC (bootstrap ONLY — nunca sobrescreve os 85 SKUs
  canonicos verificados e nunca toca em `pcb_db` de producao).
- Separa explicitamente `origin='canonical_verified'` vs `origin='meupc_bootstrap'`,
  garantindo trilha limpa para substituicao integral pela coleta propria.
- Extrai SOMENTE atributos explicitamente presentes no slug (zero chute/invenção).
- Aplica deduplicacao deterministica por `(category, norm_key)` e linka com
  seguranca aos 85 SKUs canonicos usando as guardas de variante do `adapters.matcher`.
- Grava SQLite de staging de forma atomica (tempfile + os.replace).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import sys
import tempfile
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Optional

INGESTION_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = INGESTION_ROOT.parent.parent
if str(INGESTION_ROOT) not in sys.path:
    sys.path.insert(0, str(INGESTION_ROOT))

from adapters.matcher import match_product, norm
from seed.catalog_data import build_products
from source_kit.control_catalog import build_canonized_catalog

CORE_CATEGORIES = ("gpu", "cpu", "motherboard", "ram", "storage", "psu", "case", "cooler")

_LOC_RE = re.compile(r"<loc>(https://meupc\.net/peca/[^<]+)</loc>")
_PREFIX_STRIP = (
    "placa-video-",
    "placa-mae-",
    "processador-",
    "cpu-",
    "memoria-",
    "ssd-",
    "fonte-",
    "gabinete-",
    "cooler-processador-",
    "cooler-",
)
_KNOWN_BRANDS = (
    "cooler master", "lian li", "be quiet", "western digital", "super frame",
    "asus", "msi", "gigabyte", "asrock", "amd", "intel", "nvidia", "corsair",
    "kingston", "samsung", "crucial", "xpg", "adata", "deepcool", "thermalright",
    "arctic", "nzxt", "montech", "redragon", "superframe", "antec", "galax",
    "xfx", "sapphire", "powercolor", "zotac", "pny", "palit", "gainward",
    "inno3d", "biostar", "maxsun", "duex", "vinik", "mancer", "pichau",
    "cougar", "aigo", "thermaltake", "seasonic", "evga", "gskill", "teamgroup",
    "lexar", "hikvision", "patriot", "kingbank", "k-mex", "rise", "aerocool",
    "gamemax", "silverstone", "fractal", "phanteks", "noctua", "id-cooling",
)

_VRAM_RE = re.compile(r"\b(\d{1,2})\s*gb\b", re.IGNORECASE)
_CAP_RE = re.compile(r"\b(\d{1,4})\s*(tb|gb)\b", re.IGNORECASE)
_DDR_RE = re.compile(r"\bddr([345])\b", re.IGNORECASE)
_SPEED_RE = re.compile(
    r"\b(2133|2400|2666|3000|3200|3600|4000|4800|5200|5600|6000|6200|6400|6800|7200)\b"
)
_RAD_RE = re.compile(r"\b(120|240|280|360|420)\b")
_GPU_MODEL_RE = re.compile(r"\b((?:rtx|gtx|rx|arc)\s+[a-z]?\d{3,4}(?:\s+(?:ti|super|xtx|xt|gre))?)\b", re.IGNORECASE)
_CHIPSET_RE = re.compile(r"\b([abzhx]\d{3}m?)\b", re.IGNORECASE)
_PSU_WATT_RE = re.compile(r"\b(350|400|450|500|550|600|650|700|750|800|850|1000|1200|1300|1600)w?\b", re.IGNORECASE)


def classify_meupc_url(url: str) -> Optional[str]:
    """Classifica uma URL `/peca/<id>/<slug>` em uma das 8 categorias core."""
    parts = url.replace("https://meupc.net/peca/", "").split("/")
    if len(parts) < 2:
        return None
    slug = parts[1].lower()
    if slug.startswith("placa-video-"):
        return "gpu"
    if slug.startswith("placa-mae-"):
        return "motherboard"
    if slug.startswith("processador-") or slug.startswith("cpu-"):
        return "cpu"
    if slug.startswith("memoria-"):
        return "ram"
    if slug.startswith("ssd-"):
        return "storage"
    if slug.startswith("fonte-"):
        return "psu"
    if slug.startswith("gabinete-"):
        return "case"
    if slug.startswith("cooler-"):
        return "cooler"
    return None


def _strip_category_prefix(slug: str) -> str:
    low = slug.lower()
    for p in _PREFIX_STRIP:
        if low.startswith(p):
            return slug[len(p):]
    return slug


def _detect_brand(clean_title: str) -> Optional[str]:
    t = f" {norm(clean_title)} "
    for brand in _KNOWN_BRANDS:
        if f" {norm(brand)} " in t:
            return brand.title() if brand not in ("amd", "msi", "xpg", "pny", "nzxt", "evga", "k-mex") else brand.upper()
    return None


def extract_slug_specs(category: str, clean_title: str) -> dict[str, Any]:
    """Extrai somente atributos explicitamente declarados no slug (zero chute)."""
    t = norm(clean_title)
    specs: dict[str, Any] = {}
    if category == "gpu":
        m = _GPU_MODEL_RE.search(t)
        if m:
            specs["gpu_model"] = re.sub(r"\s+", " ", m.group(1)).strip().upper()
        mv = _VRAM_RE.search(t)
        if mv:
            specs["vram_gb"] = int(mv.group(1))
    elif category == "motherboard":
        mc = _CHIPSET_RE.search(t)
        if mc:
            specs["chipset"] = mc.group(1).upper()
        md = _DDR_RE.search(t)
        if md:
            specs["ram_type"] = f"DDR{md.group(1)}"
    elif category == "ram":
        md = _DDR_RE.search(t)
        if md:
            specs["type"] = f"DDR{md.group(1)}"
        ms = _SPEED_RE.search(t)
        if ms:
            specs["speed_mts"] = int(ms.group(1))
        mc = _VRAM_RE.search(t)
        if mc:
            specs["capacity_gb"] = int(mc.group(1))
    elif category == "storage":
        mc = _CAP_RE.search(t)
        if mc:
            val = int(mc.group(1))
            specs["capacity_gb"] = val * 1000 if mc.group(2).lower() == "tb" else val
    elif category == "psu":
        mw = _PSU_WATT_RE.search(t)
        if mw:
            specs["watts"] = int(mw.group(1))
    elif category == "cooler":
        mr = _RAD_RE.search(t)
        if mr:
            specs["radiator_hint_mm"] = int(mr.group(1))
    return specs


def parse_meupc_entry(url: str) -> Optional[dict[str, Any]]:
    """Converte uma URL `/peca/<id>/<slug>` do MeuPC em registro estruturado."""
    category = classify_meupc_url(url)
    if category is None:
        return None
    parts = url.replace("https://meupc.net/peca/", "").split("/")
    ext_id, raw_slug = parts[0], parts[1]
    stripped = _strip_category_prefix(raw_slug)
    clean_title = re.sub(r"\s+", " ", stripped.replace("-", " ")).strip()
    norm_key = norm(clean_title)
    if not norm_key or len(norm_key) < 4:
        return None
    brand = _detect_brand(clean_title)
    specs = extract_slug_specs(category, clean_title)
    digest = hashlib.sha256(f"meupc|{category}|{norm_key}".encode("utf-8")).hexdigest()[:12]
    sku = f"seed-{category}-{digest}"
    quarantine_reason: Optional[str] = None
    if category in ("gpu", "cpu", "motherboard", "ram", "storage", "psu") and not re.search(r"\d{3,5}", norm_key):
        quarantine_reason = "missing_model_number"
    return {
        "sku": sku,
        "origin": "meupc_bootstrap",
        "status": "quarantined_ambiguous" if quarantine_reason else "active",
        "category": category,
        "brand": brand,
        "name": clean_title.title(),
        "norm_key": norm_key,
        "seed_url": url,
        "seed_ext_id": ext_id,
        "extracted_specs_json": json.dumps(specs, ensure_ascii=False, sort_keys=True),
        "quarantine_reason": quarantine_reason,
    }


def _init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS seed_products (
            sku TEXT PRIMARY KEY,
            origin TEXT NOT NULL CHECK (origin IN ('canonical_verified', 'meupc_bootstrap')),
            status TEXT NOT NULL CHECK (status IN ('active', 'quarantined_ambiguous')),
            category TEXT NOT NULL,
            brand TEXT,
            name TEXT NOT NULL,
            norm_key TEXT NOT NULL,
            seed_url TEXT,
            seed_ext_id TEXT,
            extracted_specs_json TEXT NOT NULL,
            canonical_match_sku TEXT,
            quarantine_reason TEXT,
            ingested_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_seed_products_cat_norm
            ON seed_products (category, norm_key);
        CREATE INDEX IF NOT EXISTS idx_seed_products_origin
            ON seed_products (origin, status);

        CREATE TABLE IF NOT EXISTS seed_runs (
            run_id TEXT PRIMARY KEY,
            source_path TEXT NOT NULL,
            total_urls INTEGER NOT NULL,
            core_urls INTEGER NOT NULL,
            canonical_count INTEGER NOT NULL,
            bootstrap_inserted INTEGER NOT NULL,
            deduplicated INTEGER NOT NULL,
            linked_to_canonical INTEGER NOT NULL,
            quarantined INTEGER NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )


def ingest_meupc_sitemap(
    sitemap_path: Path,
    sqlite_out_path: Path,
    canonical_catalog: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Ingere o sitemap XML do MeuPC em um SQLite isolado de staging (atomico)."""
    text = sitemap_path.read_text(encoding="utf-8", errors="replace")
    all_urls = sorted(set(_LOC_RE.findall(text)))
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    if canonical_catalog is None:
        canonical_catalog = build_canonized_catalog(build_products())

    # Usa um unico catalogo filtrado por categoria para evitar match cruzado GPU<->MB
    canon_by_cat: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for prod in canonical_catalog:
        canon_by_cat[prod["category"]].append(prod)

    seen_keys: set[tuple[str, str]] = set()
    rows_to_insert: list[tuple[Any, ...]] = []

    # 1. Insere os 85 SKUs canonicos verificados (fonte de verdade prioritaria)
    for prod in canonical_catalog:
        cat = prod["category"]
        nkey = norm(prod["name"])
        rows_to_insert.append(
            (
                prod["sku"],
                "canonical_verified",
                "active",
                cat,
                prod.get("brand"),
                prod["name"],
                nkey,
                None,
                None,
                json.dumps(prod.get("specs") or {}, ensure_ascii=False, sort_keys=True),
                prod["sku"],
                None,
                now_iso,
            )
        )

    # 2. Processa todas as URLs core do MeuPC (bootstrap)
    core_urls = 0
    deduplicated = 0
    linked_to_canonical = 0
    quarantined = 0
    per_cat_active: Counter[str] = Counter()
    per_cat_quarantined: Counter[str] = Counter()
    per_cat_linked: Counter[str] = Counter()
    per_cat_dedup: Counter[str] = Counter()

    for url in all_urls:
        rec = parse_meupc_entry(url)
        if rec is None:
            continue
        core_urls += 1
        key = (rec["category"], rec["norm_key"])
        if key in seen_keys:
            deduplicated += 1
            per_cat_dedup[rec["category"]] += 1
            continue
        seen_keys.add(key)

        # Tenta vincular ao catalogo canonico com as guardas de variante ativas
        canon_hit = match_product(rec["name"], 9999.0, canon_by_cat.get(rec["category"], []))
        canon_sku = canon_hit["sku"] if canon_hit is not None else None
        if canon_sku is not None:
            linked_to_canonical += 1
            per_cat_linked[rec["category"]] += 1

        if rec["status"] == "quarantined_ambiguous":
            quarantined += 1
            per_cat_quarantined[rec["category"]] += 1
        else:
            per_cat_active[rec["category"]] += 1

        rows_to_insert.append(
            (
                rec["sku"],
                rec["origin"],
                rec["status"],
                rec["category"],
                rec["brand"],
                rec["name"],
                rec["norm_key"],
                rec["seed_url"],
                rec["seed_ext_id"],
                rec["extracted_specs_json"],
                canon_sku,
                rec["quarantine_reason"],
                now_iso,
            )
        )

    bootstrap_inserted = core_urls - deduplicated
    run_id = hashlib.sha256(f"{sitemap_path.name}|{now_iso}|{core_urls}".encode("utf-8")).hexdigest()[:16]

    # Escrita atomica em disco (tempfile no mesmo diretorio + os.replace)
    sqlite_out_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".broad_seed_", suffix=".sqlite3", dir=str(sqlite_out_path.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        conn = sqlite3.connect(str(tmp_path))
        try:
            _init_db(conn)
            conn.executemany(
                """
                INSERT OR REPLACE INTO seed_products (
                    sku, origin, status, category, brand, name, norm_key,
                    seed_url, seed_ext_id, extracted_specs_json,
                    canonical_match_sku, quarantine_reason, ingested_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows_to_insert,
            )
            conn.execute(
                """
                INSERT INTO seed_runs (
                    run_id, source_path, total_urls, core_urls,
                    canonical_count, bootstrap_inserted, deduplicated,
                    linked_to_canonical, quarantined, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    str(sitemap_path),
                    len(all_urls),
                    core_urls,
                    len(canonical_catalog),
                    bootstrap_inserted,
                    deduplicated,
                    linked_to_canonical,
                    quarantined,
                    now_iso,
                ),
            )
            conn.commit()
        finally:
            conn.close()
        os.replace(tmp_path, sqlite_out_path)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)

    return {
        "run_id": run_id,
        "created_at": now_iso,
        "source_path": str(sitemap_path),
        "sqlite_path": str(sqlite_out_path),
        "total_sitemap_urls": len(all_urls),
        "core_urls_parsed": core_urls,
        "canonical_verified_count": len(canonical_catalog),
        "bootstrap_inserted": bootstrap_inserted,
        "deduplicated": deduplicated,
        "linked_to_canonical": linked_to_canonical,
        "quarantined_ambiguous": quarantined,
        "by_category": {
            cat: {
                "active_bootstrap": per_cat_active[cat],
                "quarantined": per_cat_quarantined[cat],
                "deduplicated": per_cat_dedup[cat],
                "linked_to_canonical": per_cat_linked[cat],
            }
            for cat in CORE_CATEGORIES
        },
    }


def _main() -> None:
    tmp_dir = REPO_ROOT / ".tmp"
    sitemap = tmp_dir / "meupc_sitemap.xml"
    sqlite_out = tmp_dir / "broad_catalog_seed.sqlite3"
    report = ingest_meupc_sitemap(sitemap, sqlite_out)
    rep_path = tmp_dir / "broad_catalog_seed_report.json"
    rep_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    _main()
