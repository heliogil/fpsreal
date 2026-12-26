"""SQLAlchemy 2.0 ORM models for the Rei do FPS Games Catalog (Frente 1).

Stores Steam BR pricing, editions/packages, DLCs, normalized PC requirements
(linked conservatively to ``products.sku``), reviews, and permanent daily
aggregates. ``store_slug`` is a first-class dimension so future affiliate
stores (Nuuvem, Fanatical, GMG, Humble) plug in without schema migration.
"""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class GameStore(Base):
    """Dimension table for game stores (steam active; others dormant)."""

    __tablename__ = "game_stores"

    store_slug: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    affiliate_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    region_default: Mapped[str] = mapped_column(String(8), default="br", nullable=False)
    currency_default: Mapped[str] = mapped_column(String(8), default="BRL", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Game(Base):
    """Canonical game record keyed by Steam AppID."""

    __tablename__ = "games"

    appid: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(200), nullable=False)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    developers: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    publishers: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    release_date_text: Mapped[Optional[str]] = mapped_column(String(80))
    release_date: Mapped[Optional[date]] = mapped_column(Date)
    genres: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    # Allowed: game, dlc, edition, bundle, mod, demo, other
    app_type: Mapped[str] = mapped_column(String(30), default="game", nullable=False)
    is_free: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    in_universe_v1: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    universe_sources: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    # Born EMPTY by contract: manual editorial curation only (never inferred).
    awards: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    is_relevant: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    relevance_reasons: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    is_br_studio: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    br_studio_match_source: Mapped[Optional[str]] = mapped_column(String(40))
    last_priced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    last_enriched_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "app_type IN ('game','dlc','edition','bundle','mod','demo','other')",
            name="games_app_type_check",
        ),
        Index("ix_games_active_universe", "is_active", "in_universe_v1"),
    )


class GameEdition(Base):
    """Game × package/bundle relation (Standard, Deluxe, GOTY, bundle)."""

    __tablename__ = "game_editions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appid: Mapped[int] = mapped_column(
        ForeignKey("games.appid", ondelete="CASCADE"), nullable=False
    )
    store_slug: Mapped[str] = mapped_column(
        ForeignKey("game_stores.store_slug"), nullable=False, default="steam"
    )
    package_id: Mapped[Optional[int]] = mapped_column(Integer)
    bundle_id: Mapped[Optional[int]] = mapped_column(Integer)
    edition_type: Mapped[str] = mapped_column(String(40), default="standard", nullable=False)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    included_appids: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    included_packageids: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    price_brl: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 2))
    discount_pct: Mapped[Optional[int]] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "edition_type IN ('standard','deluxe','goty','ultimate','bundle','edition','other')",
            name="game_editions_type_check",
        ),
        Index("ix_game_editions_appid_store", "appid", "store_slug"),
    )


class GameDlc(Base):
    """DLC linked to a base game. Class is explicitly a revisable hypothesis."""

    __tablename__ = "game_dlcs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    parent_appid: Mapped[int] = mapped_column(
        ForeignKey("games.appid", ondelete="CASCADE"), nullable=False
    )
    dlc_appid: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[Optional[str]] = mapped_column(String(300))
    # Allowed: essencial, cosmetico, indefinido
    dlc_class: Mapped[str] = mapped_column(String(20), default="indefinido", nullable=False)
    dlc_class_rule: Mapped[Optional[str]] = mapped_column(String(120))
    dlc_class_is_hypothesis: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    price_brl: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 2))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("parent_appid", "dlc_appid", name="game_dlcs_parent_dlc_key"),
        CheckConstraint(
            "dlc_class IN ('essencial','cosmetico','indefinido')",
            name="game_dlcs_class_check",
        ),
    )


class GamePriceSnapshot(Base):
    """Raw price snapshot in BRL (region=br). Expires after 30 days."""

    __tablename__ = "game_price_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appid: Mapped[int] = mapped_column(
        ForeignKey("games.appid", ondelete="CASCADE"), nullable=False
    )
    store_slug: Mapped[str] = mapped_column(
        ForeignKey("game_stores.store_slug"), nullable=False, default="steam"
    )
    region: Mapped[str] = mapped_column(String(8), default="br", nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="BRL", nullable=False)
    price_initial_brl: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    price_final_brl: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    discount_pct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_free: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_on_sale: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    source_method: Mapped[str] = mapped_column(String(50), default="api_feed", nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint("region = 'br'", name="game_price_snapshots_region_br_check"),
        CheckConstraint("currency = 'BRL'", name="game_price_snapshots_currency_brl_check"),
        CheckConstraint("price_final_brl >= 0", name="game_price_snapshots_price_nonneg_check"),
        CheckConstraint(
            "discount_pct >= 0 AND discount_pct <= 100",
            name="game_price_snapshots_discount_check",
        ),
        Index("ix_game_price_snapshots_appid_store_time", "appid", "store_slug", "fetched_at"),
        Index("ix_game_price_snapshots_fetched_at", "fetched_at"),
    )


