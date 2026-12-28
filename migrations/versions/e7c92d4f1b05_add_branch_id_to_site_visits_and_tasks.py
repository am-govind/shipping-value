"""Add branch_id to site_visits and tasks tables.

This migration extends branch scoping to site visits and tasks so that the
branch_filter helper in tenancy.py can apply isolation for broker, salesperson,
and accounts roles on these tables.

Revision ID: e7c92d4f1b05
Revises: 3a91bf62d410
Create Date: 2026-11-04
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "e7c92d4f1b05"
down_revision = "3a91bf62d410"
branch_labels = None
depends_on = None

TABLES = ("site_visits", "tasks")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(table, sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=True))
        op.create_foreign_key(
            f"fk_{table}_branch_id_branches",
            table, "branches",
            ["branch_id"], ["id"],
            ondelete="SET NULL",
        )
        op.create_index(f"ix_{table}_branch_id", table, ["branch_id"])


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_index(f"ix_{table}_branch_id", table_name=table)
        op.drop_constraint(f"fk_{table}_branch_id_branches", table, type_="foreignkey")
        op.drop_column(table, "branch_id")

