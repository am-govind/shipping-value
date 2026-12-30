"""Add lead tracking fields and sales_call_logs table."""

from alembic import op
import sqlalchemy as sa

revision = "h9b5d2e10f32"
down_revision = "g8a4c1d90e21"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sales_leads", sa.Column("alt_phone", sa.String(40), nullable=True))
    op.add_column("sales_leads", sa.Column("primary_source", sa.String(40), nullable=False, server_default="manual"))
    op.add_column("sales_leads", sa.Column("priority", sa.String(20), nullable=False, server_default="low"))
    op.add_column("sales_leads", sa.Column("secondary_staff_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True))
    op.add_column("sales_leads", sa.Column("city", sa.String(120), nullable=True))
    op.add_column("sales_leads", sa.Column("budget", sa.String(120), nullable=True))
    op.add_column("sales_leads", sa.Column("listing_type", sa.String(24), nullable=True))
    op.add_column("sales_leads", sa.Column("construction_status", sa.String(32), nullable=True))
    op.add_column("sales_leads", sa.Column("property_type", sa.String(40), nullable=True))
    op.add_column("sales_leads", sa.Column("bhk_config", sa.String(40), nullable=True))
    op.add_column("sales_leads", sa.Column("tags", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("sales_leads", sa.Column("pinned_fields", sa.JSON(), nullable=False, server_default='["stage","budget","project","city"]'))
    op.add_column("sales_leads", sa.Column("is_starred", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("sales_leads", sa.Column("is_walk_in", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("sales_leads", sa.Column("latest_remark", sa.String(400), nullable=True))
    op.create_index("ix_sales_leads_priority", "sales_leads", ["priority"])

    op.create_table(
        "sales_call_logs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("branch_id", sa.Uuid(), sa.ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("lead_id", sa.Uuid(), sa.ForeignKey("sales_leads.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("staff_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("lead_name", sa.String(200), nullable=True),
        sa.Column("phone", sa.String(40), nullable=False, index=True),
        sa.Column("direction", sa.String(20), nullable=False, server_default="outgoing"),
        sa.Column("status", sa.String(24), nullable=False, server_default="dialed", index=True),
        sa.Column("duration_sec", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False, index=True),
        sa.Column("before_stage", sa.String(40), nullable=True),
        sa.Column("after_stage", sa.String(40), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
    )
    op.create_index("ix_sales_call_logs_tenant_occurred", "sales_call_logs", ["tenant_id", "occurred_at"])


def downgrade() -> None:
    op.drop_index("ix_sales_call_logs_tenant_occurred", table_name="sales_call_logs")
    op.drop_table("sales_call_logs")
    op.drop_index("ix_sales_leads_priority", table_name="sales_leads")
    for col in (
        "latest_remark", "is_walk_in", "is_starred", "pinned_fields", "tags",
        "bhk_config", "property_type", "construction_status", "listing_type",
        "budget", "city", "secondary_staff_id", "priority", "primary_source", "alt_phone",
    ):
        op.drop_column("sales_leads", col)
