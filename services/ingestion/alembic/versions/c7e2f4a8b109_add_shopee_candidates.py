"""Add shopee_candidates curation pre-bank table (isolated from public offers).

Revision ID: c7e2f4a8b109
Revises: a4c8f1d9b207
Create Date: 2026-12-30
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "c7e2f4a8b109"
down_revision = "a4c8f1d9b207"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "shopee_candidates",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("shop_id", sa.BigInteger(), nullable=False),
        sa.Column("item_id", sa.BigInteger(), nullable=False),
        sa.Column("shop_name", sa.String(255), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("price_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("price_min_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("price_max_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("commission_rate", sa.Numeric(8, 6), nullable=True),
        sa.Column("commission_brl", sa.Numeric(10, 4), nullable=True),
        sa.Column("rating_star", sa.Numeric(4, 2), nullable=True),
        sa.Column("sales", sa.Integer(), nullable=True),
        sa.Column("stock_qty", sa.Integer(), nullable=True),
        sa.Column("product_link", sa.Text(), nullable=False),
        sa.Column("offer_link", sa.Text(), nullable=True),
        sa.Column("matched_sku", sa.String(100), nullable=True),
        sa.Column("match_method", sa.String(40), nullable=False, server_default="none"),
        sa.Column("status", sa.String(20), nullable=False, server_default="pendente"),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column(
            "reappeared_after_rejection",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "first_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("NOW()"),
        ),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("NOW()"),
        ),
        sa.Column(
            "missing_streak_days",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column("reviewed_by", sa.String(100), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("shop_id", "item_id", name="uq_shopee_candidates_shop_item"),
        sa.CheckConstraint(
            "status IN ('pendente','aprovado','rejeitado','expirado')",
            name="shopee_candidates_status_check",
        ),
    )
    op.create_index(
        "ix_shopee_candidates_status",
        "shopee_candidates",
        ["status"],
    )
    op.create_index(
        "ix_shopee_candidates_matched_sku",
        "shopee_candidates",
        ["matched_sku"],
    )


def downgrade() -> None:
    op.drop_index("ix_shopee_candidates_matched_sku", table_name="shopee_candidates")
    op.drop_index("ix_shopee_candidates_status", table_name="shopee_candidates")
    op.drop_table("shopee_candidates")
