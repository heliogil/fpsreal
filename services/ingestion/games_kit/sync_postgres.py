"""Idempotent sync from local SQLite (games_kit) to PostgreSQL (pcb_db).

Enforces the Go-Live Sanitization Gate before any row touches PostgreSQL:
- Rejects any URL outside strict ``https://`` (no http://, javascript:, data:, etc.)
- Rejects any title/text containing HTML/script markup (``<...>``, ``javascript:``,
  inline event handlers) — hostile rows are blocked, counted and reported
- Safely truncates text columns to PostgreSQL VARCHAR limits
- Enforces ``region='br'``, ``currency='BRL'``, provenance ``steam_own`` and
  ``awards=[]`` (empty by contract)
- Verifies post-load row counts against sanitized source counts and rolls back
  on any divergence
- Second consecutive run produces 0 net inserts (idempotent upserts)
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sqlite3
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

from .relevance import (
    evaluate_game_relevance,
    load_br_studios_config,
    load_relevance_config,
    summarize_relevance_funnel,
)

# Markup / script detection for hostile payloads (T30 sanitization gate)
_HTML_TAG_RE = re.compile(r"<\s*/?\s*[a-zA-Z][^>]*>")
_DANGEROUS_PATTERN_RE = re.compile(
    r"(?:<\s*script|</\s*script|javascript\s*:|vbscript\s*:|data\s*:\s*text/html|on(?:error|load|click|mouseover)\s*=)",
    re.IGNORECASE,
)
_CTRL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SLUG_SAFE_RE = re.compile(r"[^a-z0-9-]+")

VALID_APP_TYPES = frozenset({"game", "dlc", "edition", "bundle", "mod", "demo", "other"})
VALID_EDITION_TYPES = frozenset({"standard", "deluxe", "goty", "ultimate", "bundle", "edition", "other"})
VALID_DLC_CLASSES = frozenset({"essencial", "cosmetico", "indefinido"})
VALID_REQ_TIERS = frozenset({"minimum", "recommended"})


@dataclass
class TableStats:
    source_rows: int = 0
    inserted: int = 0
    updated: int = 0
    skipped: int = 0
    blocked: int = 0
    blocked_reasons: dict[str, int] = field(default_factory=lambda: defaultdict(int))

    def block(self, reason: str) -> None:
        self.blocked += 1
        self.blocked_reasons[reason] += 1

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_rows": self.source_rows,
            "inserted": self.inserted,
            "updated": self.updated,
            "skipped": self.skipped,
            "blocked": self.blocked,
            "blocked_reasons": dict(self.blocked_reasons),
        }


def sanitize_title(raw: Any, max_len: int = 300) -> tuple[Optional[str], Optional[str]]:
    """Validate and safely truncate a title/name string.

    Returns ``(clean_value, None)`` when safe, or ``(None, reason)`` when hostile/empty.
    """
    if raw is None:
        return None, "empty_title"
    text = _CTRL_CHARS_RE.sub("", str(raw)).strip()
    if not text:
        return None, "empty_title"
    if _DANGEROUS_PATTERN_RE.search(text) or _HTML_TAG_RE.search(text):
        return None, "title_markup_or_script"
    if len(text) > max_len:
        text = text[: max_len - 1].rstrip() + "…"
    return text, None


def sanitize_optional_text(raw: Any, max_len: int = 300, allow_html: bool = False) -> tuple[Optional[str], Optional[str]]:
    """Sanitize optional text field. Rejects script/markup unless ``allow_html=True``."""
    if raw is None:
        return None, None
    text = _CTRL_CHARS_RE.sub("", str(raw)).strip()
    if not text:
        return None, None
    if _DANGEROUS_PATTERN_RE.search(text):
        return None, "text_script_payload"
    if not allow_html and _HTML_TAG_RE.search(text):
        return None, "text_html_markup"
    if len(text) > max_len:
        text = text[:max_len]
    return text, None


def sanitize_https_url(raw: Any, max_len: int = 500) -> tuple[Optional[str], Optional[str]]:
    """Allow only strict ``https://`` URLs with valid host and no whitespace/scripts."""
    if raw is None:
        return None, None
    text = _CTRL_CHARS_RE.sub("", str(raw)).strip()
    if not text:
        return None, None
    if any(ch.isspace() for ch in text) or _DANGEROUS_PATTERN_RE.search(text):
        return None, "url_not_https"
    parsed = urlparse(text)
    if parsed.scheme.lower() != "https" or not parsed.netloc or "." not in parsed.netloc:
        return None, "url_not_https"
    if len(text) > max_len:
        return None, "url_too_long"
    return text, None


