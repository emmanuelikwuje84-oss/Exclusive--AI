"""Add password auth, password reset tokens, attachment storage metadata, and privacy prefs.

Revision ID: 0002_auth_attachments_guest
Revises: 0001_initial
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_auth_attachments_guest"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("password_hash", sa.Text(), nullable=True))
    op.add_column(
        "users",
        sa.Column("email_verified", sa.Boolean(), server_default=sa.false(), nullable=False),
    )

    op.add_column(
        "auth_identities",
        sa.Column("verified", sa.Boolean(), server_default=sa.true(), nullable=False),
    )

    op.create_table(
        "password_reset_tokens",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )

    op.add_column(
        "attachments",
        sa.Column("kind", sa.String(24), server_default="file", nullable=False),
    )
    op.add_column("attachments", sa.Column("sha256", sa.String(64), nullable=True))
    op.add_column("attachments", sa.Column("storage_key", sa.String(512), nullable=True))
    op.create_index("ix_attachments_user_id", "attachments", ["user_id"])

    op.add_column(
        "user_preferences",
        sa.Column("save_history", sa.Boolean(), server_default=sa.true(), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("user_preferences", "save_history")
    op.drop_index("ix_attachments_user_id", table_name="attachments")
    op.drop_column("attachments", "storage_key")
    op.drop_column("attachments", "sha256")
    op.drop_column("attachments", "kind")
    op.drop_table("password_reset_tokens")
    op.drop_column("auth_identities", "verified")
    op.drop_column("users", "email_verified")
    op.drop_column("users", "password_hash")
