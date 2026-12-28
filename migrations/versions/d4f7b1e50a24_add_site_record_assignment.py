"""Add assigned_to_id, assigned_by_id, assigned_at to site_records.

Revision ID: d4f7b1e50a24
Revises: c3e6a0d49f13
Create Date: 2026-11-27
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "d4f7b1e50a24"
down_revision = "c3e6a0d49f13"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("site_records", sa.Column("assigned_to_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("site_records", sa.Column("assigned_by_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("site_records", sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_site_records_assigned_to_id", "site_records", ["assigned_to_id"])
    op.create_foreign_key(
        "fk_site_records_assigned_to_id",
        "site_records",
        "users",
        ["assigned_to_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_site_records_assigned_by_id",
        "site_records",
        "users",
        ["assigned_by_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_site_records_assigned_by_id", "site_records", type_="foreignkey")
    op.drop_constraint("fk_site_records_assigned_to_id", "site_records", type_="foreignkey")
    op.drop_index("ix_site_records_assigned_to_id", table_name="site_records")
    op.drop_column("site_records", "assigned_at")
    op.drop_column("site_records", "assigned_by_id")
    op.drop_column("site_records", "assigned_to_id")
