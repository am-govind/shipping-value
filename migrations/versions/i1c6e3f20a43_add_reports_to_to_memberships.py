"""Add reports_to_id to tenant_memberships for staff organizational tree."""

from alembic import op
import sqlalchemy as sa

revision = "i1c6e3f20a43"
down_revision = "h9b5d2e10f32"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "tenant_memberships",
        sa.Column(
            "reports_to_id",
            sa.Uuid(),
            sa.ForeignKey("tenant_memberships.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_tenant_memberships_reports_to_id", "tenant_memberships", ["reports_to_id"])


def downgrade() -> None:
    op.drop_index("ix_tenant_memberships_reports_to_id", table_name="tenant_memberships")
    op.drop_column("tenant_memberships", "reports_to_id")
