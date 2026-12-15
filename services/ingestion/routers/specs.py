"""Revisão de conflitos de especificação — fila de socket/RAM não confirmados.

Mesmo padrão do routers/visuals.py: NADA aqui gera observação nem resolve
sozinho — só LISTA os conflitos abertos (spec_conflicts.resolved_at IS NULL)
e deixa o operador resolver. A geração/reconciliação continua em
``seed.ingest_specs``, que é o caminho auditado.

SEGURANÇA: gated por segredo em ``SPECS_REVIEW_TOKEN``. Sem a variável de
ambiente, os endpoints respondem 404 — mesmo tratamento do gate de visuals.
"""
from __future__ import annotations

import hmac
import json
import os
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db

router = APIRouter(tags=["specs"])


def _check_token(token: Optional[str]) -> None:
    secret = os.environ.get("SPECS_REVIEW_TOKEN")
    if not secret:
        raise HTTPException(status_code=404, detail="not found")
    if not token or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=404, detail="not found")


class ConflictRow(BaseModel):
    sku: str
    name: str
    attribute: str
    candidates: list
    reason: str
    detected_at: str


class ConflictList(BaseModel):
    total: int
    rows: List[ConflictRow]


class ResolveAction(BaseModel):
    sku: str
    attribute: str
    value: str


@router.get("/conflicts", response_model=ConflictList)
async def list_conflicts(
    token: Optional[str] = Header(default=None, alias="X-Review-Token"),
    db: AsyncSession = Depends(get_db),
) -> ConflictList:
    _check_token(token)
    rows = (await db.execute(text(
        """
        SELECT p.sku, p.name, c.attribute, c.candidates, c.reason, c.detected_at
        FROM spec_conflicts c JOIN products p ON p.id = c.product_id
        WHERE c.resolved_at IS NULL
        ORDER BY p.sku, c.attribute
        """
    ))).mappings().all()
    return ConflictList(
        total=len(rows),
        rows=[
            ConflictRow(
                sku=r["sku"], name=r["name"], attribute=r["attribute"],
                candidates=r["candidates"], reason=r["reason"] or "",
                detected_at=r["detected_at"].isoformat(),
            )
            for r in rows
        ],
    )


_VALID_VALUES = {
    "socket": {"AM4", "AM5", "LGA1200", "LGA1700", "LGA1851"},
    "ram_type": {"DDR4", "DDR5"},
}

#: mesma faixa sã do specs/llm_adapter.py e seed/ingest_specs.py — duplicada
#: de propósito, ver nota em ingest_specs.py
_NUMERIC_RANGES_MM = {
    "length_mm": (100.0, 450.0),
    "height_mm": (25.0, 200.0),
    "max_gpu_length_mm": (150.0, 500.0),
    "max_cooler_height_mm": (100.0, 250.0),
}


def _validate_resolve_value(attribute: str, value: str) -> None:
    valid = _VALID_VALUES.get(attribute)
    if valid is not None:
        if value not in valid:
            raise HTTPException(status_code=422, detail=f"valor inválido: {sorted(valid)}")
        return
    num_range = _NUMERIC_RANGES_MM.get(attribute)
    if num_range is None:
        raise HTTPException(status_code=422, detail=f"atributo desconhecido: {attribute!r}")
    try:
        num = float(value)
    except ValueError:
        raise HTTPException(status_code=422, detail=f"{attribute} precisa de um número (mm)")
    lo, hi = num_range
    if not (lo <= num <= hi):
        raise HTTPException(status_code=422, detail=f"{attribute}={num}mm fora da faixa sã {lo:g}-{hi:g}mm")


@router.post("/resolve")
async def resolve_conflict(
    body: ResolveAction,
    token: Optional[str] = Header(default=None, alias="X-Review-Token"),
    db: AsyncSession = Depends(get_db),
) -> dict:
    _check_token(token)
    _validate_resolve_value(body.attribute, body.value)

    row = (await db.execute(
        text("SELECT id FROM products WHERE sku = :sku"), {"sku": body.sku}
    )).first()
    if row is None:
        raise HTTPException(status_code=404, detail="SKU não encontrado")
    pid = row[0]

    patch = json.dumps({body.attribute: body.value})
    await db.execute(
        text("UPDATE products SET specs = specs || CAST(:patch AS jsonb), updated_at = now() "
             "WHERE id = :pid"),
        {"patch": patch, "pid": pid},
    )
    await db.execute(
        text("UPDATE spec_conflicts SET resolved_at = now(), resolved_value = :value, "
             "resolved_by = 'web' WHERE product_id = :pid AND attribute = :attribute"),
        {"value": body.value, "pid": pid, "attribute": body.attribute},
    )
    await db.commit()
    return {"ok": True}
