"""Add user accounts, sessions, magic links, saved builds, upgrade plans and alerts (Frente 3).

Strictly additive migration. No existing table is altered. All user-owned tables
cascade on user_accounts deletion so LGPD account deletion cleanly removes
builds, plans, sessions, and alert history.

Revision ID: e7a2b9c4d10f
Revises: e7a1c3f8b902
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "e7a2b9c4d10f"
down_revision = "e7a1c3f8b902"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_accounts",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("google_sub", sa.String(length=255), nullable=True),
        sa.Column("display_name", sa.String(length=120), nullable=True),
        sa.Column(
            "consent_personalization_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("consent_alerts_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "consent_version",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'2026-12'"),
        ),
        sa.Column("unsubscribe_token", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("email", name="user_accounts_email_key"),
        sa.UniqueConstraint("google_sub", name="user_accounts_google_sub_key"),
        sa.UniqueConstraint(
            "unsubscribe_token", name="user_accounts_unsubscribe_token_key"
        ),
    )

    op.create_table(
        "user_sessions",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("user_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("token_hash", name="user_sessions_token_hash_key"),
    )
    op.create_index("ix_user_sessions_user_id", "user_sessions", ["user_id"])

    op.create_table(
        "magic_link_tokens",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "consent_personalization",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "consent_alerts",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("token_hash", name="magic_link_tokens_token_hash_key"),
    )
    op.create_index("ix_magic_link_tokens_email", "magic_link_tokens", ["email"])

    op.create_table(
        "user_builds",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("user_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "name",
            sa.String(length=120),
            nullable=False,
            server_default=sa.text("'Minha Build Principal'"),
        ),
        sa.Column(
            "is_primary",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "components",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_user_builds_user_id", "user_builds", ["user_id"])
    op.create_index(
        "uq_user_builds_one_primary",
        "user_builds",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("is_primary = true"),
    )

    op.create_table(
        "upgrade_plans",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("user_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "product_id",
            sa.Integer(),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("target_price_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("note", sa.String(length=240), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("last_alerted_price_brl", sa.Numeric(10, 2), nullable=True),
        sa.Column("last_alerted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "target_price_brl > 0", name="upgrade_plans_target_price_positive_check"
        ),
    )
    op.create_index("ix_upgrade_plans_user_id", "upgrade_plans", ["user_id"])
    op.create_index(
        "ix_upgrade_plans_active_product",
        "upgrade_plans",
        ["product_id"],
        postgresql_where=sa.text("is_active = true"),
    )

    op.create_table(
        "upgrade_plan_alerts",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "plan_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("upgrade_plans.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("user_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("source_ref", sa.String(length=120), nullable=True),
        sa.Column("offer_id", sa.Integer(), nullable=True),
        sa.Column("offer_url", sa.Text(), nullable=True),
        sa.Column("merchant_name", sa.String(length=100), nullable=True),
        sa.Column("price_brl", sa.Numeric(10, 2), nullable=False),
        sa.Column("emailed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "email_status",
            sa.String(length=24),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "source IN ('catalog','radar_telegram')",
            name="upgrade_plan_alerts_source_check",
        ),
        sa.CheckConstraint(
            "email_status IN ('pending','sent','skipped_no_provider','skipped_no_consent','failed')",
            name="upgrade_plan_alerts_email_status_check",
        ),
    )
    op.create_index(
        "ix_upgrade_plan_alerts_user_created",
        "upgrade_plan_alerts",
        ["user_id", "created_at"],
    )
    op.create_index(
        "ix_upgrade_plan_alerts_plan_id", "upgrade_plan_alerts", ["plan_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_upgrade_plan_alerts_plan_id", table_name="upgrade_plan_alerts")
    op.drop_index(
        "ix_upgrade_plan_alerts_user_created", table_name="upgrade_plan_alerts"
    )
    op.drop_table("upgrade_plan_alerts")
    op.drop_index("ix_upgrade_plans_active_product", table_name="upgrade_plans")
    op.drop_index("ix_upgrade_plans_user_id", table_name="upgrade_plans")
    op.drop_table("upgrade_plans")
    op.drop_index("uq_user_builds_one_primary", table_name="user_builds")
    op.drop_index("ix_user_builds_user_id", table_name="user_builds")
    op.drop_table("user_builds")
    op.drop_index("ix_magic_link_tokens_email", table_name="magic_link_tokens")
    op.drop_table("magic_link_tokens")
    op.drop_index("ix_user_sessions_user_id", table_name="user_sessions")
    op.drop_table("user_sessions")
    op.drop_table("user_accounts")
