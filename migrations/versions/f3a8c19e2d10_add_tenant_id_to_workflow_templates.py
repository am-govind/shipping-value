"""Add tenant_id to workflow_templates for tenant-authored workflows.

Revision ID: f3a8c19e2d10
Revises: d2a6f4179c30
Create Date: 2026-11-27
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "f3a8c19e2d10"
down_revision = "d2a6f4179c30"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("workflow_templates", sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key(
        "fk_workflow_templates_tenant_id_tenants",
        "workflow_templates",
        "tenants",
        ["tenant_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_workflow_templates_tenant_id", "workflow_templates", ["tenant_id"])


def downgrade() -> None:
    op.drop_index("ix_workflow_templates_tenant_id", table_name="workflow_templates")
    op.drop_constraint("fk_workflow_templates_tenant_id_tenants", "workflow_templates", type_="foreignkey")
    op.drop_column("workflow_templates", "tenant_id")
