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
        "accounts_enabled": os.environ.get("ACCOUNTS_ENABLED", "").strip().lower() in ("1", "true", "yes", "on"),
        "google_oauth": bool(os.environ.get("GOOGLE_CLIENT_ID") and os.environ.get("GOOGLE_CLIENT_SECRET")),
        "adsense": bool(os.environ.get("ADSENSE_CLIENT")),
        "visuals_review": bool(os.environ.get("VISUALS_REVIEW_TOKEN")),
        "umami": bool(os.environ.get("UMAMI_WEBSITE_ID") and os.environ.get("UMAMI_DB_PASSWORD")),
        "gsc_api": bool(os.environ.get("GSC_SERVICE_ACCOUNT_JSON") or os.environ.get("GSC_CREDENTIALS_FILE")),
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


@router.get("/offers")
async def admin_offers(
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not await _table_exists(db, "products"):
        return {"total_products": 0, "covered_real": 0, "rows": []}
    rows = (
        await db.execute(
            text(
                "SELECT p.id AS product_id, p.sku, p.name, p.category, "
                "o.id AS offer_id, o.price_brl, o.is_available, o.url, "
                "m.slug AS merchant_slug, m.name AS merchant_name "
                "FROM products p "
                "LEFT JOIN variants v ON v.product_id = p.id "
                "LEFT JOIN offers o ON o.variant_id = v.id "
                "LEFT JOIN merchants m ON m.id = o.merchant_id "
                "WHERE p.is_active "
                "ORDER BY (m.slug = 'amostra') ASC, p.category, p.name, o.price_brl ASC NULLS LAST "
                "LIMIT 150"
            )
        )
    ).mappings().all()
    covered_real = len({r["product_id"] for r in rows if r["offer_id"] and r["merchant_slug"] != "amostra" and r["is_available"]})
    total_products = len({r["product_id"] for r in rows})
    return {
        "total_products": total_products,
        "covered_real": covered_real,
        "rows": [
            {
                "product_id": r["product_id"],
                "sku": r["sku"],
                "name": r["name"],
                "category": r["category"],
                "offer_id": r["offer_id"],
                "price_brl": float(r["price_brl"]) if r["price_brl"] is not None else None,
                "is_available": bool(r["is_available"]) if r["offer_id"] else False,
                "url": r["url"],
                "merchant_slug": r["merchant_slug"],
                "merchant_name": r["merchant_name"],
            }
            for r in rows
        ],
    }


@router.post("/offers/{offer_id}/toggle")
async def admin_toggle_offer(
    offer_id: int,
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        text("UPDATE offers SET is_available = NOT is_available WHERE id = :oid RETURNING is_available"),
        {"oid": offer_id},
    )
    row = res.first()
    await db.commit()
    if row is None:
        raise HTTPException(status_code=404, detail="offer not found")
    return {"offer_id": offer_id, "is_available": bool(row[0])}


@router.get("/anomalies")
async def admin_anomalies(
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    """Top GPUs by FPS per R$ 1.000 (1080p high, ref CPU) — ready for video hooks."""
    if not await _table_exists(db, "fps_estimates"):
        return []
    rows = (
        await db.execute(
            text(
                "WITH ref_cpu AS (SELECT id FROM products WHERE sku = 'cpu-r7-9800x3d' LIMIT 1), "
                "best_price AS ("
                "  SELECT v.product_id, MIN(o.price_brl) AS price_brl, MIN(m.slug) AS merchant "
                "  FROM offers o JOIN variants v ON v.id = o.variant_id "
                "  JOIN merchants m ON m.id = o.merchant_id "
                "  WHERE o.is_available AND o.price_brl > 0 GROUP BY v.product_id"
                ") "
                "SELECT p.sku, p.name, bp.price_brl, bp.merchant, "
                "ROUND(AVG(f.fps_estimate)::numeric, 1) AS avg_fps "
                "FROM products p "
                "JOIN best_price bp ON bp.product_id = p.id "
                "JOIN fps_estimates f ON f.gpu_id = p.id "
                "JOIN ref_cpu rc ON f.cpu_id = rc.id "
                "WHERE p.category = 'gpu' AND f.resolution = '1080p' AND f.preset = 'high' "
                "GROUP BY p.sku, p.name, bp.price_brl, bp.merchant "
                "ORDER BY (AVG(f.fps_estimate) / bp.price_brl) DESC LIMIT 10"
            )
        )
    ).mappings().all()
    out = []
    for r in rows:
        price = float(r["price_brl"])
        fps = float(r["avg_fps"])
        fps_1k = round((fps / price) * 1000.0, 1) if price > 0 else 0.0
        out.append({
            "sku": r["sku"],
            "name": r["name"],
            "price_brl": price,
            "merchant": r["merchant"],
            "avg_fps": fps,
            "fps_per_1k": fps_1k,
            "briefing": (
                f"Hook (0-3s): {r['name']} entrega {fps:.0f} FPS médios por R$ {price:,.0f} "
                f"({fps_1k} FPS/R$1k) — confira se cabe no seu gabinete em reidofps.com.br/pecas"
            ),
        })
    return out


def _mask_email(email: str) -> str:
    if "@" not in email:
        return "***"
    local, dom = email.split("@", 1)
    return (local[:2] + "***@" + dom) if len(local) > 2 else ("***@" + dom)


@router.get("/alerts")
async def admin_alerts(
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    if not await _table_exists(db, "price_alerts"):
        return []
    rows = (
        await db.execute(
            text(
                "SELECT a.id, a.email, a.product_id, p.name AS product_name, "
                "a.target_price_brl, a.build_query, a.created_at "
                "FROM price_alerts a LEFT JOIN products p ON p.id = a.product_id "
                "WHERE a.is_active ORDER BY a.created_at DESC LIMIT 50"
            )
        )
    ).mappings().all()
    return [
        {
            "id": r["id"],
            "email_masked": _mask_email(r["email"]),
            "product_name": r["product_name"] or r["build_query"] or f"#{r['product_id']}",
            "target_price_brl": float(r["target_price_brl"]) if r["target_price_brl"] else None,
            "created_at": r["created_at"].isoformat() if r["created_at"] else None,
        }
        for r in rows
    ]


@router.post("/test-email")
async def admin_test_email(_: None = Depends(_require_admin)) -> dict:
    key = os.environ.get("BREVO_API_KEY", "").strip()
    to_email = os.environ.get("CONTACT_EMAIL", "").strip()
    if not key or not to_email:
        raise HTTPException(status_code=400, detail="BREVO_API_KEY ou CONTACT_EMAIL não configurados")
    r = httpx.post(
        "https://api.brevo.com/v3/smtp/email",
        headers={"api-key": key, "content-type": "application/json"},
        json={
            "sender": {"name": "Rei do FPS", "email": to_email},
            "to": [{"email": to_email}],
            "subject": "[Rei do FPS] Teste de disparo Brevo pelo /admin",
            "textContent": "Disparo de teste validado com sucesso a partir do painel /admin.",
        },
        timeout=10.0,
    )
    if r.status_code >= 300:
        raise HTTPException(status_code=502, detail=f"Brevo HTTP {r.status_code}")
    return {"ok": True, "to": to_email}


_ENSURE_SOCIAL_SQL = """
CREATE TABLE IF NOT EXISTS social_posts (
    id SERIAL PRIMARY KEY,
    batch_key VARCHAR(64) NOT NULL,
    title VARCHAR(180) NOT NULL,
    platform VARCHAR(32) NOT NULL,
    format VARCHAR(16) NOT NULL DEFAULT '9:16',
    hook_0_3s VARCHAR(280) NOT NULL,
    caption TEXT NOT NULL,
    cta_url VARCHAR(512) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'pending',
    scheduled_at TIMESTAMPTZ NULL,
    published_url VARCHAR(512) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (batch_key, platform)
)
"""

_LOTE_01_SEED = [
    ("L01-01", "Pare de comprar GPU que não cabe no gabinete", "9:16",
     "Essa placa de vídeo de 320mm NÃO fecha a tampa do gabinete.",
     "No Rei do FPS você vê as folgas exatas do gabinete em 3D antes de passar o cartão. Teste grátis em reidofps.com.br/wizard",
     "https://reidofps.com.br/wizard", ["youtube", "tiktok", "facebook"]),
    ("L01-02", "3 fans na frente com vidro fechado = armadilha de calor", "9:16",
     "Três ventoinhas na frente com vidro fechado não salvam sua GPU.",
     "Simule ligando e desligando cada ventoinha no nosso modelo 3D de fluxo de ar em reidofps.com.br/wizard",
     "https://reidofps.com.br/wizard", ["youtube", "tiktok", "facebook"]),
    ("L01-03", "O gargalo invisível em 1080p", "9:16",
     "Colocar placa forte num processador antigo pode empatar em 1080p.",
     "Troque o seu processador na tabela interativa e veja a estimativa real de FPS em reidofps.com.br/pecas",
     "https://reidofps.com.br/pecas", ["youtube", "tiktok", "facebook"]),
    ("L01-04", "Tenho Ryzen 5 5600: qual GPU dá mais ganho real?", "9:16",
     "Se você já tem um Ryzen 5 5600, não precisa trocar o PC inteiro.",
     "Coloque sua GPU atual e veja o ranking de upgrade por ganho real em reidofps.com.br/meu-pc",
     "https://reidofps.com.br/meu-pc", ["youtube", "tiktok", "facebook"]),
    ("L01-05", "Por que nunca mostramos 'FPS exato garantido'", "9:16",
     "Quem promete FPS exato igual pra todo mundo tá chutando número.",
     "Estimativas calibradas por bancada única com banda de confiança. Envie um clipe da sua build em reidofps.com.br/enviar-clipe",
     "https://reidofps.com.br/enviar-clipe", ["youtube", "tiktok", "facebook", "telegram"]),
    ("L01-06", "Duelo técnico: 8GB vs 12GB de VRAM em 2026", "9:16",
     "Placa de 8GB de VRAM ainda aguenta ou já trava em 2026?",
     "Compare GPUs lado a lado jogo por jogo em reidofps.com.br/vs",
     "https://reidofps.com.br/vs", ["youtube", "tiktok", "facebook"]),
]


@router.get("/social")
async def admin_list_social(
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await db.execute(text(_ENSURE_SOCIAL_SQL))
    rows = (
        await db.execute(
            text(
                "SELECT id, batch_key, title, platform, format, hook_0_3s, caption, "
                "cta_url, status, scheduled_at, published_url, created_at "
                "FROM social_posts ORDER BY "
                "CASE status WHEN 'pending' THEN 0 WHEN 'needs_fix' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, "
                "scheduled_at ASC NULLS LAST, id ASC LIMIT 120"
            )
        )
    ).mappings().all()
    return [
        {
            **dict(r),
            "scheduled_at": r["scheduled_at"].isoformat() if r["scheduled_at"] else None,
            "created_at": r["created_at"].isoformat() if r["created_at"] else None,
        }
        for r in rows
    ]


@router.post("/social/seed-lote-01")
async def admin_seed_lote_01(
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await db.execute(text(_ENSURE_SOCIAL_SQL))
    inserted = 0
    for key, title, fmt, hook, caption, cta, platforms in _LOTE_01_SEED:
        for plat in platforms:
            res = await db.execute(
                text(
                    "INSERT INTO social_posts (batch_key, title, platform, format, hook_0_3s, caption, cta_url) "
                    "VALUES (:k, :t, :p, :f, :h, :c, :u) "
                    "ON CONFLICT (batch_key, platform) DO NOTHING"
                ),
                {"k": key, "t": title, "p": plat, "f": fmt, "h": hook, "c": caption, "u": cta},
            )
            inserted += res.rowcount or 0
    await db.commit()
    return {"ok": True, "inserted": inserted}


def _next_window_utc(now: dt.datetime) -> dt.datetime:
    """Next Tue (1), Thu (3), or Sat (5) at 21:00 UTC (18:00 BRT)."""
    for delta in range(1, 8):
        cand = (now + dt.timedelta(days=delta)).replace(hour=21, minute=0, second=0, microsecond=0)
        if cand.weekday() in (1, 3, 5):
            return cand
    return now + dt.timedelta(days=1)


@router.post("/social/{post_id}/{action}")
async def admin_social_action(
    post_id: int,
    action: Literal["approve", "reject", "rework"],
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await db.execute(text(_ENSURE_SOCIAL_SQL))
    if action == "approve":
        sched = _next_window_utc(dt.datetime.now(dt.timezone.utc))
        res = await db.execute(
            text(
                "UPDATE social_posts SET status = 'approved', "
                "scheduled_at = COALESCE(scheduled_at, :sched) WHERE id = :pid"
            ),
            {"sched": sched, "pid": post_id},
        )
    elif action == "rework":
        res = await db.execute(
            text("UPDATE social_posts SET status = 'needs_fix' WHERE id = :pid"),
            {"pid": post_id},
        )
    else:
        res = await db.execute(
            text("UPDATE social_posts SET status = 'rejected' WHERE id = :pid"),
            {"pid": post_id},
        )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="post not found")
    return {"id": post_id, "action": action}


@router.get("/traffic")
async def admin_traffic(_: None = Depends(_require_admin)) -> dict:
    """Return Umami (7d/30d, top pages, top referrers) + GSC daily snapshot.

    Never exposes credentials or secret values. When GSC API credentials are
    absent, returns configured=False with null metrics (never fabricated data).
    """
    import json
    from pathlib import Path

    umami_wid = os.environ.get("UMAMI_WEBSITE_ID", "").strip()
    umami_pw = os.environ.get("UMAMI_DB_PASSWORD", "").strip()
    umami_host = os.environ.get("UMAMI_DB_HOST", "pcb_db").strip()
    umami_port = int(os.environ.get("UMAMI_DB_PORT", "5432"))

    umami: dict = {
        "configured": bool(umami_wid and umami_pw),
        "history_restored": False,
        "period_7d": {"visitors": 0, "visits": 0, "pageviews": 0},
        "period_30d": {"visitors": 0, "visits": 0, "pageviews": 0},
        "top_pages_30d": [],
        "top_referrers_30d": [],
        "error": None,
    }

    if umami["configured"]:
        import asyncpg

        conn = None
        try:
            conn = await asyncpg.connect(
                user="umami",
                password=umami_pw,
                database="umami",
                host=umami_host,
                port=umami_port,
                timeout=5,
            )
            r7 = await conn.fetchrow(
                "SELECT "
                "COUNT(DISTINCT session_id) AS visitors, "
                "COUNT(DISTINCT visit_id) AS visits, "
                "COUNT(*) AS pageviews "
                "FROM website_event "
                "WHERE website_id = $1::uuid AND event_type = 1 "
                "AND created_at >= now() - interval '7 days'",
                umami_wid,
            )
            r30 = await conn.fetchrow(
                "SELECT "
                "COUNT(DISTINCT session_id) AS visitors, "
                "COUNT(DISTINCT visit_id) AS visits, "
                "COUNT(*) AS pageviews "
                "FROM website_event "
                "WHERE website_id = $1::uuid AND event_type = 1 "
                "AND created_at >= now() - interval '30 days'",
                umami_wid,
            )
            pages = await conn.fetch(
                "SELECT url_path AS path, COUNT(*) AS views "
                "FROM website_event "
                "WHERE website_id = $1::uuid AND event_type = 1 "
                "AND created_at >= now() - interval '30 days' "
                "GROUP BY url_path ORDER BY views DESC LIMIT 10",
                umami_wid,
            )
            refs = await conn.fetch(
                "SELECT COALESCE(NULLIF(referrer_domain, ''), 'Direto') AS referrer, COUNT(*) AS views "
                "FROM website_event "
                "WHERE website_id = $1::uuid AND event_type = 1 "
                "AND created_at >= now() - interval '30 days' "
                "GROUP BY referrer ORDER BY views DESC LIMIT 10",
                umami_wid,
            )
            if r7:
                umami["period_7d"] = {
                    "visitors": int(r7["visitors"] or 0),
                    "visits": int(r7["visits"] or 0),
                    "pageviews": int(r7["pageviews"] or 0),
                }
            if r30:
                umami["period_30d"] = {
                    "visitors": int(r30["visitors"] or 0),
                    "visits": int(r30["visits"] or 0),
                    "pageviews": int(r30["pageviews"] or 0),
                }
            umami["top_pages_30d"] = [{"path": r["path"], "views": int(r["views"])} for r in pages]
            umami["top_referrers_30d"] = [{"referrer": r["referrer"], "views": int(r["views"])} for r in refs]
        except Exception as exc:  # noqa: BLE001
            umami["error"] = exc.__class__.__name__
        finally:
            if conn is not None:
                await conn.close()

    gsc_configured = bool(
        os.environ.get("GSC_SERVICE_ACCOUNT_JSON", "").strip()
        or os.environ.get("GSC_CREDENTIALS_FILE", "").strip()
    )
    gsc: dict = {
        "configured": gsc_configured,
        "clicks_7d": None,
        "impressions_7d": None,
        "clicks_28d": None,
        "impressions_28d": None,
        "indexed_pages": None,
        "discovered_pages": None,
        "updated_at": None,
    }
    snap_path = Path(os.environ.get("GSC_SNAPSHOT_PATH", "/app/data/gsc_summary.json"))
    if snap_path.is_file():
        try:
            snap = json.loads(snap_path.read_text(encoding="utf-8"))
            for k in (
                "clicks_7d",
                "impressions_7d",
                "clicks_28d",
                "impressions_28d",
                "indexed_pages",
                "discovered_pages",
                "updated_at",
            ):
                if k in snap:
                    gsc[k] = snap[k]
        except Exception:  # noqa: BLE001
            pass

    return {"umami": umami, "gsc": gsc}


@router.get("/community-stats")
async def admin_community_stats(
    _: None = Depends(_require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Strictly aggregate & anonymous counters from saved builds and upgrade plans.

    Never exposes user IDs, emails, or individual builds/plans. Safe no-op when
    Frente 3 tables are not yet migrated.
    """
    builds_count = 0
    plans_active_count = 0
    gpu_distribution: list[dict] = []
    cpu_distribution: list[dict] = []
    top_desired_parts: list[dict] = []

    if await _table_exists(db, "user_builds"):
        builds_count = int(
            (
                await db.execute(
                    text("SELECT COUNT(*) FROM user_builds WHERE is_primary = true")
                )
            ).scalar()
            or 0
        )

        async def _dist(slot_key: str) -> list[dict]:
            rows = (
                await db.execute(
                    text(
                        "SELECT p.sku, p.name, COUNT(*) AS cnt "
                        "FROM user_builds b "
                        "JOIN products p ON p.id = (b.components ->> :slot)::int "
                        "WHERE b.is_primary = true "
                        "  AND (b.components ->> :slot) ~ '^[0-9]+$' "
                        "GROUP BY p.sku, p.name "
                        "ORDER BY cnt DESC, p.name ASC "
                        "LIMIT 20"
                    ),
                    {"slot": slot_key},
                )
            ).mappings().all()
            denom = builds_count if builds_count > 0 else 1
            return [
                {
                    "sku": r["sku"],
                    "name": r["name"],
                    "count": int(r["cnt"]),
                    "pct": round((int(r["cnt"]) / denom) * 100.0, 1),
                }
                for r in rows
            ]

        gpu_distribution = await _dist("gpu_id")
        cpu_distribution = await _dist("cpu_id")

    if await _table_exists(db, "upgrade_plans"):
        plans_active_count = int(
            (
                await db.execute(
                    text("SELECT COUNT(*) FROM upgrade_plans WHERE is_active = true")
                )
            ).scalar()
            or 0
        )
        prows = (
            await db.execute(
                text(
                    "SELECT p.sku, p.name, p.category, "
                    "COUNT(*) AS plan_count, "
                    "ROUND(AVG(pl.target_price_brl)::numeric, 2) AS avg_target, "
                    "MIN(pl.target_price_brl) AS min_target "
                    "FROM upgrade_plans pl "
                    "JOIN products p ON p.id = pl.product_id "
                    "WHERE pl.is_active = true "
                    "GROUP BY p.sku, p.name, p.category "
                    "ORDER BY plan_count DESC, p.name ASC "
                    "LIMIT 20"
                )
            )
        ).mappings().all()
        top_desired_parts = [
            {
                "sku": r["sku"],
                "name": r["name"],
                "category": r["category"],
                "plan_count": int(r["plan_count"]),
                "avg_target_price_brl": (
                    float(r["avg_target"]) if r["avg_target"] is not None else None
                ),
                "min_target_price_brl": (
                    float(r["min_target"]) if r["min_target"] is not None else None
                ),
            }
            for r in prows
        ]

    return {
        "anonymous": True,
        "builds_count": builds_count,
        "plans_active_count": plans_active_count,
        "gpu_distribution": gpu_distribution,
        "cpu_distribution": cpu_distribution,
        "top_desired_parts": top_desired_parts,
    }
