"""Games Catalog API router (Frente 1/2 — reads live Steam BR data from PostgreSQL).

Serves ``GET /games/`` and ``GET /games/{slug}`` in the exact ``GameRecord``
contract consumed by ``apps/web/src/lib/games/api.ts``.
Zero invented fields: missing benchmarks, awards, or editorial overrides stay
empty/null so the frontend renders truthfully.
"""
from __future__ import annotations

import statistics
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_session
from games_models import (
    Game,
    GameDlc,
    GameEdition,
    GamePriceDaily,
    GamePriceHistoryLow,
    GamePriceSnapshot,
    GameRequirement,
    GameReview,
)

router = APIRouter()

_STEAM_HEADER = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/header.jpg"
_STEAM_STORE = "https://store.steampowered.com/app/{appid}/?cc=br&l=brazilian"


def _to_float(val: Any, default: float = 0.0) -> float:
    if val is None:
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def _build_game_record(
    game: Game,
    snap: Optional[GamePriceSnapshot],
    low: Optional[GamePriceHistoryLow],
    daily_rows: list[GamePriceDaily],
    editions: list[GameEdition],
    dlcs: list[GameDlc],
    reqs: list[GameRequirement],
    review: Optional[GameReview],
) -> dict[str, Any]:
    current_price = _to_float(snap.price_final_brl, 0.0) if snap else 0.0
    regular_price = _to_float(snap.price_initial_brl, current_price) if snap else current_price
    discount_pct = int(snap.discount_pct) if snap else 0

    low_price = _to_float(low.lowest_price_brl, current_price) if low else current_price
    low_date = (
        low.recorded_at.date().isoformat()
        if low and low.recorded_at
        else (snap.fetched_at.date().isoformat() if snap and snap.fetched_at else game.updated_at.date().isoformat())
    )

    daily_sorted = sorted(daily_rows, key=lambda r: r.price_date)
    daily_history = [
        {
            "date": r.price_date.isoformat(),
            "price_brl": _to_float(r.close_price_brl),
            "source": "steam_br",
        }
        for r in daily_sorted
    ]

    historical_ref: Optional[float] = None
    if daily_sorted:
        prices = [_to_float(r.median_price_brl) for r in daily_sorted if _to_float(r.median_price_brl) > 0]
        if prices:
            historical_ref = round(statistics.median(prices), 2)
    elif regular_price > 0:
        historical_ref = round(regular_price, 2)

    req_by_tier: dict[str, Optional[dict[str, Any]]] = {"minimum": None, "recommended": None}
    for req in reqs:
        if req.tier in req_by_tier:
            req_by_tier[req.tier] = {
                "ram_gb": _to_float(req.ram_gb) if req.ram_gb is not None else None,
                "vram_gb": None,
                "storage_gb": _to_float(req.storage_gb) if req.storage_gb is not None else None,
                "cpu_tier_score": None,
                "gpu_tier_score": None,
                "raw_cpu": req.cpu_text,
                "raw_gpu": req.gpu_text,
                "raw_os": req.os_text,
            }

    genres = [str(g) for g in (game.genres or []) if g]
    devs = [str(d) for d in (game.developers or []) if d]
    short_desc = (
        f"{', '.join(genres[:3])} · {', '.join(devs[:2])}".strip(" ·")
        if (genres or devs)
        else f"{game.name} na Steam BR."
    )

    updated_dt = game.last_priced_at or game.updated_at

    return {
        "slug": game.slug,
        "steam_app_id": game.appid,
        "title": game.name,
        "short_description": short_desc,
        "cover_image_url": _STEAM_HEADER.format(appid=game.appid),
        "genres": genres,
        "release_date": game.release_date.isoformat() if game.release_date else game.release_date_text,
        "steam_store_url": _STEAM_STORE.format(appid=game.appid),
        "is_steam_affiliate": False,
        "current_price_brl": round(current_price, 2),
        "regular_price_brl": round(regular_price, 2),
        "discount_pct": discount_pct,
        "all_time_low_brl": round(low_price, 2),
        "all_time_low_date": low_date,
        "historical_ref_price_brl": historical_ref,
        "promo_ends_at": None,
        "daily_history": daily_history,
        "reviews": {
            "steam_positive_pct": round(_to_float(review.steam_positive_pct), 1)
            if review and review.steam_positive_pct is not None
            else None,
            "steam_review_count": int(review.steam_total)
            if review and review.steam_total is not None
            else None,
            "steam_summary_label": review.steam_review_desc if review else None,
            "metacritic_score": int(review.metacritic_score)
            if review and review.metacritic_score is not None
            else None,
            "metacritic_url": review.metacritic_url if review else None,
            "collected_at": review.collected_at.isoformat() if review and review.collected_at else None,
        },
        "editions": [
            {
                "id": str(ed.package_id or ed.bundle_id or ed.id),
                "name": ed.name,
                "price_brl": round(_to_float(ed.price_brl, current_price), 2),
                "regular_price_brl": None,
                "includes": [ed.edition_type],
                "is_recommended": ed.edition_type == "standard",
                "recommendation_note": None,
            }
            for ed in editions
        ],
        "dlcs": [
            {
                "id": str(d.dlc_appid),
                "name": d.name or f"DLC #{d.dlc_appid}",
                "price_brl": round(_to_float(d.price_brl, 0.0), 2),
                "regular_price_brl": None,
                "classification": d.dlc_class if d.dlc_class in ("essencial", "cosmetico") else "outro",
                "summary": d.dlc_class_rule,
            }
            for d in dlcs
        ],
        "awards": [],
        "requirements": req_by_tier,
        "benchmarks": [],
        "store_offers": [],
        "editorial": {
            "angle": None,
            "verdict": None,
            "updated_by": None,
            "updated_at": None,
        },
        "is_relevant": bool(getattr(game, "is_relevant", False)),
        "relevance_reasons": list(getattr(game, "relevance_reasons", None) or []),
        "is_br_studio": bool(getattr(game, "is_br_studio", False)),
        "br_studio_match_source": getattr(game, "br_studio_match_source", None),
        "updated_at": updated_dt.isoformat() if updated_dt else "",
    }