class GamePriceDaily(Base):
    """Permanent daily price aggregate per game × store."""

    __tablename__ = "game_price_daily"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appid: Mapped[int] = mapped_column(
        ForeignKey("games.appid", ondelete="CASCADE"), nullable=False
    )
    store_slug: Mapped[str] = mapped_column(
        ForeignKey("game_stores.store_slug"), nullable=False, default="steam"
    )
    price_date: Mapped[date] = mapped_column(Date, nullable=False)
    min_price_brl: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    median_price_brl: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    close_price_brl: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    max_discount_pct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    samples_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("appid", "store_slug", "price_date", name="game_price_daily_key"),
    )


class GamePriceHistoryLow(Base):
    """Calculated historical low per game × store."""

    __tablename__ = "game_price_history_lows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appid: Mapped[int] = mapped_column(
        ForeignKey("games.appid", ondelete="CASCADE"), nullable=False
    )
    store_slug: Mapped[str] = mapped_column(
        ForeignKey("game_stores.store_slug"), nullable=False, default="steam"
    )
    lowest_price_brl: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    lowest_discount_pct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    source: Mapped[str] = mapped_column(String(30), default="steam_own", nullable=False)

    __table_args__ = (
        UniqueConstraint("appid", "store_slug", name="game_price_history_lows_key"),
        CheckConstraint(
            "source IN ('steam_own','itad')",
            name="game_price_history_lows_source_check",
        ),
    )


class GameRequirement(Base):
    """Normalized minimum/recommended PC requirements linked to catalog SKUs."""

    __tablename__ = "game_requirements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appid: Mapped[int] = mapped_column(
        ForeignKey("games.appid", ondelete="CASCADE"), nullable=False
    )
    tier: Mapped[str] = mapped_column(String(20), nullable=False)
    raw_html: Mapped[Optional[str]] = mapped_column(Text)
    raw_text: Mapped[Optional[str]] = mapped_column(Text)
    os_text: Mapped[Optional[str]] = mapped_column(Text)
    cpu_text: Mapped[Optional[str]] = mapped_column(Text)
    gpu_text: Mapped[Optional[str]] = mapped_column(Text)
    ram_gb: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 1))
    storage_gb: Mapped[Optional[Decimal]] = mapped_column(Numeric(8, 1))
    matched_cpu_sku: Mapped[Optional[str]] = mapped_column(String(100))
    matched_gpu_sku: Mapped[Optional[str]] = mapped_column(String(100))
    match_confidence: Mapped[Optional[Decimal]] = mapped_column(Numeric(3, 2))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("appid", "tier", name="game_requirements_appid_tier_key"),
        CheckConstraint("tier IN ('minimum','recommended')", name="game_requirements_tier_check"),
    )


class GameReview(Base):
    """Metacritic (when exposed by Steam) and Steam user review summary."""

    __tablename__ = "game_reviews"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appid: Mapped[int] = mapped_column(
        ForeignKey("games.appid", ondelete="CASCADE"), nullable=False, unique=True
    )
    metacritic_score: Mapped[Optional[int]] = mapped_column(Integer)
    metacritic_url: Mapped[Optional[str]] = mapped_column(Text)
    steam_positive: Mapped[Optional[int]] = mapped_column(Integer)
    steam_negative: Mapped[Optional[int]] = mapped_column(Integer)
    steam_total: Mapped[Optional[int]] = mapped_column(Integer)
    steam_positive_pct: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2))
    steam_review_desc: Mapped[Optional[str]] = mapped_column(String(80))
    source_endpoint: Mapped[Optional[str]] = mapped_column(String(80))
    collected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


GAMES_MODELS = [
    GameStore,
    Game,
    GameEdition,
    GameDlc,
    GamePriceSnapshot,
    GamePriceDaily,
    GamePriceHistoryLow,
    GameRequirement,
    GameReview,
]
