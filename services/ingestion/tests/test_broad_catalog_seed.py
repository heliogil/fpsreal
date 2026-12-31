"""Testes unitarios da semente de catalogo amplo (Opcao C) e guardas de variante."""
from __future__ import annotations

import sqlite3
from pathlib import Path

from adapters.matcher import match_product
from seed.broad_catalog_seed import (
    classify_meupc_url,
    ingest_meupc_sitemap,
    parse_meupc_entry,
)
from seed.catalog_data import build_products


def test_classify_meupc_url_core_categories() -> None:
    assert classify_meupc_url("https://meupc.net/peca/zFyI9v/placa-video-biostar-radeon-rx-7600-rx-7600-oc-8gb") == "gpu"
    assert classify_meupc_url("https://meupc.net/peca/dmFTvO/cpu-amd-ryzen-7-7700x3d-100002235wof") == "cpu"
    assert classify_meupc_url("https://meupc.net/peca/jpex75/placa-mae-gigabyte-ga-z97x-sli") == "motherboard"
    assert classify_meupc_url("https://meupc.net/peca/sGuKy5/memoria-xpg-novakey-ax5u6000c4816g-dcnkrbk") == "ram"
    assert classify_meupc_url("https://meupc.net/peca/Tk4dpu/ssd-pichau-odyssey-odyssey-512gb") == "storage"
    assert classify_meupc_url("https://meupc.net/peca/FgSTwX/fonte-montech-gamma-3-850") == "psu"
    assert classify_meupc_url("https://meupc.net/peca/SB2UAI/gabinete-nzxt-h6-2026-cc-h62fw-01") == "case"
    assert classify_meupc_url("https://meupc.net/peca/M4aOwV/cooler-processador-deepcool-ag400-g2-argb-r-ag400-bkammg2-g") == "cooler"
    assert classify_meupc_url("https://meupc.net/peca/xyz/teclado-mecanico-redragon") is None


def test_parse_meupc_entry_quarantines_missing_model_number() -> None:
    amb = parse_meupc_entry("https://meupc.net/peca/tNXS5L/placa-mae-maxsun-challenger")
    assert amb is not None
    assert amb["status"] == "quarantined_ambiguous"
    assert amb["quarantine_reason"] == "missing_model_number"

    ok = parse_meupc_entry("https://meupc.net/peca/O6RFCG/placa-video-asus-geforce-rtx-5080-geforce-rtx-5080-16gb")
    assert ok is not None
    assert ok["status"] == "active"
    assert ok["origin"] == "meupc_bootstrap"
    assert ok["brand"] == "Asus"


def test_matcher_blocks_variant_errors() -> None:
    cat = build_products()
    # GPU VRAM + sufixo XT (gpu-rx-6600-xt entrou na Onda Brasileiro Medio; nao pode cair em gpu-rx-6600)
    assert match_product("PowerColor Radeon RX 7600 XT Hellhound 16GB", 2500.0, cat) is None
    xt_hit = match_product("Sapphire Radeon RX 6600 XT Nitro+ 8GB", 1800.0, cat)
    assert xt_hit is not None and xt_hit["sku"] == "gpu-rx-6600-xt"
    # Cooler AK400 subvariantes
    assert match_product("DeepCool AK400 Digital 120mm Preto", 250.0, cat) is None
    assert match_product("DeepCool AK400 G2 Digital NYX 120mm", 280.0, cat) is None
    assert match_product("DeepCool AK400 Digital SE ARGB", 220.0, cat) is None
    # Modelo base valido continua casando
    hit = match_product("DeepCool AK400 120mm", 180.0, cat)
    assert hit is not None and hit["sku"] == "cooler-ak400"


def test_ingest_meupc_sitemap_atomic_and_dedup(tmp_path: Path) -> None:
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?><urlset>'
        "<url><loc>https://meupc.net/peca/a1/placa-video-asus-geforce-rtx-4060-8gb</loc></url>"
        "<url><loc>https://meupc.net/peca/a2/placa-video-asus-geforce-rtx-4060-8gb</loc></url>"
        "<url><loc>https://meupc.net/peca/a3/placa-video-powercolor-radeon-rx-7600-xt-16gb</loc></url>"
        "<url><loc>https://meupc.net/peca/a4/teclado-mecanico-foo</loc></url>"
        "</urlset>"
    )
    sm = tmp_path / "meupc.xml"
    sm.write_text(xml, encoding="utf-8")
    out_db = tmp_path / "seed.sqlite3"
    rep = ingest_meupc_sitemap(sm, out_db)

    assert rep["core_urls_parsed"] == 3
    assert rep["deduplicated"] == 1
    assert rep["bootstrap_inserted"] == 2
    assert rep["linked_to_canonical"] == 1  # RTX 4060 casa; RX 7600 XT 16GB eh bloqueada

    conn = sqlite3.connect(str(out_db))
    try:
        rows = conn.execute("SELECT origin, COUNT(*) FROM seed_products GROUP BY origin").fetchall()
        counts = dict(rows)
        assert counts["canonical_verified"] == rep["canonical_verified_count"]
        assert counts["meupc_bootstrap"] == 2
    finally:
        conn.close()
