"""Indicativo de preco de usado (OLX + ML usado) — referencia sem botao de compra.

- Mantido SEPARADO das ofertas de loja (nunca entra em /offers, ranking ou coroa).
- Exibe somente registros publicados (N >= 10) e frescos (<= 14 dias).
- Guardado pela feature flag FEATURE_USED_INDICATIVE (nasce desligada).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db
from models import UsedPriceIndicative
from used_prices_math import MAX_FRESHNESS_DAYS, format_indicative_label, is_used_indicative_enabled

router = APIRouter(tags=["used-prices"])


class UsedIndicativeOut(BaseModel):
    product_sku: str
    source: str
    n_valid: int
    median_brl: float
    p25_brl: float
    p75_brl: float
    collected_at: str
    label: str
    is_offer: bool = False  # contrato explicito: nunca e oferta nem tem botao de compra


@router.get("/", response_model=Dict[str, List[UsedIndicativeOut]])
async def list_used_indicatives(
    sku: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, List[UsedIndicativeOut]]:
    if not is_used_indicative_enabled():
        return {}
    cutoff = datetime.now(timezone.utc) - timedelta(days=MAX_FRESHNESS_DAYS)
    stmt = (
        select(UsedPriceIndicative)
        .where(
            UsedPriceIndicative.is_published.is_(True),
            UsedPriceIndicative.status == "ok",
            UsedPriceIndicative.n_valid >= 10,
            UsedPriceIndicative.collected_at >= cutoff,
        )
        .order_by(UsedPriceIndicative.product_sku.asc(), UsedPriceIndicative.source.asc(), desc(UsedPriceIndicative.collected_at))
    )
    if sku:
        stmt = stmt.where(UsedPriceIndicative.product_sku == sku)
    rows = (await db.execute(stmt)).scalars().all()

    seen: set[tuple[str, str]] = set()
    out: Dict[str, List[UsedIndicativeOut]] = {}
    for r in rows:
        key = (r.product_sku, r.source)
        if key in seen or r.median_brl is None or r.p25_brl is None or r.p75_brl is None:
            continue
        seen.add(key)
        out.setdefault(r.product_sku, []).append(
            UsedIndicativeOut(
                product_sku=r.product_sku,
                source=r.source,
                n_valid=r.n_valid,
                median_brl=float(r.median_brl),
                p25_brl=float(r.p25_brl),
                p75_brl=float(r.p75_brl),
                collected_at=r.collected_at.isoformat(),
                label=format_indicative_label(r.source, r.n_valid, r.collected_at),
                is_offer=False,
            )
        )
    return out
