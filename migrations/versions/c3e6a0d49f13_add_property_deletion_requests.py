"""Add property deletion approval workflow columns and permissions.

Revision ID: c3e6a0d49f13
Revises: b2d5f9c38e02
Create Date: 2026-11-27
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "c3e6a0d49f13"
down_revision = "b2d5f9c38e02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("properties", sa.Column("deletion_status", sa.String(length=20), nullable=False, server_default="none"))
    op.add_column("properties", sa.Column("deletion_reason", sa.Text(), nullable=True))
    op.add_column("properties", sa.Column("deletion_requested_by_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("properties", sa.Column("deletion_requested_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("properties", sa.Column("deletion_reviewed_by_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("properties", sa.Column("deletion_reviewed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("properties", sa.Column("deletion_review_notes", sa.Text(), nullable=True))
    op.add_column("properties", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))

    op.create_index("ix_properties_deletion_status", "properties", ["deletion_status"])
    op.create_index("ix_properties_deleted_at", "properties", ["deleted_at"])
    op.create_foreign_key(
        "fk_properties_deletion_requested_by",
        "properties",
        "users",
        ["deletion_requested_by_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_properties_deletion_reviewed_by",
        "properties",
        "users",
        ["deletion_reviewed_by_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # Grant property.delete.approve to existing built-in broker, management, and tenant_admin roles.
    op.execute(
        sa.text(
            """
            INSERT INTO role_permissions (role_id, permission)
            SELECT r.id, 'property.delete.approve'
            FROM roles r
            WHERE r.is_builtin = true
              AND r.key IN ('tenant_admin', 'broker', 'management')
              AND NOT EXISTS (
                SELECT 1 FROM role_permissions rp
                WHERE rp.role_id = r.id AND rp.permission = 'property.delete.approve'
              )
            """
        )
    )


def downgrade() -> None:
    op.drop_constraint("fk_properties_deletion_reviewed_by", "properties", type_="foreignkey")
    op.drop_constraint("fk_properties_deletion_requested_by", "properties", type_="foreignkey")
    op.drop_index("ix_properties_deleted_at", table_name="properties")
    op.drop_index("ix_properties_deletion_status", table_name="properties")
    op.drop_column("properties", "deleted_at")
    op.drop_column("properties", "deletion_review_notes")
    op.drop_column("properties", "deletion_reviewed_at")
    op.drop_column("properties", "deletion_reviewed_by_id")
    op.drop_column("properties", "deletion_requested_at")
    op.drop_column("properties", "deletion_requested_by_id")
    op.drop_column("properties", "deletion_reason")
    op.drop_column("properties", "deletion_status")