def sanitize_slug(raw: Any, appid: int, max_len: int = 200) -> str:
    text = str(raw or "").strip().lower()
    cleaned = _SLUG_SAFE_RE.sub("-", text).strip("-")
    if not cleaned:
        cleaned = f"app-{appid}"
    return cleaned[:max_len].strip("-") or f"app-{appid}"


def _parse_json_list(raw: Any) -> list[Any]:
    if raw is None:
        return []
    items: Any = raw
    if isinstance(raw, str):
        try:
            items = json.loads(raw)
        except json.JSONDecodeError:
            return []
    return items if isinstance(items, list) else []


def sanitize_json_str_list(raw: Any, max_item_len: int = 120) -> list[str]:
    out: list[str] = []
    for item in _parse_json_list(raw):
        clean, err = sanitize_title(item, max_len=max_item_len)
        if err is None and clean:
            out.append(clean)
    return out


def sanitize_json_int_list(raw: Any) -> list[int]:
    out: list[int] = []
    for item in _parse_json_list(raw):
        try:
            out.append(int(item))
        except (TypeError, ValueError):
            continue
    return out


def _parse_iso_dt(raw: Any) -> Optional[dt.datetime]:
    if raw is None or raw == "":
        return None
    if isinstance(raw, dt.datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=dt.timezone.utc)
    try:
        parsed = dt.datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None


def _parse_iso_date(raw: Any) -> Optional[dt.date]:
    if raw is None or raw == "":
        return None
    if isinstance(raw, dt.date) and not isinstance(raw, dt.datetime):
        return raw
    try:
        return dt.date.fromisoformat(str(raw)[:10])
    except ValueError:
        return None


def _normalize_dsn(dsn: str) -> str:
    if dsn.startswith("postgresql+asyncpg://"):
        return dsn.replace("postgresql+asyncpg://", "postgresql://", 1)
    if dsn.startswith("postgresql+psycopg2://"):
        return dsn.replace("postgresql+psycopg2://", "postgresql://", 1)
    return dsn


def _record_upsert_result(stats: TableStats, inserted_flag: bool) -> None:
    if inserted_flag:
        stats.inserted += 1
    else:
        stats.updated += 1


