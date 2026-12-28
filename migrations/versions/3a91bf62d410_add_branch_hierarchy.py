"""Add branch ownership and salesperson inventory assignments."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "3a91bf62d410"
down_revision = "8f34a1d2c901"
branch_tables = {
    "tenant_memberships", "tenant_invitations", "properties", "deals", "projects", "sales_units", "sales_leads",
    "inventory_reservations", "sales_bookings", "payments", "payment_milestones",
    "project_payment_milestones", "buyer_demand_notes", "buyer_payment_receipts", "site_records", "site_record_revisions", "brokers",
}


def upgrade() -> None:
    op.create_table(
        "branches",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("address", sa.Text()),
        sa.Column("phone", sa.String(40)),
        sa.Column("email", sa.String(320)),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.clock_timestamp()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.clock_timestamp()),
        sa.UniqueConstraint("tenant_id", "code", name="uq_branch_tenant_code"),
    )
    op.create_index("ix_branches_tenant_id", "branches", ["tenant_id"])
    for table in sorted(branch_tables):
        op.add_column(table, sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=True))
        op.create_foreign_key(f"fk_{table}_branch_id_branches", table, "branches", ["branch_id"], ["id"], ondelete="SET NULL")
        op.create_index(f"ix_{table}_branch_id", table, ["branch_id"])
    op.create_table(
        "salesperson_inventory_assignments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("branches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("salesperson_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("unit_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("sales_units.id", ondelete="CASCADE"), nullable=False),
        sa.Column("assigned_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.clock_timestamp()),
        sa.UniqueConstraint("salesperson_user_id", "unit_id", name="uq_salesperson_unit"),
    )
    for col in ("tenant_id", "branch_id", "salesperson_user_id", "unit_id"):
        op.create_index(f"ix_salesperson_inventory_assignments_{col}", "salesperson_inventory_assignments", [col])


def downgrade() -> None:
    op.drop_table("salesperson_inventory_assignments")
    for table in sorted(branch_tables, reverse=True):
        op.drop_index(f"ix_{table}_branch_id", table_name=table)
        op.drop_constraint(f"fk_{table}_branch_id_branches", table, type_="foreignkey")
        op.drop_column(table, "branch_id")
    op.drop_index("ix_branches_tenant_id", table_name="branches")
    op.drop_table("branches")
