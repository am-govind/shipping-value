"""add project sales, reservation and billing modules

Revision ID: 8f34a1d2c901
Revises: c5b3143bbb38
"""
import uuid
from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa

revision = "8f34a1d2c901"
down_revision = "c5b3143bbb38"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "projects",
        sa.Column("code", sa.String(32), nullable=False), sa.Column("name", sa.String(200), nullable=False),
        sa.Column("source_deal_id", sa.Uuid(), nullable=True), sa.Column("property_id", sa.Uuid(), nullable=True),
        sa.Column("rera_number", sa.String(80), nullable=True), sa.Column("project_type", sa.String(40), nullable=False),
        sa.Column("status", sa.String(30), nullable=False), sa.Column("address", sa.Text(), nullable=True),
        sa.Column("tenant_id", sa.Uuid(), nullable=False), sa.Column("created_by_id", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False), sa.ForeignKeyConstraint(["source_deal_id"], ["deals.id"]),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"]), sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]), sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("source_deal_id"), sa.UniqueConstraint("tenant_id", "code", name="uq_project_tenant_code"),
    )
    op.create_index("ix_projects_tenant_id", "projects", ["tenant_id"])
    op.create_index("ix_projects_status", "projects", ["status"])
    op.create_index("ix_projects_property_id", "projects", ["property_id"])
    op.create_table(
        "brokers",
        sa.Column("name", sa.String(200), nullable=False), sa.Column("email", sa.String(320), nullable=True),
        sa.Column("phone", sa.String(40), nullable=True), sa.Column("rera_number", sa.String(100), nullable=True),
        sa.Column("commission_percent", sa.Numeric(18, 2), nullable=False), sa.Column("referral_code", sa.String(40), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False), sa.Column("bank_details", sa.JSON(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False), sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]), sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("tenant_id", "referral_code", name="uq_broker_referral_code"),
    )
    op.create_index("ix_brokers_tenant_id", "brokers", ["tenant_id"])
    op.create_index("ix_brokers_email", "brokers", ["email"])
    op.create_table(
        "sales_units",
        sa.Column("project_id", sa.Uuid(), nullable=False), sa.Column("unit_number", sa.String(40), nullable=False),
        sa.Column("unit_type", sa.String(40), nullable=False), sa.Column("area_sqft", sa.Numeric(20, 6), nullable=False),
        sa.Column("base_price", sa.Numeric(18, 2), nullable=False), sa.Column("plc_charges", sa.Numeric(18, 2), nullable=False),
        sa.Column("status", sa.String(20), nullable=False), sa.Column("lock_version", sa.Integer(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False), sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"), sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.PrimaryKeyConstraint("id"), sa.UniqueConstraint("project_id", "unit_number", name="uq_sales_unit_project_number"),
    )
    op.create_index("ix_sales_units_tenant_id", "sales_units", ["tenant_id"])
    op.create_index("ix_sales_units_project_id", "sales_units", ["project_id"])
    op.create_index("ix_sales_units_status", "sales_units", ["status"])
    op.create_table(
        "sales_leads",
        sa.Column("name", sa.String(200), nullable=False), sa.Column("email", sa.String(320), nullable=True),
        sa.Column("phone", sa.String(40), nullable=True), sa.Column("source", sa.String(40), nullable=False),
        sa.Column("status", sa.String(30), nullable=False), sa.Column("broker_id", sa.Uuid(), nullable=True),
        sa.Column("assigned_to_id", sa.Uuid(), nullable=True), sa.Column("project_id", sa.Uuid(), nullable=True),
        sa.Column("attribution_expires_at", sa.DateTime(timezone=True), nullable=True), sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("tenant_id", sa.Uuid(), nullable=False), sa.Column("created_by_id", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False), sa.ForeignKeyConstraint(["broker_id"], ["brokers.id"]),
        sa.ForeignKeyConstraint(["assigned_to_id"], ["users.id"]), sa.ForeignKeyConstraint(["project_id"], ["projects.id"]),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]), sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_sales_leads_tenant_id", "sales_leads", ["tenant_id"])
    op.create_index("ix_sales_leads_email", "sales_leads", ["email"])
    op.create_index("ix_sales_leads_phone", "sales_leads", ["phone"])
    op.create_index("ix_sales_leads_status", "sales_leads", ["status"])
    op.create_index("ix_sales_leads_broker_id", "sales_leads", ["broker_id"])
    op.create_index("ix_sales_leads_assigned_to_id", "sales_leads", ["assigned_to_id"])
    op.create_index("ix_sales_leads_project_id", "sales_leads", ["project_id"])
    op.create_table(
        "inventory_reservations",
        sa.Column("unit_id", sa.Uuid(), nullable=False), sa.Column("lead_id", sa.Uuid(), nullable=False),
        sa.Column("broker_id", sa.Uuid(), nullable=True), sa.Column("reserved_by_id", sa.Uuid(), nullable=False),
        sa.Column("token_amount", sa.Numeric(18, 2), nullable=False), sa.Column("receipt_reference", sa.String(100), nullable=False),
        sa.Column("status", sa.String(20), nullable=False), sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_by_id", sa.Uuid(), nullable=True), sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("tenant_id", sa.Uuid(), nullable=False), sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["unit_id"], ["sales_units.id"], ondelete="CASCADE"), sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"]),
        sa.ForeignKeyConstraint(["broker_id"], ["brokers.id"]), sa.ForeignKeyConstraint(["reserved_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["reviewed_by_id"], ["users.id"]), sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    for name, columns in [("tenant_id", ["tenant_id"]), ("unit_id", ["unit_id"]), ("lead_id", ["lead_id"]), ("status", ["status"]), ("expires_at", ["expires_at"])]:
        op.create_index(f"ix_inventory_reservations_{name}", "inventory_reservations", columns)
    op.create_index("ix_inventory_reservations_broker_id", "inventory_reservations", ["broker_id"])
    op.create_index("ix_inventory_reservations_reviewed_by_id", "inventory_reservations", ["reviewed_by_id"])
    op.create_table(
        "sales_bookings",
        sa.Column("reservation_id", sa.Uuid(), nullable=False), sa.Column("unit_id", sa.Uuid(), nullable=False),
        sa.Column("lead_id", sa.Uuid(), nullable=False), sa.Column("status", sa.String(20), nullable=False),
        sa.Column("booked_at", sa.DateTime(timezone=True), nullable=False), sa.Column("agreement_reference", sa.String(100), nullable=True),
        sa.Column("tenant_id", sa.Uuid(), nullable=False), sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["reservation_id"], ["inventory_reservations.id"]), sa.ForeignKeyConstraint(["unit_id"], ["sales_units.id"]),
        sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"]), sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.PrimaryKeyConstraint("id"), sa.UniqueConstraint("reservation_id", name="uq_booking_reservation"),
    )
    op.create_index("ix_sales_bookings_tenant_id", "sales_bookings", ["tenant_id"])
    op.create_index("ix_sales_bookings_unit_id", "sales_bookings", ["unit_id"])
    op.create_index("ix_sales_bookings_lead_id", "sales_bookings", ["lead_id"])
    op.create_index("ix_sales_bookings_status", "sales_bookings", ["status"])
    op.create_table(
        "project_payment_milestones",
        sa.Column("project_id", sa.Uuid(), nullable=False), sa.Column("key", sa.String(40), nullable=False),
        sa.Column("name", sa.String(120), nullable=False), sa.Column("percentage", sa.Numeric(18, 2), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False), sa.Column("trigger", sa.String(30), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True), sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"), sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.PrimaryKeyConstraint("id"), sa.UniqueConstraint("project_id", "key", name="uq_payment_milestone_project_key"),
    )
    op.create_index("ix_project_payment_milestones_tenant_id", "project_payment_milestones", ["tenant_id"])
    op.create_index("ix_project_payment_milestones_project_id", "project_payment_milestones", ["project_id"])
    op.create_table(
        "buyer_demand_notes",
        sa.Column("booking_id", sa.Uuid(), nullable=False), sa.Column("milestone_key", sa.String(40), nullable=False),
        sa.Column("description", sa.String(200), nullable=False), sa.Column("principal_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("tax_amount", sa.Numeric(18, 2), nullable=False), sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(20), nullable=False), sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["booking_id"], ["sales_bookings.id"], ondelete="CASCADE"), sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.PrimaryKeyConstraint("id"), sa.UniqueConstraint("booking_id", "milestone_key", name="uq_demand_booking_milestone"),
    )
    op.create_index("ix_buyer_demand_notes_tenant_id", "buyer_demand_notes", ["tenant_id"])
    op.create_index("ix_buyer_demand_notes_booking_id", "buyer_demand_notes", ["booking_id"])
    op.create_index("ix_buyer_demand_notes_status", "buyer_demand_notes", ["status"])
    op.create_table(
        "buyer_payment_receipts",
        sa.Column("demand_note_id", sa.Uuid(), nullable=False), sa.Column("amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=False), sa.Column("mode", sa.String(30), nullable=False),
        sa.Column("reference", sa.String(120), nullable=False), sa.Column("status", sa.String(20), nullable=False),
        sa.Column("reviewed_by_id", sa.Uuid(), nullable=True), sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_note", sa.Text(), nullable=True), sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("created_by_id", sa.Uuid(), nullable=True), sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["demand_note_id"], ["buyer_demand_notes.id"]), sa.ForeignKeyConstraint(["reviewed_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]), sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_buyer_payment_receipts_tenant_id", "buyer_payment_receipts", ["tenant_id"])
    op.create_index("ix_buyer_payment_receipts_demand_note_id", "buyer_payment_receipts", ["demand_note_id"])
    op.create_index("ix_buyer_payment_receipts_status", "buyer_payment_receipts", ["status"])
    op.create_index("ix_buyer_payment_receipts_reviewed_by_id", "buyer_payment_receipts", ["reviewed_by_id"])
    if op.get_bind().dialect.name == "postgresql":
        for table in ("projects", "sales_units", "brokers", "sales_leads", "inventory_reservations", "sales_bookings", "project_payment_milestones", "buyer_demand_notes", "buyer_payment_receipts"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(
                f"CREATE POLICY tenant_isolation ON {table} "
                "USING (tenant_id = current_setting('app.tenant_id', true)::uuid) "
                "WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid)"
            )
    _seed_sales_permissions()


def _seed_sales_permissions() -> None:
    """Upgrade existing tenant built-ins so the newly added workflows are accessible."""
    bind = op.get_bind()
    roles = sa.Table("roles", sa.MetaData(), autoload_with=bind)
    role_permissions = sa.Table("role_permissions", sa.MetaData(), autoload_with=bind)
    grants = {
        "tenant_admin": ("sales.read", "sales.write", "sales.approve", "billing.write"),
        "management": ("sales.read", "sales.approve", "billing.write"),
        "acquisition": ("sales.read", "sales.write"),
        "finance": ("sales.read", "sales.write", "sales.approve", "billing.write"),
        "sales": ("sales.read", "sales.write", "inventory.read", "site_visit.write"),
    }
    tenant_ids = bind.execute(sa.select(roles.c.tenant_id).distinct()).scalars().all()
    for tenant_id in tenant_ids:
        for key, permissions in grants.items():
            role = bind.execute(sa.select(roles).where(roles.c.tenant_id == tenant_id, roles.c.key == key)).mappings().first()
            if role is None and key == "sales":
                role_id = uuid.uuid4()
                now = datetime.now(timezone.utc)
                bind.execute(sa.insert(roles).values(
                    id=role_id, tenant_id=tenant_id, key="sales", name="Sales", description=None,
                    is_builtin=True, created_at=now, updated_at=now,
                ))
            elif role is None:
                continue
            else:
                role_id = role["id"]
            for permission in permissions:
                exists = bind.execute(sa.select(role_permissions.c.role_id).where(
                    role_permissions.c.role_id == role_id, role_permissions.c.permission == permission,
                )).first()
                if not exists:
                    bind.execute(sa.insert(role_permissions).values(role_id=role_id, permission=permission))


def downgrade() -> None:
    for table in ("buyer_payment_receipts", "buyer_demand_notes", "project_payment_milestones", "sales_bookings", "inventory_reservations", "sales_leads", "sales_units", "brokers", "projects"):
        op.drop_table(table)
