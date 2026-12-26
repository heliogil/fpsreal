"""SQLite-backed local store for the Rei do FPS Games Catalog (Frente 1).

Mirrors the PostgreSQL schema (``e7a1c3f8b902_add_games_catalog.py``) with
strict CHECK constraints (``region='br'``, ``currency='BRL'``), permanent
daily price aggregates, historical low calculation, 30d/90d auto-hygiene purge,
and gate metric computation including 12-month storage projection.
"""
from __future__ import annotations

import datetime as dt
import json
import sqlite3
import statistics
from pathlib import Path
from typing import Any, Optional

from .parsers import classify_dlc, slugify

SEED_STORES = (
    ("steam", "Steam", 1, 0, "br", "BRL"),
    ("nuuvem", "Nuuvem", 0, 0, "br", "BRL"),
    ("fanatical", "Fanatical", 0, 0, "br", "BRL"),
    ("gmg", "Green Man Gaming", 0, 0, "br", "BRL"),
    ("humble", "Humble Store", 0, 0, "br", "BRL"),
)

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS game_stores (
    store_slug TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0,
    affiliate_active INTEGER NOT NULL DEFAULT 0,
    region_default TEXT NOT NULL DEFAULT 'br',
    currency_default TEXT NOT NULL DEFAULT 'BRL',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS games (
    appid INTEGER PRIMARY KEY,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    developers TEXT NOT NULL DEFAULT '[]',
    publishers TEXT NOT NULL DEFAULT '[]',
    release_date_text TEXT,
    release_date TEXT,
    genres TEXT NOT NULL DEFAULT '[]',
    app_type TEXT NOT NULL DEFAULT 'game'
        CHECK (app_type IN ('game','dlc','edition','bundle','mod','demo','other')),
    is_free INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    in_universe_v1 INTEGER NOT NULL DEFAULT 0,
    universe_sources TEXT NOT NULL DEFAULT '[]',
    awards TEXT NOT NULL DEFAULT '[]',
    last_priced_at TEXT,
    last_enriched_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_games_active_universe ON games(is_active, in_universe_v1);

CREATE TABLE IF NOT EXISTS game_editions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
    store_slug TEXT NOT NULL REFERENCES game_stores(store_slug) DEFAULT 'steam',
    package_id INTEGER,
    bundle_id INTEGER,
    edition_type TEXT NOT NULL DEFAULT 'standard'
        CHECK (edition_type IN ('standard','deluxe','goty','ultimate','bundle','edition','other')),
    name TEXT NOT NULL,
    included_appids TEXT NOT NULL DEFAULT '[]',
    included_packageids TEXT NOT NULL DEFAULT '[]',
    price_brl REAL,
    discount_pct INTEGER,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_game_editions_appid_store ON game_editions(appid, store_slug);

CREATE TABLE IF NOT EXISTS game_dlcs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
    dlc_appid INTEGER NOT NULL,
    name TEXT,
    dlc_class TEXT NOT NULL DEFAULT 'indefinido'
        CHECK (dlc_class IN ('essencial','cosmetico','indefinido')),
    dlc_class_rule TEXT,
    dlc_class_is_hypothesis INTEGER NOT NULL DEFAULT 1,
    price_brl REAL,
    updated_at TEXT NOT NULL,
    UNIQUE(parent_appid, dlc_appid)
);

CREATE TABLE IF NOT EXISTS game_price_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
    store_slug TEXT NOT NULL REFERENCES game_stores(store_slug) DEFAULT 'steam',
    region TEXT NOT NULL DEFAULT 'br' CHECK (region = 'br'),
    currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    price_initial_brl REAL NOT NULL CHECK (price_initial_brl >= 0),
    price_final_brl REAL NOT NULL CHECK (price_final_brl >= 0),
    discount_pct INTEGER NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
    is_free INTEGER NOT NULL DEFAULT 0,
    is_on_sale INTEGER NOT NULL DEFAULT 0,
    source_method TEXT NOT NULL DEFAULT 'api_feed',
    fetched_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_game_price_snapshots_appid_store_time
    ON game_price_snapshots(appid, store_slug, fetched_at);
CREATE INDEX IF NOT EXISTS ix_game_price_snapshots_fetched_at
    ON game_price_snapshots(fetched_at);

CREATE TABLE IF NOT EXISTS game_price_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
    store_slug TEXT NOT NULL REFERENCES game_stores(store_slug) DEFAULT 'steam',
    price_date TEXT NOT NULL,
    min_price_brl REAL NOT NULL,
    median_price_brl REAL NOT NULL,
    close_price_brl REAL NOT NULL,
    max_discount_pct INTEGER NOT NULL DEFAULT 0,
    samples_count INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE(appid, store_slug, price_date)
);

