"""add games catalog (Frente 1 — Banco de Jogos do Rei do FPS)

Creates the game catalog tables with:
- ``store_slug`` dimension (Steam active; Nuuvem/Fanatical/GMG/Humble dormant)
- ``games.awards`` born empty (manual curation only)
- ``game_price_snapshots`` restricted to region='br' and currency='BRL' (30d TTL)
- ``game_price_daily`` permanent daily aggregate (min/median/close)
- ``game_price_history_lows`` calculated lowest price with date
- ``game_requirements`` normalized with conservative links to hardware SKUs
- ``game_reviews`` Metacritic + Steam positive %/total

Revision ID: e7a1c3f8b902
Revises: d41c9f2a6b83
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "e7a1c3f8b902"
down_revision = "d41c9f2a6b83"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "game_stores",
        sa.Column("store_slug", sa.String(length=40), primary_key=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("affiliate_active", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("region_default", sa.String(length=8), nullable=False, server_default="br"),
        sa.Column("currency_default", sa.String(length=8), nullable=False, server_default="BRL"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.execute(
        """
        INSERT INTO game_stores (store_slug, name, is_active, affiliate_active, region_default, currency_default)
        VALUES
            ('steam', 'Steam', true, false, 'br', 'BRL'),
            ('nuuvem', 'Nuuvem', false, false, 'br', 'BRL'),
            ('fanatical', 'Fanatical', false, false, 'br', 'BRL'),
            ('gmg', 'Green Man Gaming', false, false, 'br', 'BRL'),
            ('humble', 'Humble Store', false, false, 'br', 'BRL')
        ON CONFLICT (store_slug) DO NOTHING
        """
    )

    op.create_table(
        "games",
        sa.Column("appid", sa.Integer(), primary_key=True),
        sa.Column("slug", sa.String(length=200), nullable=False),
        sa.Column("name", sa.String(length=300), nullable=False),
        sa.Column("developers", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("publishers", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("release_date_text", sa.String(length=80), nullable=True),
        sa.Column("release_date", sa.Date(), nullable=True),
        sa.Column("genres", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("app_type", sa.String(length=30), nullable=False, server_default="game"),
        sa.Column("is_free", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("in_universe_v1", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("universe_sources", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("awards", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("last_priced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_enriched_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint(
            "app_type IN ('game','dlc','edition','bundle','mod','demo','other')",
            name="games_app_type_check",
        ),
    )
    op.create_index("ix_games_active_universe", "games", ["is_active", "in_universe_v1"])

    op.create_table(
        "game_editions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("appid", sa.Integer(), sa.ForeignKey("games.appid", ondelete="CASCADE"), nullable=False),
        sa.Column("store_slug", sa.String(length=40), sa.ForeignKey("game_stores.store_slug"), nullable=False, server_default="steam"),
        sa.Column("package_id", sa.Integer(), nullable=True),
        sa.Column("bundle_id", sa.Integer(), nullable=True),
        sa.Column("edition_type", sa.String(length=40), nullable=False, server_default="standard"),
        sa.Column("name", sa.String(length=300), nullable=False),
        sa.Column("included_appids", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("included_packageids", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("price_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("discount_pct", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint(
            "edition_type IN ('standard','deluxe','goty','ultimate','bundle','edition','other')",
            name="game_editions_type_check",
        ),
    )
    op.create_index("ix_game_editions_appid_store", "game_editions", ["appid", "store_slug"])

    op.create_table(
        "game_dlcs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("parent_appid", sa.Integer(), sa.ForeignKey("games.appid", ondelete="CASCADE"), nullable=False),
        sa.Column("dlc_appid", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=300), nullable=True),
        sa.Column("dlc_class", sa.String(length=20), nullable=False, server_default="indefinido"),
        sa.Column("dlc_class_rule", sa.String(length=120), nullable=True),
        sa.Column("dlc_class_is_hypothesis", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("price_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("parent_appid", "dlc_appid", name="game_dlcs_parent_dlc_key"),
        sa.CheckConstraint(
            "dlc_class IN ('essencial','cosmetico','indefinido')",
            name="game_dlcs_class_check",
        ),
    )

    op.create_table(
        "game_price_snapshots",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("appid", sa.Integer(), sa.ForeignKey("games.appid", ondelete="CASCADE"), nullable=False),
        sa.Column("store_slug", sa.String(length=40), sa.ForeignKey("game_stores.store_slug"), nullable=False, server_default="steam"),
        sa.Column("region", sa.String(length=8), nullable=False, server_default="br"),
        sa.Column("currency", sa.String(length=8), nullable=False, server_default="BRL"),
        sa.Column("price_initial_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("price_final_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("discount_pct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_free", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_on_sale", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("source_method", sa.String(length=50), nullable=False, server_default="api_feed"),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("region = 'br'", name="game_price_snapshots_region_br_check"),
        sa.CheckConstraint("currency = 'BRL'", name="game_price_snapshots_currency_brl_check"),
        sa.CheckConstraint("price_final_brl >= 0", name="game_price_snapshots_price_nonneg_check"),
        sa.CheckConstraint("discount_pct >= 0 AND discount_pct <= 100", name="game_price_snapshots_discount_check"),
    )
    op.create_index(
        "ix_game_price_snapshots_appid_store_time",
        "game_price_snapshots",
        ["appid", "store_slug", "fetched_at"],
    )
    op.create_index("ix_game_price_snapshots_fetched_at", "game_price_snapshots", ["fetched_at"])

    op.create_table(
        "game_price_daily",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("appid", sa.Integer(), sa.ForeignKey("games.appid", ondelete="CASCADE"), nullable=False),
        sa.Column("store_slug", sa.String(length=40), sa.ForeignKey("game_stores.store_slug"), nullable=False, server_default="steam"),
        sa.Column("price_date", sa.Date(), nullable=False),
        sa.Column("min_price_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("median_price_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("close_price_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("max_discount_pct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("samples_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("appid", "store_slug", "price_date", name="game_price_daily_key"),
    )

    op.create_table(
        "game_price_history_lows",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("appid", sa.Integer(), sa.ForeignKey("games.appid", ondelete="CASCADE"), nullable=False),
        sa.Column("store_slug", sa.String(length=40), sa.ForeignKey("game_stores.store_slug"), nullable=False, server_default="steam"),
        sa.Column("lowest_price_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("lowest_discount_pct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source", sa.String(length=30), nullable=False, server_default="steam_own"),
        sa.UniqueConstraint("appid", "store_slug", name="game_price_history_lows_key"),
        sa.CheckConstraint("source IN ('steam_own','itad')", name="game_price_history_lows_source_check"),
    )

    op.create_table(
        "game_requirements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("appid", sa.Integer(), sa.ForeignKey("games.appid", ondelete="CASCADE"), nullable=False),
        sa.Column("tier", sa.String(length=20), nullable=False),
        sa.Column("raw_html", sa.Text(), nullable=True),
        sa.Column("raw_text", sa.Text(), nullable=True),
        sa.Column("os_text", sa.Text(), nullable=True),
        sa.Column("cpu_text", sa.Text(), nullable=True),
        sa.Column("gpu_text", sa.Text(), nullable=True),
        sa.Column("ram_gb", sa.Numeric(6, 1), nullable=True),
        sa.Column("storage_gb", sa.Numeric(8, 1), nullable=True),
        sa.Column("matched_cpu_sku", sa.String(length=100), nullable=True),
        sa.Column("matched_gpu_sku", sa.String(length=100), nullable=True),
        sa.Column("match_confidence", sa.Numeric(3, 2), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("appid", "tier", name="game_requirements_appid_tier_key"),
        sa.CheckConstraint("tier IN ('minimum','recommended')", name="game_requirements_tier_check"),
    )

    op.create_table(
        "game_reviews",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("appid", sa.Integer(), sa.ForeignKey("games.appid", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("metacritic_score", sa.Integer(), nullable=True),
        sa.Column("metacritic_url", sa.Text(), nullable=True),
        sa.Column("steam_positive", sa.Integer(), nullable=True),
        sa.Column("steam_negative", sa.Integer(), nullable=True),
        sa.Column("steam_total", sa.Integer(), nullable=True),
        sa.Column("steam_positive_pct", sa.Numeric(5, 2), nullable=True),
        sa.Column("steam_review_desc", sa.String(length=80), nullable=True),
        sa.Column("source_endpoint", sa.String(length=80), nullable=True),
        sa.Column("collected_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )


def downgrade() -> None:
    op.drop_table("game_reviews")
    op.drop_table("game_requirements")
    op.drop_table("game_price_history_lows")
    op.drop_table("game_price_daily")
    op.drop_index("ix_game_price_snapshots_fetched_at", table_name="game_price_snapshots")
    op.drop_index("ix_game_price_snapshots_appid_store_time", table_name="game_price_snapshots")
    op.drop_table("game_price_snapshots")
    op.drop_table("game_dlcs")
    op.drop_index("ix_game_editions_appid_store", table_name="game_editions")
    op.drop_table("game_editions")
    op.drop_index("ix_games_active_universe", table_name="games")
    op.drop_table("games")
    op.drop_table("game_stores")