async def _hydrate_games(session: AsyncSession, games: list[Game]) -> list[dict[str, Any]]:
    if not games:
        return []
    appids = [g.appid for g in games]

    # Latest snapshot per appid (PostgreSQL DISTINCT ON)
    snap_stmt = (
        select(GamePriceSnapshot)
        .where(GamePriceSnapshot.appid.in_(appids), GamePriceSnapshot.store_slug == "steam")
        .order_by(GamePriceSnapshot.appid, desc(GamePriceSnapshot.fetched_at))
        .distinct(GamePriceSnapshot.appid)
    )
    snaps = {r.appid: r for r in (await session.execute(snap_stmt)).scalars().all()}

    low_stmt = select(GamePriceHistoryLow).where(
        GamePriceHistoryLow.appid.in_(appids), GamePriceHistoryLow.store_slug == "steam"
    )
    lows = {r.appid: r for r in (await session.execute(low_stmt)).scalars().all()}

    daily_by_app: dict[int, list[GamePriceDaily]] = {a: [] for a in appids}
    daily_stmt = select(GamePriceDaily).where(
        GamePriceDaily.appid.in_(appids), GamePriceDaily.store_slug == "steam"
    )
    for row in (await session.execute(daily_stmt)).scalars().all():
        daily_by_app[row.appid].append(row)

    ed_by_app: dict[int, list[GameEdition]] = {a: [] for a in appids}
    ed_stmt = select(GameEdition).where(GameEdition.appid.in_(appids))
    for row in (await session.execute(ed_stmt)).scalars().all():
        ed_by_app[row.appid].append(row)

    dlc_by_app: dict[int, list[GameDlc]] = {a: [] for a in appids}
    dlc_stmt = select(GameDlc).where(GameDlc.parent_appid.in_(appids))
    for row in (await session.execute(dlc_stmt)).scalars().all():
        dlc_by_app[row.parent_appid].append(row)

    req_by_app: dict[int, list[GameRequirement]] = {a: [] for a in appids}
    req_stmt = select(GameRequirement).where(GameRequirement.appid.in_(appids))
    for row in (await session.execute(req_stmt)).scalars().all():
        req_by_app[row.appid].append(row)

    rev_stmt = select(GameReview).where(GameReview.appid.in_(appids))
    revs = {r.appid: r for r in (await session.execute(rev_stmt)).scalars().all()}

    records = [
        _build_game_record(
            g,
            snaps.get(g.appid),
            lows.get(g.appid),
            daily_by_app[g.appid],
            ed_by_app[g.appid],
            dlc_by_app[g.appid],
            req_by_app[g.appid],
            revs.get(g.appid),
        )
        for g in games
    ]
    records.sort(key=lambda r: (r["discount_pct"], r["reviews"]["steam_review_count"] or 0), reverse=True)
    return records


@router.get("/", response_model=None)
@router.get("", response_model=None)
async def list_games(
    limit: int = Query(default=700, ge=1, le=2000),
    only_relevant: bool = Query(default=True),
    q: Optional[str] = Query(default=None, max_length=120),
    session: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    term = (q or "").strip()
    if term:
        # Nominal search covers the entire collected universe (including non-relevant games)
        pattern = f"%{term}%"
        stmt = (
            select(Game)
            .where(
                Game.is_active.is_(True),
                or_(Game.name.ilike(pattern), Game.slug.ilike(pattern)),
            )
            .order_by(desc(Game.is_relevant), desc(Game.last_priced_at), Game.appid)
            .limit(min(limit, 50))
        )
    else:
        filters = [Game.is_active.is_(True), Game.in_universe_v1.is_(True)]
        if only_relevant:
            filters.append(Game.is_relevant.is_(True))
        stmt = select(Game).where(*filters).order_by(desc(Game.last_priced_at), Game.appid).limit(limit)
    games = list((await session.execute(stmt)).scalars().all())
    return await _hydrate_games(session, games)


@router.get("/{slug}", response_model=None)
async def get_game_by_slug(
    slug: str,
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    stmt = select(Game).where(Game.slug == slug, Game.is_active.is_(True)).limit(1)
    game = (await session.execute(stmt)).scalars().first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    hydrated = await _hydrate_games(session, [game])
    return hydrated[0]
