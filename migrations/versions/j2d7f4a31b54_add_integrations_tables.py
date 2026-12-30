"""Add integration_connections and integration_logs tables."""

from alembic import op
import sqlalchemy as sa

revision = "j2d7f4a31b54"
down_revision = "i1c6e3f20a43"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "integration_connections",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("provider", sa.String(40), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="disconnected"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("credentials", sa.JSON(), nullable=False),
        sa.Column("webhook_secret", sa.String(120), nullable=False),
        sa.Column("default_branch_id", sa.Uuid(), sa.ForeignKey("branches.id", ondelete="SET NULL"), nullable=True),
        sa.Column("default_project_id", sa.Uuid(), sa.ForeignKey("projects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("default_assignee_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("leads_captured", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("tenant_id", "provider", name="uq_integration_tenant_provider"),
    )
    op.create_index("ix_integration_connections_tenant_id", "integration_connections", ["tenant_id"])
    op.create_index("ix_integration_connections_provider", "integration_connections", ["provider"])

    op.create_table(
        "integration_logs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("provider", sa.String(40), nullable=False),
        sa.Column("direction", sa.String(16), nullable=False, server_default="inbound"),
        sa.Column("status", sa.String(24), nullable=False, server_default="success"),
        sa.Column("lead_id", sa.Uuid(), sa.ForeignKey("sales_leads.id", ondelete="SET NULL"), nullable=True),
        sa.Column("external_id", sa.String(160), nullable=True),
        sa.Column("payload_preview", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_integration_logs_tenant_id", "integration_logs", ["tenant_id"])
    op.create_index(
        "ix_integration_logs_tenant_provider_created",
        "integration_logs",
        ["tenant_id", "provider", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_integration_logs_tenant_provider_created", table_name="integration_logs")
    op.drop_index("ix_integration_logs_tenant_id", table_name="integration_logs")
    op.drop_table("integration_logs")
    op.drop_index("ix_integration_connections_provider", table_name="integration_connections")
    op.drop_index("ix_integration_connections_tenant_id", table_name="integration_connections")
    op.drop_table("integration_connections")
