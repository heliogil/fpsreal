"""Testes da Fase 0 — source_kit (interface unica, contrato, quarentena, JSON-LD e CLI)."""
from __future__ import annotations

import json
from pathlib import Path

from source_kit import (
    AdapterContract,
    HtmlFallbackSelectors,
    SourceOffer,
    SourceResponse,
    SourceStateStore,
    SourceStatus,
    detect_block_page,
    extract_product_jsonld,
    validate_response,
)
from source_kit.adapters import TerabyteSourceAdapter
from source_kit.cli import main as cli_main


PRODUCT_JSONLD_HTML = """
<html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {"@type": "BreadcrumbList", "itemListElement": []},
    {
      "@type": "Product",
      "name": "Placa de Video RTX 4060 8GB",
      "sku": "KBM-50123",
      "mpn": "90YV0JC0-M0NA00",
      "brand": {"@type": "Brand", "name": "ASUS"},
      "image": ["https://img.example.com/rtx4060.jpg"],
      "offers": {
        "@type": "Offer",
        "price": "2199.90",
        "priceCurrency": "BRL",
        "availability": "https://schema.org/InStock",
        "url": "https://www.kabum.com.br/produto/50123/rtx-4060"
      }
    }
  ]
}
</script>
</head><body><h1>Placa de Video RTX 4060 8GB</h1></body></html>
"""

FALLBACK_HTML = """
<html>
<head>
  <meta property="og:title" content="SSD Kingston NV3 1TB" />
  <meta property="product:price:amount" content="429,90" />
</head>
<body><h1>SSD Kingston NV3 1TB</h1><span class="finalPrice">R$ 429,90</span></body>
</html>
"""


def test_extract_product_jsonld_prefers_structured_data():
    item = extract_product_jsonld(PRODUCT_JSONLD_HTML, page_url="https://www.kabum.com.br/produto/50123/rtx-4060")
    assert item is not None
    assert item.method == "jsonld"
    assert item.title == "Placa de Video RTX 4060 8GB"
    assert item.price_brl == 2199.90
    assert item.currency == "BRL"
    assert item.in_stock is True
    assert item.external_id == "KBM-50123"
    assert item.mpn == "90YV0JC0-M0NA00"
    assert item.brand == "ASUS"


def test_extract_product_html_fallback_when_no_jsonld():
    fb = HtmlFallbackSelectors(
        title_xpath=("//h1//text()",),
        price_xpath=("//*[contains(@class,'finalPrice')]//text()",),
        external_id_regex=r"/produto/(\d+)",
    )
    item = extract_product_jsonld(
        FALLBACK_HTML,
        page_url="https://www.kabum.com.br/produto/99887/ssd-nv3",
        fallback=fb,
    )
    assert item is not None
    assert item.method == "html_fallback"
    assert item.price_brl == 429.90
    assert item.external_id == "99887"
    assert item.in_stock is True


def test_detect_block_page_identifies_cloudflare_without_bypass():
    cf_html = "<html><title>Just a moment...</title><script src='https://challenges.cloudflare.com/x'></script></html>"
    assert detect_block_page(cf_html, 403) == "cloudflare_challenge_403"
    assert detect_block_page("<html><body>ok</body></html>", 200) is None


def test_contract_broken_quarantines_adapter_and_writes_zero_rows(tmp_path: Path):
    """Aceite obrigatorio da Fase 0: contrato forcadamente quebrado."""
    store = SourceStateStore(tmp_path / "state.json")
    contract = AdapterContract(adapter_slug="kabum", require_identity=True)

    # Oferta propositalmente invalida: preco negativo, moeda USD e sem identidade
    bad_offer = SourceOffer(
        adapter_slug="kabum",
        title="RTX 4060 Quebrada",
        price_brl=-10.0,
        currency="USD",
        in_stock=True,
        url="not-a-url",
        external_id=None,
    )
    bad_resp = SourceResponse(
        adapter_slug="kabum",
        operation="preco",
        status=SourceStatus.OK,
        offers=[bad_offer],
        method="jsonld",
    )

    report, ingest = store.ingest_response(bad_resp, contract)
    assert report.ok is False
    assert len(report.violations) >= 4
    assert ingest["inserted"] == 0
    assert ingest["updated"] == 0
    assert ingest["rejected"] == 1
    assert store.is_runnable("kabum") is False

    snap = store.status_snapshot()
    assert snap["counts"]["adapters_quarantined"] == 1
    assert snap["counts"]["offers_valid"] == 0
    assert snap["recent_alerts"][-1]["kind"] == "contrato_quebrado"


def test_ingest_is_idempotent_on_valid_offer(tmp_path: Path):
    store = SourceStateStore(tmp_path / "state.json")
    contract = AdapterContract(adapter_slug="terabyte", require_identity=True)
    offer = SourceOffer(
        adapter_slug="terabyte",
        title="Fonte DeepCool PQ850G 850W",
        price_brl=509.99,
        currency="BRL",
        in_stock=True,
        url="https://www.terabyteshop.com.br/produto/44644/fonte-pq850g",
        external_id="44644",
    )
    resp = SourceResponse("terabyte", "preco", SourceStatus.OK, offers=[offer], method="jsonld")

    r1, i1 = store.ingest_response(resp, contract)
    r2, i2 = store.ingest_response(resp, contract)
    assert r1.ok and r2.ok
    assert i1 == {"inserted": 1, "updated": 0, "rejected": 0}
    assert i2 == {"inserted": 0, "updated": 1, "rejected": 0}
    assert store.status_snapshot()["counts"]["offers_valid"] == 1


def test_real_terabyte_curated_adapter_passes_contract(tmp_path: Path):
    adapter = TerabyteSourceAdapter()
    resp = adapter.buscar("PQ850G", limit=5)
    assert resp.status == SourceStatus.OK
    assert len(resp.offers) >= 1
    report = validate_response(resp, adapter.contract)
    assert report.ok is True


def test_cli_machine_ready_operations(tmp_path: Path, capsys):
    state = tmp_path / "cli_state.json"
    assert cli_main(["--state", str(state), "pause", "--adapter", "kabum", "--reason", "teste"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["adapter"]["paused"] is True

    assert cli_main(["--state", str(state), "resume", "--adapter", "kabum"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["adapter"]["paused"] is False

    assert cli_main(["--state", str(state), "reprocess", "--adapter", "kabum", "--sku", "gpu-rtx-4060"]) == 0
    assert cli_main(["--state", str(state), "reprocess", "--adapter", "kabum", "--sku", "gpu-rtx-4060"]) == 0
    capsys.readouterr()
    assert cli_main(["--state", str(state), "queue"]) == 0
    q = json.loads(capsys.readouterr().out)["queue"]
    assert len(q) == 1  # idempotente

    assert cli_main(["--state", str(state), "purge", "--dry-run"]) == 0
    purge = json.loads(capsys.readouterr().out)["purge"]
    assert purge["ativas"] == 0
