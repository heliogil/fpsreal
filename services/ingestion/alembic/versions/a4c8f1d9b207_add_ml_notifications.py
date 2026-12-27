"""Create ml_notifications table for Mercado Livre webhook events (receive-only).

Revision ID: a4c8f1d9b207
Revises: f3b7c9d1e205
Create Date: 2026-12-26
"""
from __future__ import annotations

from alembic import op

revision = "a4c8f1d9b207"
down_revision = "f3b7c9d1e205"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ml_notifications (
            id BIGSERIAL PRIMARY KEY,
            ml_id VARCHAR(128),
            topic VARCHAR(128),
            resource VARCHAR(512),
            user_id BIGINT,
            application_id BIGINT,
            attempts INTEGER,
            sent_at TIMESTAMPTZ,
            payload JSONB,
            raw_body TEXT NOT NULL,
            headers JSONB NOT NULL DEFAULT '{}'::jsonb,
            received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_ml_notifications_received_at "
        "ON ml_notifications (received_at DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_ml_notifications_topic_received_at "
        "ON ml_notifications (topic, received_at DESC)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_ml_notifications_topic_received_at")
    op.execute("DROP INDEX IF EXISTS ix_ml_notifications_received_at")
    op.execute("DROP TABLE IF EXISTS ml_notifications")