def sync_sqlite_to_postgres(
    sqlite_path: str | Path,
    pg_dsn: str,
    *,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Run idempotent sanitized sync from SQLite catalog to PostgreSQL."""
    src_path = Path(sqlite_path)
    if not src_path.exists():
        raise FileNotFoundError(f"SQLite source not found: {src_path}")

    sq = sqlite3.connect(f"file:{src_path}?mode=ro", uri=True)
    sq.row_factory = sqlite3.Row

    stats: dict[str, TableStats] = {
        name: TableStats()
        for name in (
            "game_stores",
            "games",
            "game_editions",
            "game_dlcs",
            "game_price_snapshots",
            "game_price_daily",
            "game_price_history_lows",
            "game_requirements",
            "game_reviews",
        )
    }
    blocked_samples: list[dict[str, Any]] = []

    def _note_block(table: str, reason: str, key: Any) -> None:
        stats[table].block(reason)
        if len(blocked_samples) < 25:
            blocked_samples.append({"table": table, "reason": reason, "key": str(key)})

    import psycopg2

    pg = psycopg2.connect(_normalize_dsn(pg_dsn))
    pg.autocommit = False

    try:
        cur = pg.cursor()
        now_utc = dt.datetime.now(dt.timezone.utc)

        # 1. game_stores
        store_rows = sq.execute("SELECT * FROM game_stores").fetchall()
        stats["game_stores"].source_rows = len(store_rows)
        valid_stores: set[str] = set()
        for row in store_rows:
            slug = str(row["store_slug"] or "").strip().lower()[:40]
            name, err = sanitize_title(row["name"], max_len=100)
            if not slug or err or not name:
                _note_block("game_stores", err or "empty_slug", row["store_slug"])
                continue
            valid_stores.add(slug)
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO game_stores (store_slug, name, is_active, affiliate_active, region_default, currency_default, created_at)
                    VALUES (%s, %s, %s, %s, 'br', 'BRL', %s)
                    ON CONFLICT (store_slug) DO UPDATE SET
                        name = EXCLUDED.name,
                        is_active = EXCLUDED.is_active,
                        affiliate_active = EXCLUDED.affiliate_active
                    RETURNING (xmax = 0)
                    """,
                    (
                        slug,
                        name,
                        bool(row["is_active"]),
                        bool(row["affiliate_active"]),
                        _parse_iso_dt(row["created_at"]) or now_utc,
                    ),
                )
                _record_upsert_result(stats["game_stores"], bool(cur.fetchone()[0]))

        # 2. games (awards always empty []; relevance & BR studio evaluated per cycle)
        rel_config = load_relevance_config()
        curated_br = load_br_studios_config()
        reviews_by_appid: dict[int, tuple[Optional[int], Optional[int]]] = {}
        for rrow in sq.execute("SELECT appid, steam_total, metacritic_score FROM game_reviews").fetchall():
            reviews_by_appid[int(rrow["appid"])] = (
                int(rrow["steam_total"]) if rrow["steam_total"] is not None else None,
                int(rrow["metacritic_score"]) if rrow["metacritic_score"] is not None else None,
            )

        game_rows = sq.execute("SELECT * FROM games").fetchall()
        stats["games"].source_rows = len(game_rows)
        valid_appids: set[int] = set()
        expected_active_v1 = 0
        evaluated_relevance: list[dict[str, Any]] = []
        for row in game_rows:
            appid = int(row["appid"])
            title, err = sanitize_title(row["name"], max_len=300)
            if err or not title:
                _note_block("games", err or "empty_title", appid)
                continue
            rel_text, rel_err = sanitize_optional_text(row["release_date_text"], max_len=80)
            if rel_err:
                _note_block("games", rel_err, appid)
                continue
            slug = sanitize_slug(row["slug"], appid, max_len=200)
            app_type = str(row["app_type"] or "game").lower()
            if app_type not in VALID_APP_TYPES:
                app_type = "other"
            is_active = bool(row["is_active"])
            in_v1 = bool(row["in_universe_v1"])
            devs = sanitize_json_str_list(row["developers"])
            pubs = sanitize_json_str_list(row["publishers"])
            u_sources = sanitize_json_str_list(row["universe_sources"])
            rev_total, mc_score = reviews_by_appid.get(appid, (None, None))
            rel = evaluate_game_relevance(
                appid=appid,
                reviews_total=rev_total,
                metacritic_score=mc_score,
                universe_sources=u_sources,
                developers=devs,
                publishers=pubs,
                config=rel_config,
                curated_br_studios=curated_br,
            )
            evaluated_relevance.append(
                {
                    "appid": appid,
                    "slug": slug,
                    "title": title,
                    "reviews_total": int(rev_total or 0),
                    "metacritic_score": mc_score,
                    "is_relevant": rel.is_relevant,
                    "relevance_reasons": rel.relevance_reasons,
                    "is_br_studio": rel.is_br_studio,
                    "br_studio_match_source": rel.br_studio_match_source,
                    "passes_standard_filter": rel.passes_standard_filter,
                }
            )
            valid_appids.add(appid)
            if is_active and in_v1:
                expected_active_v1 += 1
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO games (
                        appid, slug, name, developers, publishers, release_date_text, release_date,
                        genres, app_type, is_free, is_active, in_universe_v1, universe_sources,
                        awards, is_relevant, relevance_reasons, is_br_studio, br_studio_match_source,
                        last_priced_at, last_enriched_at, created_at, updated_at
                    )
                    VALUES (
                        %s, %s, %s, %s::jsonb, %s::jsonb, %s, %s,
                        %s::jsonb, %s, %s, %s, %s, %s::jsonb,
                        '[]'::jsonb, %s, %s::jsonb, %s, %s,
                        %s, %s, %s, %s
                    )
                    ON CONFLICT (appid) DO UPDATE SET
                        slug = EXCLUDED.slug,
                        name = EXCLUDED.name,
                        developers = EXCLUDED.developers,
                        publishers = EXCLUDED.publishers,
                        release_date_text = EXCLUDED.release_date_text,
                        release_date = EXCLUDED.release_date,
                        genres = EXCLUDED.genres,
                        app_type = EXCLUDED.app_type,
                        is_free = EXCLUDED.is_free,
                        is_active = EXCLUDED.is_active,
                        in_universe_v1 = EXCLUDED.in_universe_v1,
                        universe_sources = EXCLUDED.universe_sources,
                        awards = '[]'::jsonb,
                        is_relevant = EXCLUDED.is_relevant,
                        relevance_reasons = EXCLUDED.relevance_reasons,
                        is_br_studio = EXCLUDED.is_br_studio,
                        br_studio_match_source = EXCLUDED.br_studio_match_source,
                        last_priced_at = EXCLUDED.last_priced_at,
                        last_enriched_at = EXCLUDED.last_enriched_at,
                        updated_at = EXCLUDED.updated_at
                    RETURNING (xmax = 0)
                    """,
                    (
                        appid,
                        slug,
                        title,
                        json.dumps(devs, ensure_ascii=False),
                        json.dumps(pubs, ensure_ascii=False),
                        rel_text,
                        _parse_iso_date(row["release_date"]),
                        json.dumps(sanitize_json_str_list(row["genres"]), ensure_ascii=False),
                        app_type,
                        bool(row["is_free"]),
                        is_active,
                        in_v1,
                        json.dumps(u_sources, ensure_ascii=False),
                        rel.is_relevant,
                        json.dumps(rel.relevance_reasons, ensure_ascii=False),
                        rel.is_br_studio,
                        rel.br_studio_match_source,
                        _parse_iso_dt(row["last_priced_at"]),
                        _parse_iso_dt(row["last_enriched_at"]),
                        _parse_iso_dt(row["created_at"]) or now_utc,
                        _parse_iso_dt(row["updated_at"]) or now_utc,
                    ),
                )
                _record_upsert_result(stats["games"], bool(cur.fetchone()[0]))

        # 3. game_editions (deduplicated idempotently by natural key)
        ed_rows = sq.execute("SELECT * FROM game_editions").fetchall()
        stats["game_editions"].source_rows = len(ed_rows)
        existing_editions: dict[tuple[int, str, Optional[int], Optional[int], str], int] = {}
        if not dry_run:
            cur.execute("SELECT id, appid, store_slug, package_id, bundle_id, name FROM game_editions")
            for eid, eapp, estore, epkg, ebun, ename in cur.fetchall():
                existing_editions[(eapp, estore, epkg, ebun, ename)] = eid
        for row in ed_rows:
            appid = int(row["appid"])
            store_slug = str(row["store_slug"] or "steam").lower()
            if appid not in valid_appids or store_slug not in valid_stores:
                _note_block("game_editions", "missing_parent_fk", appid)
                continue
            name, err = sanitize_title(row["name"], max_len=300)
            if err or not name:
                _note_block("game_editions", err or "empty_title", f"{appid}:edition")
                continue
            ed_type = str(row["edition_type"] or "standard").lower()
            if ed_type not in VALID_EDITION_TYPES:
                ed_type = "other"
            pkg_id = int(row["package_id"]) if row["package_id"] is not None else None
            bun_id = int(row["bundle_id"]) if row["bundle_id"] is not None else None
            price = float(row["price_brl"]) if row["price_brl"] is not None else None
            if price is not None and price < 0:
                _note_block("game_editions", "negative_price", appid)
                continue
            disc = int(row["discount_pct"]) if row["discount_pct"] is not None else None
            if disc is not None and not (0 <= disc <= 100):
                _note_block("game_editions", "invalid_discount", appid)
                continue
            key = (appid, store_slug, pkg_id, bun_id, name)
            if not dry_run:
                if key in existing_editions:
                    cur.execute(
                        """
                        UPDATE game_editions SET
                            edition_type = %s,
                            included_appids = %s::jsonb,
                            included_packageids = %s::jsonb,
                            price_brl = %s,
                            discount_pct = %s,
                            updated_at = %s
                        WHERE id = %s
                        """,
                        (
                            ed_type,
                            json.dumps(sanitize_json_int_list(row["included_appids"])),
                            json.dumps(sanitize_json_int_list(row["included_packageids"])),
                            price,
                            disc,
                            _parse_iso_dt(row["updated_at"]) or now_utc,
                            existing_editions[key],
                        ),
                    )
                    stats["game_editions"].updated += 1
                else:
                    cur.execute(
                        """
                        INSERT INTO game_editions (
                            appid, store_slug, package_id, bundle_id, edition_type, name,
                            included_appids, included_packageids, price_brl, discount_pct, updated_at
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s, %s, %s)
                        RETURNING id
                        """,
                        (
                            appid,
                            store_slug,
                            pkg_id,
                            bun_id,
                            ed_type,
                            name,
                            json.dumps(sanitize_json_int_list(row["included_appids"])),
                            json.dumps(sanitize_json_int_list(row["included_packageids"])),
                            price,
                            disc,
                            _parse_iso_dt(row["updated_at"]) or now_utc,
                        ),
                    )
                    existing_editions[key] = cur.fetchone()[0]
                    stats["game_editions"].inserted += 1

        # 4. game_dlcs
        dlc_rows = sq.execute("SELECT * FROM game_dlcs").fetchall()
        stats["game_dlcs"].source_rows = len(dlc_rows)
        valid_dlcs_count = 0
        for row in dlc_rows:
            parent_appid = int(row["parent_appid"])
            dlc_appid = int(row["dlc_appid"])
            if parent_appid not in valid_appids:
                _note_block("game_dlcs", "missing_parent_fk", parent_appid)
                continue
            name, err = sanitize_optional_text(row["name"], max_len=300)
            if err:
                _note_block("game_dlcs", err, f"{parent_appid}:{dlc_appid}")
                continue
            rule, rule_err = sanitize_optional_text(row["dlc_class_rule"], max_len=120)
            if rule_err:
                _note_block("game_dlcs", rule_err, f"{parent_appid}:{dlc_appid}")
                continue
            dlc_class = str(row["dlc_class"] or "indefinido").lower()
            if dlc_class not in VALID_DLC_CLASSES:
                dlc_class = "indefinido"
            price = float(row["price_brl"]) if row["price_brl"] is not None else None
            if price is not None and price < 0:
                _note_block("game_dlcs", "negative_price", f"{parent_appid}:{dlc_appid}")
                continue
            valid_dlcs_count += 1
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO game_dlcs (
                        parent_appid, dlc_appid, name, dlc_class, dlc_class_rule,
                        dlc_class_is_hypothesis, price_brl, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (parent_appid, dlc_appid) DO UPDATE SET
                        name = EXCLUDED.name,
                        dlc_class = EXCLUDED.dlc_class,
                        dlc_class_rule = EXCLUDED.dlc_class_rule,
                        dlc_class_is_hypothesis = EXCLUDED.dlc_class_is_hypothesis,
                        price_brl = EXCLUDED.price_brl,
                        updated_at = EXCLUDED.updated_at
                    RETURNING (xmax = 0)
                    """,
                    (
                        parent_appid,
                        dlc_appid,
                        name,
                        dlc_class,
                        rule,
                        bool(row["dlc_class_is_hypothesis"]),
                        price,
                        _parse_iso_dt(row["updated_at"]) or now_utc,
                    ),
                )
                _record_upsert_result(stats["game_dlcs"], bool(cur.fetchone()[0]))

        # 5. game_price_snapshots (region='br', currency='BRL', deduplicated by appid/store/fetched_at)
        snap_rows = sq.execute("SELECT * FROM game_price_snapshots").fetchall()
        stats["game_price_snapshots"].source_rows = len(snap_rows)
        existing_snaps: set[tuple[int, str, str]] = set()
        if not dry_run:
            cur.execute("SELECT appid, store_slug, fetched_at FROM game_price_snapshots")
            for sapp, sstore, sfetched in cur.fetchall():
                existing_snaps.add((sapp, sstore, sfetched.astimezone(dt.timezone.utc).isoformat()))
        for row in snap_rows:
            appid = int(row["appid"])
            store_slug = str(row["store_slug"] or "steam").lower()
            region = str(row["region"] or "").lower()
            currency = str(row["currency"] or "").upper()
            if appid not in valid_appids or store_slug not in valid_stores:
                _note_block("game_price_snapshots", "missing_parent_fk", appid)
                continue
            if region != "br" or currency != "BRL":
                _note_block("game_price_snapshots", "invalid_region_or_currency", appid)
                continue
            p_init = float(row["price_initial_brl"])
            p_final = float(row["price_final_brl"])
            disc = int(row["discount_pct"])
            if p_init < 0 or p_final < 0 or not (0 <= disc <= 100):
                _note_block("game_price_snapshots", "invalid_price_or_discount", appid)
                continue
            fetched_at = _parse_iso_dt(row["fetched_at"])
            if not fetched_at:
                _note_block("game_price_snapshots", "invalid_timestamp", appid)
                continue
            snap_key = (appid, store_slug, fetched_at.astimezone(dt.timezone.utc).isoformat())
            if snap_key in existing_snaps:
                stats["game_price_snapshots"].skipped += 1
                continue
            method, m_err = sanitize_optional_text(row["source_method"], max_len=50)
            if m_err:
                _note_block("game_price_snapshots", m_err, appid)
                continue
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO game_price_snapshots (
                        appid, store_slug, region, currency, price_initial_brl, price_final_brl,
                        discount_pct, is_free, is_on_sale, source_method, fetched_at
                    )
                    VALUES (%s, %s, 'br', 'BRL', %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        appid,
                        store_slug,
                        p_init,
                        p_final,
                        disc,
                        bool(row["is_free"]),
                        bool(row["is_on_sale"]),
                        method or "api_feed",
                        fetched_at,
                    ),
                )
                existing_snaps.add(snap_key)
                stats["game_price_snapshots"].inserted += 1

        # 6. game_price_daily
        daily_rows = sq.execute("SELECT * FROM game_price_daily").fetchall()
        stats["game_price_daily"].source_rows = len(daily_rows)
        valid_daily_count = 0
        for row in daily_rows:
            appid = int(row["appid"])
            store_slug = str(row["store_slug"] or "steam").lower()
            pdate = _parse_iso_date(row["price_date"])
            if appid not in valid_appids or store_slug not in valid_stores or not pdate:
                _note_block("game_price_daily", "missing_parent_or_date", appid)
                continue
            min_p = float(row["min_price_brl"])
            med_p = float(row["median_price_brl"])
            cls_p = float(row["close_price_brl"])
            if min_p < 0 or med_p < 0 or cls_p < 0:
                _note_block("game_price_daily", "negative_price", appid)
                continue
            valid_daily_count += 1
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO game_price_daily (
                        appid, store_slug, price_date, min_price_brl, median_price_brl,
                        close_price_brl, max_discount_pct, samples_count, created_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (appid, store_slug, price_date) DO UPDATE SET
                        min_price_brl = EXCLUDED.min_price_brl,
                        median_price_brl = EXCLUDED.median_price_brl,
                        close_price_brl = EXCLUDED.close_price_brl,
                        max_discount_pct = EXCLUDED.max_discount_pct,
                        samples_count = EXCLUDED.samples_count
                    RETURNING (xmax = 0)
                    """,
                    (
                        appid,
                        store_slug,
                        pdate,
                        min_p,
                        med_p,
                        cls_p,
                        int(row["max_discount_pct"] or 0),
                        int(row["samples_count"] or 1),
                        _parse_iso_dt(row["created_at"]) or now_utc,
                    ),
                )
                _record_upsert_result(stats["game_price_daily"], bool(cur.fetchone()[0]))

        # 7. game_price_history_lows (strictly steam_own provenance)
        low_rows = sq.execute("SELECT * FROM game_price_history_lows").fetchall()
        stats["game_price_history_lows"].source_rows = len(low_rows)
        valid_lows_count = 0
        for row in low_rows:
            appid = int(row["appid"])
            store_slug = str(row["store_slug"] or "steam").lower()
            source = str(row["source"] or "").lower()
            if appid not in valid_appids or store_slug not in valid_stores:
                _note_block("game_price_history_lows", "missing_parent_fk", appid)
                continue
            if source != "steam_own":
                _note_block("game_price_history_lows", "non_steam_own_provenance", appid)
                continue
            low_p = float(row["lowest_price_brl"])
            low_d = int(row["lowest_discount_pct"] or 0)
            rec_at = _parse_iso_dt(row["recorded_at"])
            if low_p < 0 or not (0 <= low_d <= 100) or not rec_at:
                _note_block("game_price_history_lows", "invalid_low_row", appid)
                continue
            valid_lows_count += 1
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO game_price_history_lows (
                        appid, store_slug, lowest_price_brl, lowest_discount_pct, recorded_at, source
                    )
                    VALUES (%s, %s, %s, %s, %s, 'steam_own')
                    ON CONFLICT (appid, store_slug) DO UPDATE SET
                        lowest_price_brl = EXCLUDED.lowest_price_brl,
                        lowest_discount_pct = EXCLUDED.lowest_discount_pct,
                        recorded_at = EXCLUDED.recorded_at,
                        source = 'steam_own'
                    RETURNING (xmax = 0)
                    """,
                    (appid, store_slug, low_p, low_d, rec_at),
                )
                _record_upsert_result(stats["game_price_history_lows"], bool(cur.fetchone()[0]))

        # 8. game_requirements
        req_rows = sq.execute("SELECT * FROM game_requirements").fetchall()
        stats["game_requirements"].source_rows = len(req_rows)
        valid_reqs_count = 0
        for row in req_rows:
            appid = int(row["appid"])
            tier = str(row["tier"] or "").lower()
            if appid not in valid_appids or tier not in VALID_REQ_TIERS:
                _note_block("game_requirements", "invalid_parent_or_tier", appid)
                continue
            # Never store raw script payloads even in raw_html
            raw_html, html_err = sanitize_optional_text(row["raw_html"], max_len=4000, allow_html=True)
            if html_err:
                _note_block("game_requirements", html_err, f"{appid}:{tier}")
                continue
            raw_text, _ = sanitize_optional_text(row["raw_text"], max_len=4000)
            os_text, _ = sanitize_optional_text(row["os_text"], max_len=400)
            cpu_text, _ = sanitize_optional_text(row["cpu_text"], max_len=400)
            gpu_text, _ = sanitize_optional_text(row["gpu_text"], max_len=400)
            cpu_sku, _ = sanitize_optional_text(row["matched_cpu_sku"], max_len=100)
            gpu_sku, _ = sanitize_optional_text(row["matched_gpu_sku"], max_len=100)
            valid_reqs_count += 1
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO game_requirements (
                        appid, tier, raw_html, raw_text, os_text, cpu_text, gpu_text,
                        ram_gb, storage_gb, matched_cpu_sku, matched_gpu_sku, match_confidence, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (appid, tier) DO UPDATE SET
                        raw_html = EXCLUDED.raw_html,
                        raw_text = EXCLUDED.raw_text,
                        os_text = EXCLUDED.os_text,
                        cpu_text = EXCLUDED.cpu_text,
                        gpu_text = EXCLUDED.gpu_text,
                        ram_gb = EXCLUDED.ram_gb,
                        storage_gb = EXCLUDED.storage_gb,
                        matched_cpu_sku = EXCLUDED.matched_cpu_sku,
                        matched_gpu_sku = EXCLUDED.matched_gpu_sku,
                        match_confidence = EXCLUDED.match_confidence,
                        updated_at = EXCLUDED.updated_at
                    RETURNING (xmax = 0)
                    """,
                    (
                        appid,
                        tier,
                        raw_html,
                        raw_text,
                        os_text,
                        cpu_text,
                        gpu_text,
                        float(row["ram_gb"]) if row["ram_gb"] is not None else None,
                        float(row["storage_gb"]) if row["storage_gb"] is not None else None,
                        cpu_sku,
                        gpu_sku,
                        float(row["match_confidence"]) if row["match_confidence"] is not None else None,
                        _parse_iso_dt(row["updated_at"]) or now_utc,
                    ),
                )
                _record_upsert_result(stats["game_requirements"], bool(cur.fetchone()[0]))

        # 9. game_reviews (strict https:// check on metacritic_url)
        rev_rows = sq.execute("SELECT * FROM game_reviews").fetchall()
        stats["game_reviews"].source_rows = len(rev_rows)
        valid_revs_count = 0
        for row in rev_rows:
            appid = int(row["appid"])
            if appid not in valid_appids:
                _note_block("game_reviews", "missing_parent_fk", appid)
                continue
            mc_url, url_err = sanitize_https_url(row["metacritic_url"], max_len=500)
            if url_err:
                _note_block("game_reviews", url_err, appid)
                continue
            desc, desc_err = sanitize_optional_text(row["steam_review_desc"], max_len=80)
            if desc_err:
                _note_block("game_reviews", desc_err, appid)
                continue
            ep, ep_err = sanitize_optional_text(row["source_endpoint"], max_len=120)
            if ep_err:
                _note_block("game_reviews", ep_err, appid)
                continue
            valid_revs_count += 1
            if not dry_run:
                cur.execute(
                    """
                    INSERT INTO game_reviews (
                        appid, metacritic_score, metacritic_url, steam_positive, steam_negative,
                        steam_total, steam_positive_pct, steam_review_desc, source_endpoint, collected_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (appid) DO UPDATE SET
                        metacritic_score = EXCLUDED.metacritic_score,
                        metacritic_url = EXCLUDED.metacritic_url,
                        steam_positive = EXCLUDED.steam_positive,
                        steam_negative = EXCLUDED.steam_negative,
                        steam_total = EXCLUDED.steam_total,
                        steam_positive_pct = EXCLUDED.steam_positive_pct,
                        steam_review_desc = EXCLUDED.steam_review_desc,
                        source_endpoint = EXCLUDED.source_endpoint,
                        collected_at = EXCLUDED.collected_at
                    RETURNING (xmax = 0)
                    """,
                    (
                        appid,
                        int(row["metacritic_score"]) if row["metacritic_score"] is not None else None,
                        mc_url,
                        int(row["steam_positive"]) if row["steam_positive"] is not None else None,
                        int(row["steam_negative"]) if row["steam_negative"] is not None else None,
                        int(row["steam_total"]) if row["steam_total"] is not None else None,
                        float(row["steam_positive_pct"]) if row["steam_positive_pct"] is not None else None,
                        desc,
                        ep,
                        _parse_iso_dt(row["collected_at"]) or now_utc,
                    ),
                )
                _record_upsert_result(stats["game_reviews"], bool(cur.fetchone()[0]))

        # Post-load count integrity check (abort on divergence)
        pg_counts: dict[str, int] = {}
        if not dry_run:
            expected_map = {
                "games": len(valid_appids),
                "game_dlcs": valid_dlcs_count,
                "game_price_daily": valid_daily_count,
                "game_price_history_lows": valid_lows_count,
                "game_requirements": valid_reqs_count,
                "game_reviews": valid_revs_count,
            }
            divergences: list[str] = []
            for tbl, expected in expected_map.items():
                cur.execute(f"SELECT count(*) FROM {tbl}")
                actual = int(cur.fetchone()[0])
                pg_counts[tbl] = actual
                if actual < expected:
                    divergences.append(f"{tbl}: pg={actual} < expected={expected}")

            cur.execute("SELECT count(*) FROM games WHERE is_active = true AND in_universe_v1 = true")
            pg_counts["games_active_v1"] = int(cur.fetchone()[0])
            if pg_counts["games_active_v1"] < expected_active_v1:
                divergences.append(
                    f"games_active_v1: pg={pg_counts['games_active_v1']} < expected={expected_active_v1}"
                )

            if divergences:
                pg.rollback()
                raise RuntimeError("Count divergence after sync: " + "; ".join(divergences))

            pg.commit()
        else:
            pg.rollback()

        total_inserted = sum(s.inserted for s in stats.values())
        total_updated = sum(s.updated for s in stats.values())
        total_blocked = sum(s.blocked for s in stats.values())

        return {
            "status": "ok",
            "dry_run": dry_run,
            "synced_at": now_utc.isoformat(),
            "source_sqlite": str(src_path),
            "totals": {
                "inserted": total_inserted,
                "updated": total_updated,
                "blocked": total_blocked,
                "valid_games": len(valid_appids),
                "expected_active_v1": expected_active_v1,
            },
            "relevance_funnel": summarize_relevance_funnel(evaluated_relevance),
            "pg_counts": pg_counts,
            "tables": {k: v.to_dict() for k, v in stats.items()},
            "blocked_samples": blocked_samples,
        }
    except Exception:
        pg.rollback()
        raise
    finally:
        sq.close()
        pg.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Sync SQLite games catalog to PostgreSQL")
    parser.add_argument(
        "--db",
        default=os.environ.get("GAMES_KIT_DB", "/var/lib/pcb-games-kit/games_catalog.sqlite3"),
        help="Path to source SQLite catalog",
    )
    parser.add_argument(
        "--dsn",
        default=os.environ.get("DATABASE_URL", ""),
        help="PostgreSQL connection string (defaults to DATABASE_URL)",
    )
    parser.add_argument("--dry-run", action="store_true", default=False)
    args = parser.parse_args(argv)

    if not args.dsn:
        print(json.dumps({"status": "error", "error": "DATABASE_URL / --dsn not set"}))
        return 2

    report = sync_sqlite_to_postgres(args.db, args.dsn, dry_run=args.dry_run)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
