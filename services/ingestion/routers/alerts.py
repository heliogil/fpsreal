"""Price-drop / R$/FPS alert subscription endpoint (Etapa 1: storage + validation).

POST /alerts/price-drop  { email, product_id?, target_price_brl?, target_rs_per_fps?, build_query? }

Stores alert intent in ``price_alerts`` (created lazily if missing so existing
deployments don't break before a migration runs). Actual e-mail/Telegram
dispatch is wired in Etapa 2 when the external provider credentials are set.
"""
from __future__ import annotations

import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db

router = APIRouter(tags=["alerts"])

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

_ENSURE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS price_alerts (
    id SERIAL PRIMARY KEY,
    email VARCHAR(254) NOT NULL,
    product_id INTEGER NULL,
    target_price_brl NUMERIC(10, 2) NULL,
    target_rs_per_fps NUMERIC(10, 2) NULL,
    build_query VARCHAR(512) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)
"""


class PriceAlertIn(BaseModel):
    email: str = Field(..., min_length=5, max_length=254)
    product_id: Optional[int] = Field(None, gt=0)
    target_price_brl: Optional[float] = Field(None, gt=0, le=500000)
    target_rs_per_fps: Optional[float] = Field(None, gt=0, le=10000)
    build_query: Optional[str] = Field(None, max_length=512)

    @field_validator("email")
    @classmethod
    def _check_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not _EMAIL_RE.match(cleaned):
            raise ValueError("E-mail inválido")
        return cleaned


@router.post("/price-drop")
async def subscribe_price_alert(
    body: PriceAlertIn, db: AsyncSession = Depends(get_db)
) -> dict:
    if body.product_id is None and not body.build_query:
        raise HTTPException(
            status_code=422,
            detail="Informe product_id ou build_query para criar o alerta.",
        )

    await db.execute(text(_ENSURE_TABLE_SQL))
    res = await db.execute(
        text(
            "INSERT INTO price_alerts "
            "(email, product_id, target_price_brl, target_rs_per_fps, build_query) "
            "VALUES (:email, :pid, :tp, :trf, :bq) RETURNING id"
        ),
        {
            "email": body.email,
            "pid": body.product_id,
            "tp": body.target_price_brl,
            "trf": body.target_rs_per_fps,
            "bq": body.build_query,
        },
    )
    alert_id = res.scalar_one()
    await db.commit()
    return {"status": "subscribed", "id": alert_id}
