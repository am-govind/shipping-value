"""Track whether an identity provider verified a user's email.

Revision ID: d2a6f4179c30
Revises: b7c9e11a4f20
Create Date: 2026-11-18
"""

from alembic import op
import sqlalchemy as sa


revision = "d2a6f4179c30"
down_revision = "b7c9e11a4f20"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column("users", "email_verified", server_default=None)


def downgrade() -> None:
    op.drop_column("users", "email_verified")
