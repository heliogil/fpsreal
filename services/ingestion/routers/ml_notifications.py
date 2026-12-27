"""Mercado Livre notification receiver (receive-only).

Persists every incoming POST notification verbatim to ``ml_notifications``
without triggering syncs, price updates, or any side effects. Retries
(``attempts > 1``) are always stored as new rows (no destructive dedup).
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db

log = logging.getLogger("pcb.ml_notifications")
router = APIRouter(tags=["ml-notifications"])

MAX_BODY_BYTES = 262_144  # 256 KB; real ML payloads are < 4 KB
_REDACTED_HEADERS = frozenset({"authorization", "cookie", "proxy-authorization"})

_INSERT_SQL = text(
    """
    INSERT INTO ml_notifications (
        ml_id,
        topic,
        resource,
        user_id,
        application_id,
        attempts,
        sent_at,
        payload,
        raw_body,
        headers,
        received_at
    ) VALUES (
        :ml_id,
        :topic,
        :resource,
        :user_id,
        :application_id,
        :attempts,
        :sent_at,
        CAST(:payload AS jsonb),
        :raw_body,
        CAST(:headers AS jsonb),
        :received_at
    )
    RETURNING id
    """
)


def _as_str(value: Any, max_len: int) -> str | None:
    if value is None:
        return None
    s = str(value).strip()
    return s[:max_len] if s else None


def _as_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _as_datetime(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    raw = value.strip()
    if raw.endswith("Z"):
        raw = f"{raw[:-1]}+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _sanitize_headers(request: Request) -> dict[str, str]:
    return {
        k: ("[redacted]" if k.lower() in _REDACTED_HEADERS else v)
        for k, v in request.headers.items()
    }


@router.get("")
async def ml_notifications_health() -> dict[str, str]:
    """Minimal liveness probe for external checks and DevCenter validation."""
    return {"status": "ok", "service": "ml-notifications", "mode": "receive-only"}


@router.post("")
async def receive_ml_notification(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Accept and persist a Mercado Livre webhook notification (no side effects)."""
    raw_bytes = await request.body()
    if len(raw_bytes) > MAX_BODY_BYTES:
        raise HTTPException(status_code=413, detail="payload too large")

    raw_body = raw_bytes.decode("utf-8", errors="replace")
    received_at = datetime.now(timezone.utc)

    parsed: Any = None
    try:
        parsed = json.loads(raw_body) if raw_body.strip() else None
    except ValueError:
        parsed = None

    data = parsed if isinstance(parsed, dict) else {}
    ml_id = _as_str(data.get("_id"), 128)
    topic = _as_str(data.get("topic"), 128)
    resource = _as_str(data.get("resource"), 512)
    user_id = _as_int(data.get("user_id"))
    application_id = _as_int(data.get("application_id"))
    attempts = _as_int(data.get("attempts"))
    sent_at = _as_datetime(data.get("sent"))
    headers = _sanitize_headers(request)

    result = await db.execute(
        _INSERT_SQL,
        {
            "ml_id": ml_id,
            "topic": topic,
            "resource": resource,
            "user_id": user_id,
            "application_id": application_id,
            "attempts": attempts,
            "sent_at": sent_at,
            "payload": json.dumps(parsed) if parsed is not None else None,
            "raw_body": raw_body,
            "headers": json.dumps(headers),
            "received_at": received_at,
        },
    )
    row_id = result.scalar_one()
    await db.commit()

    log.info(
        "ml_notification_received id=%s ml_id=%s topic=%s resource=%s attempts=%s",
        row_id,
        ml_id,
        topic,
        resource,
        attempts,
    )
    return {"ok": True, "id": row_id}
