"""Add relevance & Brazilian studio columns to games table.

Revision ID: f3b7c9d1e205
Revises: e7a2b9c4d10f
Create Date: 2026-12-26
"""
from __future__ import annotations

from alembic import op

revision = "f3b7c9d1e205"
down_revision = "e7a2b9c4d10f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE games ADD COLUMN IF NOT EXISTS is_relevant BOOLEAN NOT NULL DEFAULT FALSE")
    op.execute("ALTER TABLE games ADD COLUMN IF NOT EXISTS relevance_reasons JSONB NOT NULL DEFAULT '[]'::jsonb")
    op.execute("ALTER TABLE games ADD COLUMN IF NOT EXISTS is_br_studio BOOLEAN NOT NULL DEFAULT FALSE")
    op.execute("ALTER TABLE games ADD COLUMN IF NOT EXISTS br_studio_match_source VARCHAR(40)")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_games_relevant_active ON games (is_active, in_universe_v1, is_relevant)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_games_relevant_active")
    op.execute("ALTER TABLE games DROP COLUMN IF EXISTS br_studio_match_source")
    op.execute("ALTER TABLE games DROP COLUMN IF EXISTS is_br_studio")
    op.execute("ALTER TABLE games DROP COLUMN IF EXISTS relevance_reasons")
    op.execute("ALTER TABLE games DROP COLUMN IF EXISTS is_relevant")
