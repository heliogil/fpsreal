"""Offer (price) endpoints.

Prices come exclusively from official affiliate feeds; until a feed is wired
these return honest-empty results ([] / null). Shapes match the web contract
(``types.ts`` → ``Offer & { merchant: Merchant }``): DB ``is_available`` maps
to ``in_stock`` and ``last_seen_at`` to ``last_checked_at``.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db
from models import Merchant, Offer, PriceHistory, Variant

router = APIRouter(tags=["offers"])


def _merchant(m: Merchant) -> dict:
    return {
        "id": m.id,
        "name": m.name,
        "slug": m.slug,
        "affiliate_base_url": m.affiliate_base_url or "",
        "affiliate_param": "",  # not modelled yet; feed integration will set it
        "is_active": m.is_active,
        "created_at": None,
    }


def _amazon_link_payload(offer: Offer, position: str) -> dict:
    """Payload público link-only para Amazon: NUNCA inclui preço, estoque,
    imagem salva ou avaliação (Políticas do Programa de Associados Amazon)."""
    return {
        "url": offer.affiliate_url or offer.url,
        "label": "Ver preço na Amazon",
        "position": position,  # "below_primary" | "normal"
        "link_only": True,
    }


def _compute_amazon_positioning(
    best_public_price: Optional[float],
    amazon_internal_price: Optional[float],
) -> tuple[str, str]:
    """Regra 2b (decisão do Hélio, 22/12/2026):
    Usa o preço interno da Amazon SOMENTE para decidir posição — nunca é exposto.
    Retorna `(offer_label_para_segunda_oferta, amazon_position)`.
    """
    if amazon_internal_price is not None and (
        best_public_price is None or amazon_internal_price < best_public_price
    ):
        return ("Oportunidade sugerida", "below_primary")
    return ("Menor oferta", "normal")


def _offer_with_merchant(o: Offer, m: Merchant) -> dict:
    if (m.slug or "").lower() == "amazon":
        return {
            "id": o.id,
            "variant_id": o.variant_id,
            "merchant_id": o.merchant_id,
            "link_only": True,
            "label": "Ver preço na Amazon",
            "url": o.affiliate_url or o.url,
            "merchant": _merchant(m),
        }
    return {
        "id": o.id,
        "variant_id": o.variant_id,
        "merchant_id": o.merchant_id,
        "price_brl": float(o.price_brl),
        "in_stock": o.is_available,
        "url": o.affiliate_url or o.url,
        "last_checked_at": o.last_seen_at.isoformat() if o.last_seen_at else None,
        "merchant": _merchant(m),
    }


@router.get("", response_model=None)
@router.get("/", response_model=None)
async def list_offers(
    variant: int = Query(..., description="Variant id"),
    db: AsyncSession = Depends(get_db),
):
    """All available non-Amazon offers ordered by price, plus link-only Amazon (regra 2b)."""
    stmt = (
        select(Offer, Merchant)
        .join(Merchant, Merchant.id == Offer.merchant_id)
        .where(Offer.variant_id == variant, Offer.is_available.is_(True))
    )
    rows = (await db.execute(stmt)).all()
    public_rows = sorted(
        [(o, m) for o, m in rows if (m.slug or "").lower() != "amazon"],
        key=lambda x: float(x[0].price_brl),
    )
    amazon_rows = [(o, m) for o, m in rows if (m.slug or "").lower() == "amazon"]

    best_public_price = float(public_rows[0][0].price_brl) if public_rows else None
    amz_internal = min((float(o.price_brl) for o, _ in amazon_rows), default=None)
    offer_label, amz_pos = _compute_amazon_positioning(best_public_price, amz_internal)

    out = []
    for idx, (o, m) in enumerate(public_rows):
        item = _offer_with_merchant(o, m)
        if idx == 0:
            item["offer_label"] = offer_label
        out.append(item)

    if amazon_rows:
        amz_o, amz_m = amazon_rows[0]
        amz_item = _offer_with_merchant(amz_o, amz_m)
        amz_item["position"] = amz_pos
        if amz_pos == "below_primary" and out:
            out.insert(1, amz_item)
        else:
            out.append(amz_item)
    return out


@router.get("/best", response_model=None)
async def best_offer(
    product: int = Query(..., description="Product id"),
    db: AsyncSession = Depends(get_db),
):
    """Cheapest available non-Amazon offer across all variants of a product.
    Amazon is strictly link-only and NEVER wins best_offer or leaks price."""
    stmt = (
        select(Offer, Merchant)
        .join(Merchant, Merchant.id == Offer.merchant_id)
        .join(Variant, Variant.id == Offer.variant_id)
        .where(Variant.product_id == product, Offer.is_available.is_(True))
    )
    rows = (await db.execute(stmt)).all()
    public_rows = sorted(
        [(o, m) for o, m in rows if (m.slug or "").lower() != "amazon"],
        key=lambda x: float(x[0].price_brl),
    )
    if not public_rows:
        return None
    amazon_rows = [(o, m) for o, m in rows if (m.slug or "").lower() == "amazon"]
    o, m = public_rows[0]
    amz_internal = min((float(ao.price_brl) for ao, _ in amazon_rows), default=None)
    offer_label, amz_pos = _compute_amazon_positioning(float(o.price_brl), amz_internal)
    payload = _offer_with_merchant(o, m)
    payload["offer_label"] = offer_label
    if amazon_rows:
        payload["amazon_link"] = _amazon_link_payload(amazon_rows[0][0], amz_pos)
    return payload


@router.get("/{offer_id}/history", response_model=None)
async def price_history(
    offer_id: int,
    days: int = Query(30, ge=1, le=365),
    db: AsyncSession = Depends(get_db),
):
    """Price history points for an offer, newest first."""
    stmt = (
        select(PriceHistory)
        .where(PriceHistory.offer_id == offer_id)
        .order_by(PriceHistory.recorded_at.desc())
        .limit(500)
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {"ts": r.recorded_at.isoformat() if r.recorded_at else None,
         "price_brl": float(r.price_brl)}
        for r in rows
    ]