CREATE TABLE IF NOT EXISTS game_price_history_lows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
    store_slug TEXT NOT NULL REFERENCES game_stores(store_slug) DEFAULT 'steam',
    lowest_price_brl REAL NOT NULL,
    lowest_discount_pct INTEGER NOT NULL DEFAULT 0,
    recorded_at TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'steam_own' CHECK (source IN ('steam_own','itad')),
    UNIQUE(appid, store_slug)
);

CREATE TABLE IF NOT EXISTS game_requirements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
    tier TEXT NOT NULL CHECK (tier IN ('minimum','recommended')),
    raw_html TEXT,
    raw_text TEXT,
    os_text TEXT,
    cpu_text TEXT,
    gpu_text TEXT,
    ram_gb REAL,
    storage_gb REAL,
    matched_cpu_sku TEXT,
    matched_gpu_sku TEXT,
    match_confidence REAL,
    updated_at TEXT NOT NULL,
    UNIQUE(appid, tier)
);

CREATE TABLE IF NOT EXISTS game_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appid INTEGER NOT NULL UNIQUE REFERENCES games(appid) ON DELETE CASCADE,
    metacritic_score INTEGER,
    metacritic_url TEXT,
    steam_positive INTEGER,
    steam_negative INTEGER,
    steam_total INTEGER,
    steam_positive_pct REAL,
    steam_review_desc TEXT,
    source_endpoint TEXT,
    collected_at TEXT NOT NULL
);
"""


def _utc_now(now: Optional[dt.datetime] = None) -> dt.datetime:
    if now is None:
        return dt.datetime.now(dt.timezone.utc)
    if now.tzinfo is None:
        return now.replace(tzinfo=dt.timezone.utc)
    return now.astimezone(dt.timezone.utc)


def _iso(ts: dt.datetime) -> str:
    return _utc_now(ts).isoformat()


def _parse_iso(val: str) -> dt.datetime:
    parsed = dt.datetime.fromisoformat(val)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


class GamesCatalogStore:
    """Thread-safe-enough single-writer SQLite store for games & prices."""

    def __init__(self, db_path: Path | str) -> None:
        self.path = Path(db_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(self.path))
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA_SQL)
        now_s = _iso(_utc_now())
        with self.conn:
            for row in SEED_STORES:
                self.conn.execute(
                    """
                    INSERT INTO game_stores (
                        store_slug, name, is_active, affiliate_active,
                        region_default, currency_default, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(store_slug) DO NOTHING
                    """,
                    (*row, now_s),
                )

    def close(self) -> None:
        self.conn.close()

    def upsert_game(
        self,
        *,
        appid: int,
        name: str,
        slug: Optional[str] = None,
        developers: Optional[list[str]] = None,
        publishers: Optional[list[str]] = None,
        release_date_text: Optional[str] = None,
        release_date: Optional[str] = None,
        genres: Optional[list[str]] = None,
        app_type: str = "game",
        is_free: bool = False,
        in_universe_v1: bool = False,
        universe_source: Optional[str] = None,
        now: Optional[dt.datetime] = None,
        enriched: bool = False,
    ) -> None:
        now_s = _iso(_utc_now(now))
        existing = self.conn.execute(
            "SELECT universe_sources, developers, publishers, genres, release_date_text, release_date, in_universe_v1, awards "
            "FROM games WHERE appid = ?",
            (appid,),
        ).fetchone()

        sources: list[str] = json.loads(existing["universe_sources"]) if existing else []
        if universe_source and universe_source not in sources:
            sources.append(universe_source)

        if existing:
            devs = developers if developers else json.loads(existing["developers"])
            pubs = publishers if publishers else json.loads(existing["publishers"])
            gens = genres if genres else json.loads(existing["genres"])
            rel_txt = release_date_text or existing["release_date_text"]
            rel_dt = release_date or existing["release_date"]
            uni = 1 if (in_universe_v1 or existing["in_universe_v1"]) else 0
            # Never overwrite awards via automated ingestion.
            with self.conn:
                self.conn.execute(
                    """
                    UPDATE games SET
                        slug = ?, name = ?, developers = ?, publishers = ?,
                        release_date_text = ?, release_date = ?, genres = ?,
                        app_type = ?, is_free = ?, is_active = 1,
                        in_universe_v1 = ?, universe_sources = ?,
                        last_enriched_at = COALESCE(?, last_enriched_at),
                        updated_at = ?
                    WHERE appid = ?
                    """,
                    (
                        slug or slugify(name),
                        name,
                        json.dumps(devs, ensure_ascii=False),
                        json.dumps(pubs, ensure_ascii=False),
                        rel_txt,
                        rel_dt,
                        json.dumps(gens, ensure_ascii=False),
                        app_type,
                        1 if is_free else 0,
                        uni,
                        json.dumps(sources, ensure_ascii=False),
                        now_s if enriched else None,
                        now_s,
                        appid,
                    ),
                )
        else:
            with self.conn:
                self.conn.execute(
                    """
                    INSERT INTO games (
                        appid, slug, name, developers, publishers,
                        release_date_text, release_date, genres, app_type,
                        is_free, is_active, in_universe_v1, universe_sources,
                        awards, last_enriched_at, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, '[]', ?, ?, ?)
                    """,
                    (
                        appid,
                        slug or slugify(name),
                        name,
                        json.dumps(developers or [], ensure_ascii=False),
                        json.dumps(publishers or [], ensure_ascii=False),
                        release_date_text,
                        release_date,
                        json.dumps(genres or [], ensure_ascii=False),
                        app_type,
                        1 if is_free else 0,
                        1 if in_universe_v1 else 0,
                        json.dumps(sources, ensure_ascii=False),
                        now_s if enriched else None,
                        now_s,
                        now_s,
                    ),
                )

    def record_price_snapshot(
        self,
        *,
        appid: int,
        store_slug: str = "steam",
        region: str,
        currency: str,
        price_initial_brl: float,
        price_final_brl: float,
        discount_pct: int = 0,
        is_free: bool = False,
        is_on_sale: bool = False,
        source_method: str = "api_feed",
        fetched_at: Optional[dt.datetime] = None,
    ) -> None:
        """Inserts a validated BR/BRL snapshot and updates daily + historical low."""
        if region != "br" or currency.upper() != "BRL":
            raise ValueError(f"Guarda regiao/moeda violada: region={region!r}, currency={currency!r}")

        ts = _utc_now(fetched_at)
        ts_s = _iso(ts)
        price_date = ts.date().isoformat()

        with self.conn:
            self.conn.execute(
                """
                INSERT INTO game_price_snapshots (
                    appid, store_slug, region, currency,
                    price_initial_brl, price_final_brl, discount_pct,
                    is_free, is_on_sale, source_method, fetched_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    appid, store_slug, region, currency.upper(),
                    round(float(price_initial_brl), 2),
                    round(float(price_final_brl), 2),
                    int(discount_pct),
                    1 if is_free else 0,
                    1 if is_on_sale else 0,
                    source_method,
                    ts_s,
                ),
            )
            self.conn.execute(
                "UPDATE games SET last_priced_at = ?, is_active = 1, updated_at = ? WHERE appid = ?",
                (ts_s, ts_s, appid),
            )
        self._refresh_daily_and_low(appid=appid, store_slug=store_slug, price_date=price_date)

    def _refresh_daily_and_low(self, *, appid: int, store_slug: str, price_date: str) -> None:
        rows = self.conn.execute(
            """
            SELECT price_final_brl, discount_pct, fetched_at
            FROM game_price_snapshots
            WHERE appid = ? AND store_slug = ? AND substr(fetched_at, 1, 10) = ?
            ORDER BY fetched_at ASC
            """,
            (appid, store_slug, price_date),
        ).fetchall()
        if not rows:
            return
        prices = [float(r["price_final_brl"]) for r in rows]
        min_p = round(min(prices), 2)
        med_p = round(float(statistics.median(prices)), 2)
        close_p = round(prices[-1], 2)
        max_disc = max(int(r["discount_pct"]) for r in rows)
        now_s = _iso(_utc_now())

        # Pick earliest timestamp of the day's minimum price
        min_row = min(rows, key=lambda r: (float(r["price_final_brl"]), r["fetched_at"]))

        with self.conn:
            self.conn.execute(
                """
                INSERT INTO game_price_daily (
                    appid, store_slug, price_date, min_price_brl,
                    median_price_brl, close_price_brl, max_discount_pct,
                    samples_count, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(appid, store_slug, price_date) DO UPDATE SET
                    min_price_brl = excluded.min_price_brl,
                    median_price_brl = excluded.median_price_brl,
                    close_price_brl = excluded.close_price_brl,
                    max_discount_pct = excluded.max_discount_pct,
                    samples_count = excluded.samples_count
                """,
                (appid, store_slug, price_date, min_p, med_p, close_p, max_disc, len(rows), now_s),
            )

            cur_low = self.conn.execute(
                "SELECT lowest_price_brl FROM game_price_history_lows WHERE appid = ? AND store_slug = ?",
                (appid, store_slug),
            ).fetchone()
            if cur_low is None or min_p < float(cur_low["lowest_price_brl"]):
                self.conn.execute(
                    """
                    INSERT INTO game_price_history_lows (
                        appid, store_slug, lowest_price_brl, lowest_discount_pct,
                        recorded_at, source
                    ) VALUES (?, ?, ?, ?, ?, 'steam_own')
                    ON CONFLICT(appid, store_slug) DO UPDATE SET
                        lowest_price_brl = excluded.lowest_price_brl,
                        lowest_discount_pct = excluded.lowest_discount_pct,
                        recorded_at = excluded.recorded_at,
                        source = 'steam_own'
                    """,
                    (appid, store_slug, min_p, max_disc, min_row["fetched_at"]),
                )

    def replace_editions(self, appid: int, store_slug: str, editions: list[dict[str, Any]], *, now: Optional[dt.datetime] = None) -> None:
        now_s = _iso(_utc_now(now))
        with self.conn:
            self.conn.execute("DELETE FROM game_editions WHERE appid = ? AND store_slug = ?", (appid, store_slug))
            for ed in editions:
                self.conn.execute(
                    """
                    INSERT INTO game_editions (
                        appid, store_slug, package_id, bundle_id, edition_type,
                        name, included_appids, included_packageids,
                        price_brl, discount_pct, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        appid,
                        store_slug,
                        ed.get("package_id"),
                        ed.get("bundle_id"),
                        ed.get("edition_type") or "standard",
                        ed.get("name") or "",
                        json.dumps(ed.get("included_appids") or [], ensure_ascii=False),
                        json.dumps(ed.get("included_packageids") or [], ensure_ascii=False),
                        ed.get("price_brl"),
                        ed.get("discount_pct"),
                        now_s,
                    ),
                )

    def upsert_dlc(
        self,
        *,
        parent_appid: int,
        dlc_appid: int,
        name: Optional[str] = None,
        description: str = "",
        price_brl: Optional[float] = None,
        now: Optional[dt.datetime] = None,
    ) -> None:
        now_s = _iso(_utc_now(now))
        dlc_class, rule, is_hyp = classify_dlc(name or "", description)
        with self.conn:
            self.conn.execute(
                """
                INSERT INTO game_dlcs (
                    parent_appid, dlc_appid, name, dlc_class,
                    dlc_class_rule, dlc_class_is_hypothesis, price_brl, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(parent_appid, dlc_appid) DO UPDATE SET
                    name = COALESCE(excluded.name, game_dlcs.name),
                    dlc_class = excluded.dlc_class,
                    dlc_class_rule = excluded.dlc_class_rule,
                    dlc_class_is_hypothesis = excluded.dlc_class_is_hypothesis,
                    price_brl = COALESCE(excluded.price_brl, game_dlcs.price_brl),
                    updated_at = excluded.updated_at
                """,
                (parent_appid, dlc_appid, name, dlc_class, rule, 1 if is_hyp else 0, price_brl, now_s),
            )

    def upsert_requirement(self, appid: int, tier: str, req: dict[str, Any], *, now: Optional[dt.datetime] = None) -> None:
        now_s = _iso(_utc_now(now))
        with self.conn:
            self.conn.execute(
                """
                INSERT INTO game_requirements (
                    appid, tier, raw_html, raw_text, os_text, cpu_text, gpu_text,
                    ram_gb, storage_gb, matched_cpu_sku, matched_gpu_sku,
                    match_confidence, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(appid, tier) DO UPDATE SET
                    raw_html = excluded.raw_html,
                    raw_text = excluded.raw_text,
                    os_text = excluded.os_text,
                    cpu_text = excluded.cpu_text,
                    gpu_text = excluded.gpu_text,
                    ram_gb = excluded.ram_gb,
                    storage_gb = excluded.storage_gb,
                    matched_cpu_sku = excluded.matched_cpu_sku,
                    matched_gpu_sku = excluded.matched_gpu_sku,
                    match_confidence = excluded.match_confidence,
                    updated_at = excluded.updated_at
                """,
                (
                    appid, tier,
                    req.get("raw_html"), req.get("raw_text"),
                    req.get("os_text"), req.get("cpu_text"), req.get("gpu_text"),
                    req.get("ram_gb"), req.get("storage_gb"),
                    req.get("matched_cpu_sku"), req.get("matched_gpu_sku"),
                    req.get("match_confidence"), now_s,
                ),
            )

    def upsert_review(
        self,
        appid: int,
        *,
        metacritic_score: Optional[int] = None,
        metacritic_url: Optional[str] = None,
        steam_positive: Optional[int] = None,
        steam_negative: Optional[int] = None,
        steam_total: Optional[int] = None,
        steam_positive_pct: Optional[float] = None,
        steam_review_desc: Optional[str] = None,
        source_endpoint: Optional[str] = None,
        collected_at: Optional[dt.datetime] = None,
    ) -> None:
        ts_s = _iso(_utc_now(collected_at))
        with self.conn:
            self.conn.execute(
                """
                INSERT INTO game_reviews (
                    appid, metacritic_score, metacritic_url,
                    steam_positive, steam_negative, steam_total,
                    steam_positive_pct, steam_review_desc, source_endpoint,
                    collected_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(appid) DO UPDATE SET
                    metacritic_score = COALESCE(excluded.metacritic_score, game_reviews.metacritic_score),
                    metacritic_url = COALESCE(excluded.metacritic_url, game_reviews.metacritic_url),
                    steam_positive = COALESCE(excluded.steam_positive, game_reviews.steam_positive),
                    steam_negative = COALESCE(excluded.steam_negative, game_reviews.steam_negative),
                    steam_total = COALESCE(excluded.steam_total, game_reviews.steam_total),
                    steam_positive_pct = COALESCE(excluded.steam_positive_pct, game_reviews.steam_positive_pct),
                    steam_review_desc = COALESCE(excluded.steam_review_desc, game_reviews.steam_review_desc),
                    source_endpoint = COALESCE(excluded.source_endpoint, game_reviews.source_endpoint),
                    collected_at = excluded.collected_at
                """,
                (
                    appid, metacritic_score, metacritic_url,
                    steam_positive, steam_negative, steam_total,
                    steam_positive_pct, steam_review_desc, source_endpoint,
                    ts_s,
                ),
            )

    def purge(
        self,
        *,
        snapshot_ttl_days: int = 30,
        inactive_days: int = 90,
        now: Optional[dt.datetime] = None,
        dry_run: bool = False,
    ) -> dict[str, Any]:
        """Auto-hygiene policy:
        - Raw snapshots expire after 30 days (daily aggregates stay permanent).
        - Games without any price in the last 90 days leave active set (row preserved).
        """
        ref = _utc_now(now)
        snap_cutoff = _iso(ref - dt.timedelta(days=snapshot_ttl_days))
        game_cutoff = _iso(ref - dt.timedelta(days=inactive_days))

        exp_snaps = self.conn.execute(
            "SELECT COUNT(*) FROM game_price_snapshots WHERE fetched_at < ?",
            (snap_cutoff,),
        ).fetchone()[0]
        stale_games = self.conn.execute(
            "SELECT COUNT(*) FROM games WHERE is_active = 1 AND (last_priced_at IS NULL OR last_priced_at < ?)",
            (game_cutoff,),
        ).fetchone()[0]

        purged_snaps = 0
        deactivated = 0
        if not dry_run:
            # Roll up any snapshot days about to be purged before deletion
            pending_days = self.conn.execute(
                """
                SELECT DISTINCT appid, store_slug, substr(fetched_at, 1, 10) AS pdate
                FROM game_price_snapshots
                WHERE fetched_at < ?
                """,
                (snap_cutoff,),
            ).fetchall()
            for r in pending_days:
                self._refresh_daily_and_low(appid=r["appid"], store_slug=r["store_slug"], price_date=r["pdate"])

            with self.conn:
                cur1 = self.conn.execute(
                    "DELETE FROM game_price_snapshots WHERE fetched_at < ?",
                    (snap_cutoff,),
                )
                purged_snaps = cur1.rowcount
                cur2 = self.conn.execute(
                    """
                    UPDATE games SET is_active = 0, updated_at = ?
                    WHERE is_active = 1 AND (last_priced_at IS NULL OR last_priced_at < ?)
                    """,
                    (_iso(ref), game_cutoff),
                )
                deactivated = cur2.rowcount

        daily_kept = self.conn.execute("SELECT COUNT(*) FROM game_price_daily").fetchone()[0]
        active_games = self.conn.execute("SELECT COUNT(*) FROM games WHERE is_active = 1").fetchone()[0]
        inactive_games = self.conn.execute("SELECT COUNT(*) FROM games WHERE is_active = 0").fetchone()[0]
        total_snaps = self.conn.execute("SELECT COUNT(*) FROM game_price_snapshots").fetchone()[0]

        return {
            "mode": "dry_run" if dry_run else "applied",
            "snapshot_ttl_days": snapshot_ttl_days,
            "inactive_days": inactive_days,
            "snapshots_expired": exp_snaps,
            "snapshots_purged": purged_snaps,
            "snapshots_remaining": total_snaps,
            "daily_aggregates_kept_permanent": daily_kept,
            "games_stale_90d": stale_games,
            "games_deactivated_90d": deactivated,
            "games_active": active_games,
            "games_inactive_preserved": inactive_games,
        }

    def gate_report(
        self,
        *,
        fresh_hours: float = 6.0,
        errors_by_source: Optional[dict[str, int]] = None,
        now: Optional[dt.datetime] = None,
    ) -> dict[str, Any]:
        """Computes all Frente 1 gate metrics directly from stored data."""
        ref = _utc_now(now)
        universe_rows = self.conn.execute(
            "SELECT appid, last_priced_at FROM games WHERE in_universe_v1 = 1 AND is_active = 1"
        ).fetchall()
        universe_size = len(universe_rows)

        ages_min: list[float] = []
        fresh_count = 0
        for row in universe_rows:
            lp = row["last_priced_at"]
            if not lp:
                continue
            age_min = max(0.0, (ref - _parse_iso(lp)).total_seconds() / 60.0)
            ages_min.append(age_min)
            if age_min <= fresh_hours * 60.0:
                fresh_count += 1

        pct_fresh = round((fresh_count / universe_size) * 100.0, 2) if universe_size else 0.0
        median_fresh_min = round(float(statistics.median(ages_min)), 2) if ages_min else None

        lows_count = self.conn.execute("SELECT COUNT(DISTINCT appid) FROM game_price_history_lows").fetchone()[0]
        editions_count = self.conn.execute("SELECT COUNT(*) FROM game_editions").fetchone()[0]
        dlcs_count = self.conn.execute("SELECT COUNT(*) FROM game_dlcs").fetchone()[0]
        reqs_count = self.conn.execute("SELECT COUNT(*) FROM game_requirements").fetchone()[0]
        reqs_matched_gpu = self.conn.execute(
            "SELECT COUNT(*) FROM game_requirements WHERE matched_gpu_sku IS NOT NULL"
        ).fetchone()[0]
        reqs_matched_cpu = self.conn.execute(
            "SELECT COUNT(*) FROM game_requirements WHERE matched_cpu_sku IS NOT NULL"
        ).fetchone()[0]
        reviews_count = self.conn.execute("SELECT COUNT(*) FROM game_reviews").fetchone()[0]
        metacritic_count = self.conn.execute(
            "SELECT COUNT(*) FROM game_reviews WHERE metacritic_score IS NOT NULL"
        ).fetchone()[0]
        snaps_count = self.conn.execute("SELECT COUNT(*) FROM game_price_snapshots").fetchone()[0]
        daily_count = self.conn.execute("SELECT COUNT(*) FROM game_price_daily").fetchone()[0]

        # Storage projection for 12 months (using measured bytes/file size)
        db_bytes = self.path.stat().st_size if self.path.exists() else 0
        est_snap_bytes_per_row = 180  # conservative SQLite/PG row + index estimate
        est_daily_bytes_per_row = 160
        # 4 collections/day retained for 30 days (raw snapshots purged after 30d)
        steady_snapshots_30d = universe_size * 4 * 30
        daily_rows_12m = universe_size * 365
        base_metadata_bytes = max(db_bytes, universe_size * 1400)
        proj_12m_bytes = (
            base_metadata_bytes
            + (steady_snapshots_30d * est_snap_bytes_per_row)
            + (daily_rows_12m * est_daily_bytes_per_row)
        )

        return {
            "measured_at": _iso(ref),
            "universe_v1_games": universe_size,
            "games_with_price": len(ages_min),
            "fresh_threshold_hours": fresh_hours,
            "games_fresh_lt_6h": fresh_count,
            "pct_fresh_lt_6h": pct_fresh,
            "median_freshness_minutes": median_fresh_min,
            "games_with_history_low": lows_count,
            "counts": {
                "editions": editions_count,
                "dlcs": dlcs_count,
                "requirements_rows": reqs_count,
                "requirements_matched_gpu_sku": reqs_matched_gpu,
                "requirements_matched_cpu_sku": reqs_matched_cpu,
                "reviews_rows": reviews_count,
                "metacritic_rows": metacritic_count,
                "price_snapshots": snaps_count,
                "price_daily": daily_count,
            },
            "errors_by_source": errors_by_source or {"steam": 0},
            "storage": {
                "current_db_bytes": db_bytes,
                "current_db_mb": round(db_bytes / (1024 * 1024), 2),
                "projected_12m_snapshots_30d_ttl": steady_snapshots_30d,
                "projected_12m_daily_rows": daily_rows_12m,
                "projected_12m_total_mb": round(proj_12m_bytes / (1024 * 1024), 2),
                "assumption": "4 coletas/dia; snapshots brutos purgados em 30d; agregado diario permanente (365d)",
            },
        }
