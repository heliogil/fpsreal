"""Testes da Etapa 1 do Spike 2 — adaptador Lomadee (mocks da doc oficial + contrato)."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from source_kit import SourceStateStore, SourceStatus, validate_response
from source_kit.adapters.lomadee_source import LomadeeSourceAdapter


def _fake_ok(url: str, params: dict[str, Any], headers: dict[str, str]):
    assert headers.get("x-api-key") == "TEST_KEY_NOT_REAL"
    return (
        200,
        {
            "count": 2,
            "products": [
                {
                    "id": "tb-44644",
                    "name": "Fonte DeepCool GamerStorm PQ850G 850W 80 Plus Gold",
                    "price": 509.99,
                    "currency": "BRL",
                    "available": True,
                    "ean": "6933412714996",
                    "brand": {"name": "DeepCool"},
                    "url": "https://www.terabyteshop.com.br/produto/44644/fonte-deepcool-pq850g",
                    "store": {"name": "TerabyteShop"},
                },
                {
                    "id": "other-1",
                    "name": "Fonte Outra Loja 850W",
                    "price": 599.99,
                    "currency": "BRL",
                    "available": True,
                    "url": "https://example.com/produto/1",
                    "store": {"name": "OutraLoja"},
                },
            ],
        },
        None,
    )


def test_lomadee_missing_key_returns_bloqueado_without_network():
    adapter = LomadeeSourceAdapter(api_key="")
    resp = adapter.buscar("RTX 4060")
    assert resp.status == SourceStatus.BLOQUEADO
    assert resp.error_code == "missing_api_key"
    assert resp.requests_made == 0


def test_lomadee_buscar_filters_terabyte_and_passes_contract():
    adapter = LomadeeSourceAdapter(api_key="TEST_KEY_NOT_REAL", store_filter="terabyte", http_get=_fake_ok)
    resp = adapter.buscar("PQ850G", limit=10)
    assert resp.status == SourceStatus.OK
    assert len(resp.offers) == 1
    offer = resp.offers[0]
    assert offer.price_brl == 509.99
    assert offer.gtin == "6933412714996"
    assert offer.brand == "DeepCool"
    assert offer.raw_source == "TerabyteShop"
    assert validate_response(resp, adapter.contract).ok is True


def test_lomadee_preco_by_ean_uses_ean_param():
    seen: dict[str, Any] = {}

    def _capture(url: str, params: dict[str, Any], headers: dict[str, str]):
        seen.update(params)
        return _fake_ok(url, params, headers)

    adapter = LomadeeSourceAdapter(api_key="TEST_KEY_NOT_REAL", store_filter="terabyte", http_get=_capture)
    resp = adapter.preco("6933412714996")
    assert seen.get("ean") == "6933412714996"
    assert resp.status == SourceStatus.OK


def test_lomadee_broken_envelope_quarantines_adapter_and_writes_zero(tmp_path: Path):
    def _bad(url: str, params: dict[str, Any], headers: dict[str, str]):
        return 200, {"unexpected": "schema_changed"}, None

    adapter = LomadeeSourceAdapter(api_key="TEST_KEY_NOT_REAL", http_get=_bad)
    store = SourceStateStore(tmp_path / "lomadee_state.json")
    resp = adapter.buscar("RTX 4060")
    assert resp.status == SourceStatus.CONTRATO_QUEBRADO
    report, ingest = store.ingest_response(resp, adapter.contract)
    assert report.ok is False
    assert ingest["inserted"] == 0
    assert ingest["updated"] == 0
    assert store.is_runnable("lomadee") is False
