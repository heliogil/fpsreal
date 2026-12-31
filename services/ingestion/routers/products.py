"""Catalog products endpoints.

Read-only views over the ``products`` table joined with their cheapest
available offer. No mutations — ingestion is the only writer and runs
out-of-band.
"""
from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db
from models import Merchant, Offer, Product, Variant
from piso_gamer import classify_apu_piso, classify_gpu_piso, get_piso_threshold_fps, is_piso_gamer_enabled
from seed.performance_data import GPU_CALIBRATION_GRADE

router = APIRouter(tags=["products"])


class OfferSummary(BaseModel):
    merchant_id: int
    price_brl: float
    url: str
    affiliate_url: Optional[str] = None
    is_available: bool

    class Config:
        from_attributes = True


class AmazonLinkOut(BaseModel):
    """Link-only Amazon payload: NEVER includes price, stock, image, or rating."""
    url: str
    label: str = "Ver preço na Amazon"
    position: str = "normal"  # "below_primary" | "normal"
    link_only: bool = True


class ProductOut(BaseModel):
    id: int
    sku: str
    name: str
    category: str
    brand: Optional[str] = None
    specs: dict = {}
    is_active: bool
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    cheapest_offer: Optional[OfferSummary] = None
    offer_label: Optional[str] = None
    amazon_link: Optional[AmazonLinkOut] = None
    piso_gamer: Optional[dict] = None
    fps_grade: Optional[str] = None

    class Config:
        from_attributes = True


def _piso_for_product(p: Product, threshold_fps: float, enabled: bool) -> tuple[Optional[dict], Optional[str]]:
    if not enabled:
        return None, None
    specs = p.specs or {}
    if p.category == "gpu":
        agg = specs.get("fps_1080p_agg")
        return classify_gpu_piso(float(agg) if agg is not None else None, threshold_fps=threshold_fps), GPU_CALIBRATION_GRADE.get(p.sku)
    if p.category == "cpu" and specs.get("is_apu"):
        igpu_agg = specs.get("igpu_fps_1080p_agg")
        return classify_apu_piso(float(igpu_agg) if igpu_agg is not None else None, threshold_fps=threshold_fps), "C"
    return None, None


@router.get("/", response_model=List[ProductOut])
async def list_products(
    category: Optional[str] = Query(
        None,
        description="Filter by category: cpu, gpu, ram, motherboard, storage, psu, case, cooler, fan",
    ),
    is_active: bool = Query(True),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> List[ProductOut]:
    """List products, optionally filtered by category.

    The list is paginated and ordered by id. Each entry includes the
    cheapest available offer across all merchants at the time of the
    query.
    """
    stmt = select(Product).where(Product.is_active == is_active)
    if category:
        stmt = stmt.where(Product.category == category)
    stmt = stmt.order_by(Product.id).limit(limit).offset(offset)
    result = await db.execute(stmt)
    products = result.scalars().unique().all()

    out: List[ProductOut] = []
    cheapest_map, amz_map, label_map = await _cheapest_offers_by_product(db, [p.id for p in products])
    piso_enabled = is_piso_gamer_enabled()
    piso_thr = get_piso_threshold_fps() if piso_enabled else 0.0
    for p in products:
        cheapest = cheapest_map.get(p.id)
        piso_info, fps_grade = _piso_for_product(p, piso_thr, piso_enabled)
        out.append(
            ProductOut(
                id=p.id,
                sku=p.sku,
                name=p.name,
                category=p.category,
                brand=p.brand,
                specs=p.specs or {},
                is_active=p.is_active,
                created_at=p.created_at.isoformat() if p.created_at else None,
                updated_at=p.updated_at.isoformat() if p.updated_at else None,
                cheapest_offer=cheapest,
                offer_label=label_map.get(p.id),
                amazon_link=amz_map.get(p.id),
                piso_gamer=piso_info,
                fps_grade=fps_grade,
            )
        )
    return out


@router.get("/{product_id}", response_model=ProductOut)
async def get_product(product_id: int, db: AsyncSession = Depends(get_db)) -> ProductOut:
    """Fetch a single product by id, with its cheapest available non-Amazon offer."""
    product = await db.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail=f"Product {product_id} not found")
    cheapest_map, amz_map, label_map = await _cheapest_offers_by_product(db, [product_id])
    piso_enabled = is_piso_gamer_enabled()
    piso_thr = get_piso_threshold_fps() if piso_enabled else 0.0
    piso_info, fps_grade = _piso_for_product(product, piso_thr, piso_enabled)
    return ProductOut(
        id=product.id,
        sku=product.sku,
        name=product.name,
        category=product.category,
        brand=product.brand,
        specs=product.specs or {},
        is_active=product.is_active,
        created_at=product.created_at.isoformat() if product.created_at else None,
        updated_at=product.updated_at.isoformat() if product.updated_at else None,
        cheapest_offer=cheapest_map.get(product_id),
        offer_label=label_map.get(product_id),
        amazon_link=amz_map.get(product_id),
        piso_gamer=piso_info,
        fps_grade=fps_grade,
    )


async def _cheapest_offers_by_product(
    db: AsyncSession, product_ids: List[int]
) -> tuple[dict[int, OfferSummary], dict[int, AmazonLinkOut], dict[int, str]]:
    """Return cheapest non-Amazon offer per product_id + link-only Amazon positioning.
    Amazon price is strictly internal (regra 2b) and NEVER serialized publicly."""
    if not product_ids:
        return {}, {}, {}
    stmt = (
        select(Variant.product_id, Offer, Merchant.slug)
        .join(Variant, Variant.id == Offer.variant_id)
        .join(Merchant, Merchant.id == Offer.merchant_id)
        .where(Variant.product_id.in_(product_ids), Offer.is_available.is_(True))
        .order_by(Variant.product_id.asc(), Offer.price_brl.asc())
    )
    rows = (await db.execute(stmt)).all()
    cheapest_out: dict[int, OfferSummary] = {}
    amz_internal_price: dict[int, float] = {}
    amz_url: dict[int, str] = {}

    for pid, offer, mslug in rows:
        if (mslug or "").lower() == "amazon":
            if pid not in amz_internal_price:
                amz_internal_price[pid] = float(offer.price_brl)
                amz_url[pid] = offer.affiliate_url or offer.url
            continue
        if pid not in cheapest_out:
            cheapest_out[pid] = OfferSummary(
                merchant_id=offer.merchant_id,
                price_brl=float(offer.price_brl),
                url=offer.url,
                affiliate_url=offer.affiliate_url,
                is_available=offer.is_available,
            )

    amz_out: dict[int, AmazonLinkOut] = {}
    label_out: dict[int, str] = {}
    for pid in product_ids:
        pub = cheapest_out.get(pid)
        amz_p = amz_internal_price.get(pid)
        if amz_p is not None and (pub is None or amz_p < pub.price_brl):
            amz_out[pid] = AmazonLinkOut(url=amz_url[pid], label="Ver preço na Amazon", position="below_primary", link_only=True)
            if pub is not None:
                label_out[pid] = "Oportunidade sugerida"
        else:
            if amz_p is not None:
                amz_out[pid] = AmazonLinkOut(url=amz_url[pid], label="Ver preço na Amazon", position="normal", link_only=True)
            if pub is not None:
                label_out[pid] = "Menor oferta"

    return cheapest_out, amz_out, label_out


async def _cheapest_offer(db: AsyncSession, product_id: int) -> Optional[OfferSummary]:
    """Return the cheapest *available* non-Amazon offer for a product."""
    cheapest_map, _, _ = await _cheapest_offers_by_product(db, [product_id])
    return cheapest_map.get(product_id)
