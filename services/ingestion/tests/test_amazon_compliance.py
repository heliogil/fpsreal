"""Trava permanente de conformidade Amazon Associados (link-only).

Garante que ofertas do merchant `amazon`:
1. Nunca exponham `price_brl`, `in_stock`, `image_url` ou `rating` em payload público.
2. Nunca entrem em `crown_reis.py`, `best_by_budget.py` ou `cheapest_offer`.
3. Apliquem corretamente a regra 2b (posicionamento relativo usando preço interno,
   trocando o rótulo da 2ª oferta para "Oportunidade sugerida" sem vazar preço).
4. Mantenham a declaração obrigatória visível no rodapé do site.
"""
from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

from routers.offers import _amazon_link_payload, _compute_amazon_positioning, _offer_with_merchant

INGESTION_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[3]


def test_amazon_offer_never_leaks_price_or_stock():
    amz_merchant = SimpleNamespace(
        id=99,
        name="Amazon",
        slug="amazon",
        affiliate_base_url="https://www.amazon.com.br/?tag=reidofps-20",
        is_active=True,
    )
    amz_offer = SimpleNamespace(
        id=1234,
        variant_id=55,
        merchant_id=99,
        price_brl=1999.90,
        is_available=True,
        url="https://www.amazon.com.br/dp/B0EXAMPLE?tag=reidofps-20",
        affiliate_url="https://www.amazon.com.br/dp/B0EXAMPLE?tag=reidofps-20",
        last_seen_at=None,
    )
    payload = _offer_with_merchant(amz_offer, amz_merchant)
    assert payload["link_only"] is True
    assert payload["label"] == "Ver preço na Amazon"
    for forbidden in ("price_brl", "in_stock", "image_url", "rating", "reviews"):
        assert forbidden not in payload, f"Amazon payload vazou campo proibido: {forbidden}"

    link = _amazon_link_payload(amz_offer, "below_primary")
    for forbidden in ("price_brl", "in_stock", "image_url", "rating", "reviews"):
        assert forbidden not in link, f"Amazon link payload vazou campo proibido: {forbidden}"


def test_amazon_positioning_rule_2b():
    # Amazon internamente mais barata → "Oportunidade sugerida" + "below_primary"
    label, pos = _compute_amazon_positioning(best_public_price=2500.0, amazon_internal_price=2200.0)
    assert label == "Oportunidade sugerida"
    assert pos == "below_primary"

    # Amazon internamente mais cara/igual → "Menor oferta" + "normal"
    label2, pos2 = _compute_amazon_positioning(best_public_price=2200.0, amazon_internal_price=2500.0)
    assert label2 == "Menor oferta"
    assert pos2 == "normal"


def test_amazon_excluded_from_crown_and_best_by_budget():
    crown_src = (INGESTION_ROOT / "seed/crown_reis.py").read_text(encoding="utf-8")
    bbb_src = (INGESTION_ROOT / "seed/best_by_budget.py").read_text(encoding="utf-8")
    prod_src = (INGESTION_ROOT / "routers/products.py").read_text(encoding="utf-8")
    assert "m.slug <> 'amazon'" in crown_src
    assert "m.slug <> 'amazon'" in bbb_src
    assert '"amazon"' in prod_src


def test_amazon_disclosure_present_in_layout():
    layout_path = REPO_ROOT / "apps/web/src/app/layout.tsx"
    if not layout_path.is_file():
        # Dentro do container pcb_api o frontend não está montado; pula leitura do repo web
        return
    src = layout_path.read_text(encoding="utf-8")
    required = "Como participante do Programa de Associados da Amazon, sou remunerado pelas compras qualificadas efetuadas"
    assert required in src
