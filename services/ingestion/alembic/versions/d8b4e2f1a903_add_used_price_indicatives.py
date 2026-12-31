"""add used_price_indicatives table

Revision ID: d8b4e2f1a903
Revises: c7e2f4a8b109
Create Date: 2026-12-30
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "d8b4e2f1a903"
down_revision = "c7e2f4a8b109"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "used_price_indicatives",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("product_sku", sa.String(length=100), nullable=False),
        sa.Column("source", sa.String(length=30), nullable=False),
        sa.Column("n_raw", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("n_valid", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("n_stale_45d_removed", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("n_outliers_removed", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("median_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("p25_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("p75_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("is_published", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="ok"),
        sa.Column("collected_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("meta", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.CheckConstraint("source IN ('olx','ml_usado')", name="used_price_indicatives_source_check"),
        sa.CheckConstraint(
            "status IN ('ok','insufficient_sample','blocked','error')",
            name="used_price_indicatives_status_check",
        ),
    )
    op.create_index(
        "ix_used_price_indicatives_sku_source_collected",
        "used_price_indicatives",
        ["product_sku", "source", "collected_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_used_price_indicatives_sku_source_collected", table_name="used_price_indicatives")
    op.drop_table("used_price_indicatives")
