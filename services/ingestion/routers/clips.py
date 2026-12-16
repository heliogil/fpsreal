"""Community gameplay/setup clip submission (crowdsourced, zero-disk on VPS).

POST /clips/submit  -> stores pending clip metadata + license consent
GET  /clips/pending -> gated by X-Review-Token (VISUALS_REVIEW_TOKEN)
"""
from __future__ import annotations

import hmac
import os
from typing import Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from deps import get_db

router = APIRouter(tags=["clips"])

_ENSURE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS community_clips (
    id SERIAL PRIMARY KEY,
    video_url VARCHAR(512) NOT NULL,
    game_slug VARCHAR(64) NOT NULL,
    cpu_name VARCHAR(120) NOT NULL,
    gpu_name VARCHAR(120) NOT NULL,
    resolution VARCHAR(16) NOT NULL DEFAULT '1080p',
    avg_fps INTEGER NULL,
    handle VARCHAR(80) NOT NULL,
    license_granted BOOLEAN NOT NULL DEFAULT TRUE,
    status VARCHAR(24) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)
"""


_ALLOWED_VIDEO_HOSTS = (
    "youtube.com",
    "youtu.be",
    "drive.google.com",
    "streamable.com",
    "vimeo.com",
    "twitch.tv",
    "clips.twitch.tv",
)


class ClipSubmitIn(BaseModel):
    video_url: str = Field(..., min_length=10, max_length=512)
    game_slug: str = Field(..., min_length=2, max_length=64)
    cpu_name: str = Field(..., min_length=2, max_length=120)
    gpu_name: str = Field(..., min_length=2, max_length=120)
    resolution: str = Field("1080p", pattern="^(1080p|1440p|4k)$")
    avg_fps: Optional[int] = Field(None, gt=0, le=1000)
    handle: str = Field(..., min_length=2, max_length=80)
    license_granted: bool
    website: Optional[str] = Field(None, max_length=120)  # honeypot anti-bot

    @field_validator("video_url")
    @classmethod
    def _check_url(cls, v: str) -> str:
        u = v.strip()
        p = urlparse(u)
        host = (p.hostname or "").lower()
        if p.scheme != "https" or not host:
            raise ValueError("Use uma URL https:// válida.")
        if not any(host == d or host.endswith("." + d) for d in _ALLOWED_VIDEO_HOSTS):
            raise ValueError("Use um link do YouTube, Google Drive, Streamable, Vimeo ou Twitch.")
        return u


@router.post("/submit")
async def submit_clip(
    body: ClipSubmitIn, db: AsyncSession = Depends(get_db)
) -> dict:
    if body.website:
        # Honeypot preenchido por bot: responde 200 sem gravar lixo no banco
        return {"status": "received", "id": 0}
    if not body.license_granted:
        raise HTTPException(
            status_code=422,
            detail="É obrigatório autorizar o uso do clipe com crédito.",
        )

    await db.execute(text(_ENSURE_TABLE_SQL))
    res = await db.execute(
        text(
            "INSERT INTO community_clips "
            "(video_url, game_slug, cpu_name, gpu_name, resolution, avg_fps, handle, license_granted) "
            "VALUES (:url, :game, :cpu, :gpu, :res, :fps, :handle, true) RETURNING id"
        ),
        {
            "url": body.video_url,
            "game": body.game_slug.strip(),
            "cpu": body.cpu_name.strip(),
            "gpu": body.gpu_name.strip(),
            "res": body.resolution,
            "fps": body.avg_fps,
            "handle": body.handle.strip(),
        },
    )
    clip_id = res.scalar_one()
    await db.commit()
    return {"status": "received", "id": clip_id}


@router.get("/pending")
async def list_pending_clips(
    token: Optional[str] = Header(default=None, alias="X-Review-Token"),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    secret = os.environ.get("VISUALS_REVIEW_TOKEN")
    if not secret or not token or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=404, detail="not found")
    await db.execute(text(_ENSURE_TABLE_SQL))
    rows = (
        await db.execute(
            text(
                "SELECT id, video_url, game_slug, cpu_name, gpu_name, resolution, "
                "avg_fps, handle, status, created_at "
                "FROM community_clips WHERE status = 'pending' ORDER BY created_at DESC LIMIT 100"
            )
        )
    ).mappings().all()
    return [
        {**dict(r), "created_at": r["created_at"].isoformat() if r["created_at"] else None}
        for r in rows
    ]
