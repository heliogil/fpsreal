"""Admin router — Rei do FPS operational dashboard API.

Protected by ``X-Admin-Token`` header compared in constant time against
``ADMIN_TOKEN``. Never returns secret values — only boolean status flags,
aggregated metrics, moderation queues, and safe action triggers.
"""
from __future__ import annotations

import datetime as dt
import hmac
import os
from typing import Literal, Optional

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db
from seed.radar_pautas import CHANNELS, _fetch_channel

router = APIRouter(tags=["admin"])


def _require_admin(
    x_admin_token: Optional[str] = Header(default=None, alias="X-Admin-Token"),
) -> None:
    secret = os.environ.get("ADMIN_TOKEN", "")
    if not secret or not x_admin_token or not hmac.compare_digest(x_admin_token, secret):
        raise HTTPException(status_code=404, detail="not found")


async def _table_exists(db: AsyncSession, name: str) -> bool:
    return bool(
        (await db.execute(text("SELECT to_regclass(:t) IS NOT NULL"), {"t": f"public.{name}"})).scalar()
    )


@router.get("/overview")
async def admin_overview(
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    # 1. Affiliate clicks (7d / 30d + by merchant)
    clicks_7d = 0
    clicks_30d = 0
    by_merchant: list[dict] = []
    if await _table_exists(db, "affiliate_clicks"):
        row = (
            await db.execute(
                text(
                    "SELECT "
                    "COUNT(*) FILTER (WHERE clicked_at >= now() - interval '7 days') AS c7, "
                    "COUNT(*) FILTER (WHERE clicked_at >= now() - interval '30 days') AS c30 "
                    "FROM affiliate_clicks"
                )
            )
        ).first()
        if row:
            clicks_7d, clicks_30d = int(row[0] or 0), int(row[1] or 0)
        mrows = (
            await db.execute(
                text(
                    "SELECT m.slug, m.name, COUNT(*) AS cnt "
                    "FROM affiliate_clicks ac "
                    "JOIN offers o ON o.id = ac.offer_id "
                    "JOIN merchants m ON m.id = o.merchant_id "
                    "WHERE ac.clicked_at >= now() - interval '30 days' "
                    "GROUP BY m.slug, m.name ORDER BY cnt DESC"
                )
            )
        ).mappings().all()
        by_merchant = [dict(r) for r in mrows]

    # 2. Offers (real vs amostra)
    offers_real = 0
    offers_sample = 0
    if await _table_exists(db, "offers"):
        orow = (
            await db.execute(
                text(
                    "SELECT "
                    "COUNT(*) FILTER (WHERE m.slug <> 'amostra' AND o.is_available) AS real_cnt, "
                    "COUNT(*) FILTER (WHERE m.slug = 'amostra' AND o.is_available) AS sample_cnt "
                    "FROM offers o JOIN merchants m ON m.id = o.merchant_id"
                )
            )
        ).first()
        if orow:
            offers_real, offers_sample = int(orow[0] or 0), int(orow[1] or 0)

    # 3. Alerts, clips, visuals, conflicts
    alerts_count = 0
    if await _table_exists(db, "price_alerts"):
        alerts_count = int(
            (await db.execute(text("SELECT COUNT(*) FROM price_alerts WHERE is_active"))).scalar() or 0
        )

    clips_pending = 0
    clips_approved = 0
    if await _table_exists(db, "community_clips"):
        crow = (
            await db.execute(
                text(
                    "SELECT "
                    "COUNT(*) FILTER (WHERE status = 'pending'), "
                    "COUNT(*) FILTER (WHERE status = 'approved') "
                    "FROM community_clips"
                )
            )
        ).first()
        if crow:
            clips_pending, clips_approved = int(crow[0] or 0), int(crow[1] or 0)

    visuals_approved = visuals_pending = 0
    if await _table_exists(db, "product_visuals"):
        vrow = (
            await db.execute(
                text(
                    "SELECT "
                    "COUNT(*) FILTER (WHERE reviewed_at IS NOT NULL), "
                    "COUNT(*) FILTER (WHERE reviewed_at IS NULL) "
                    "FROM product_visuals"
                )
            )
        ).first()
        if vrow:
            visuals_approved, visuals_pending = int(vrow[0] or 0), int(vrow[1] or 0)

    conflicts_open = 0
    if await _table_exists(db, "spec_conflicts"):
        conflicts_open = int(
            (await db.execute(text("SELECT COUNT(*) FROM spec_conflicts WHERE resolved_at IS NULL"))).scalar() or 0
        )

    # 4. Boolean integration flags (NEVER expose secret values)
    integrations = {
        "awin_api": bool(os.environ.get("AWIN_API_TOKEN") and os.environ.get("AWIN_PUBLISHER_ID")),
        "awin_feed_url": bool(os.environ.get("AWIN_FEED_URL")),
        "ml_api": bool(os.environ.get("ML_APP_ID") and os.environ.get("ML_CLIENT_SECRET")),
        "ml_affiliate_tag": bool(os.environ.get("ML_AFFILIATE_TAG")),
        "amazon_tag": bool(os.environ.get("AMAZON_ASSOCIATE_TAG")),
        "brevo_email": bool(os.environ.get("BREVO_API_KEY")),
        "adsense": bool(os.environ.get("ADSENSE_CLIENT")),
        "visuals_review": bool(os.environ.get("VISUALS_REVIEW_TOKEN")),
    }

    return {
        "clicks_7d": clicks_7d,
        "clicks_30d": clicks_30d,
        "clicks_by_merchant": by_merchant,
        "offers_real": offers_real,
        "offers_sample": offers_sample,
        "price_alerts_active": alerts_count,
        "clips_pending": clips_pending,
        "clips_approved": clips_approved,
        "visuals_approved": visuals_approved,
        "visuals_pending": visuals_pending,
        "conflicts_open": conflicts_open,
        "integrations": integrations,
    }


@router.get("/clips")
async def admin_list_clips(
    status: str = "pending",
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    if not await _table_exists(db, "community_clips"):
        return []
    rows = (
        await db.execute(
            text(
                "SELECT id, video_url, game_slug, cpu_name, gpu_name, resolution, "
                "avg_fps, handle, status, created_at "
                "FROM community_clips WHERE status = :st "
                "ORDER BY created_at DESC LIMIT 100"
            ),
            {"st": status},
        )
    ).mappings().all()
    return [
        {**dict(r), "created_at": r["created_at"].isoformat() if r["created_at"] else None}
        for r in rows
    ]


@router.post("/clips/{clip_id}/{action}")
async def admin_moderate_clip(
    clip_id: int,
    action: Literal["approve", "reject"],
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not await _table_exists(db, "community_clips"):
        raise HTTPException(status_code=404, detail="not found")
    new_status = "approved" if action == "approve" else "rejected"
    res = await db.execute(
        text("UPDATE community_clips SET status = :st WHERE id = :cid"),
        {"st": new_status, "cid": clip_id},
    )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="clip not found")
    return {"id": clip_id, "status": new_status}


@router.get("/radar")
async def admin_radar(
    days: int = 7,
    _: None = Depends(_require_admin),
) -> dict:
    days = max(1, min(days, 30))
    cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)
    items = []
    with httpx.Client(headers={"User-Agent": "ReiDoFPS-Radar/1.0"}) as client:
        for name, cid, focus in CHANNELS:
            items.extend(_fetch_channel(client, name, cid, focus, cutoff))

    order = {"P0": 0, "P1": 1, "P2": 2}
    ranked = sorted(items, key=lambda x: (order[x.priority], -x.published.timestamp()))
    return {
        "days": days,
        "total": len(ranked),
        "items": [
            {
                "priority": it.priority,
                "channel": it.channel,
                "focus": it.focus,
                "published": it.published.strftime("%d/%m %H:%M"),
                "title": it.title,
                "url": it.url,
            }
            for it in ranked[:40]
        ],
    }


@router.post("/sync-prices")
async def admin_sync_prices(_: None = Depends(_require_admin)) -> dict:
    from seed.sync_prices import run as run_sync
    rc = run_sync()
    return {"ok": rc == 0}
