"""Add shop-level reputation fields (shopOfferV2) to shopee_candidates.

Revision ID: d8f3a1c5e210
Revises: c7e2f4a8b109
Create Date: 2026-12-31
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = "d8f3a1c5e210"
down_revision = "c7e2f4a8b109"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "shopee_candidates",
        sa.Column("shop_rating_star", sa.Numeric(4, 2), nullable=True),
    )
    op.add_column(
        "shopee_candidates",
        sa.Column("shop_type", JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("shopee_candidates", "shop_type")
    op.drop_column("shopee_candidates", "shop_rating_star")
