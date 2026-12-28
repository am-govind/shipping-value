"""Add two-stage property deletion approval (Broker review -> Tenant Admin final call).

Revision ID: e5a8c2f61b35
Revises: d4f7b1e50a24
Create Date: 2026-11-28
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "e5a8c2f61b35"
down_revision = "d4f7b1e50a24"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("properties", sa.Column("deletion_broker_reviewed_by_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("properties", sa.Column("deletion_broker_reviewed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("properties", sa.Column("deletion_broker_notes", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_properties_deletion_broker_reviewed_by",
        "properties",
        "users",
        ["deletion_broker_reviewed_by_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.execute(sa.text("UPDATE properties SET deletion_status = 'pending_broker' WHERE deletion_status = 'pending'"))

    # Remove final property.delete.approve from built-in broker role (broker escalates via property.delete.review).
    op.execute(
        sa.text(
            """
            DELETE FROM role_permissions rp
            USING roles r
            WHERE rp.role_id = r.id
              AND r.is_builtin = true
              AND r.key = 'broker'
              AND rp.permission = 'property.delete.approve'
            """
        )
    )

    # Grant new granular permissions to built-in roles.
    for role_keys, perm in [
        (("tenant_admin", "management", "broker"), "property.delete.review"),
        (("tenant_admin", "management", "broker", "salesperson", "acquisition", "builder"), "property.delete.request"),
        (("salesperson",), "property.read"),
    ]:
        keys_sql = ", ".join(f"'{k}'" for k in role_keys)
        op.execute(
            sa.text(
                f"""
                INSERT INTO role_permissions (role_id, permission)
                SELECT r.id, '{perm}'
                FROM roles r
                WHERE r.is_builtin = true
                  AND r.key IN ({keys_sql})
                  AND NOT EXISTS (
                    SELECT 1 FROM role_permissions rp
                    WHERE rp.role_id = r.id AND rp.permission = '{perm}'
                  )
                """
            )
        )


def downgrade() -> None:
    op.drop_constraint("fk_properties_deletion_broker_reviewed_by", "properties", type_="foreignkey")
    op.drop_column("properties", "deletion_broker_notes")
    op.drop_column("properties", "deletion_broker_reviewed_at")
    op.drop_column("properties", "deletion_broker_reviewed_by_id")
