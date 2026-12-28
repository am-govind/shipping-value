"""Add broker portal user link, broker_commissions table, and channel_partner role.

Revision ID: a1c4e8f93d12
Revises: f6b9d3a72c41
Create Date: 2026-11-29
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "a1c4e8f93d12"
down_revision = "f6b9d3a72c41"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("brokers", sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_index("ix_brokers_user_id", "brokers", ["user_id"])
    op.create_foreign_key("fk_brokers_user_id", "brokers", "users", ["user_id"], ["id"], ondelete="SET NULL")
    op.create_unique_constraint("uq_broker_tenant_user", "brokers", ["tenant_id", "user_id"])

    op.create_table(
        "broker_commissions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("broker_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("brokers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("booking_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("sales_bookings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("unit_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("sales_units.id", ondelete="CASCADE"), nullable=False),
        sa.Column("lead_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("sales_leads.id", ondelete="CASCADE"), nullable=False),
        sa.Column("base_amount", sa.Numeric(16, 2), nullable=False),
        sa.Column("commission_percent", sa.Numeric(6, 2), nullable=False),
        sa.Column("commission_amount", sa.Numeric(16, 2), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("payout_reference", sa.String(120), nullable=True),
        sa.Column("approved_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paid_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("booking_id", name="uq_broker_commission_booking"),
    )
    op.create_index("ix_broker_commissions_tenant_id", "broker_commissions", ["tenant_id"])
    op.create_index("ix_broker_commissions_broker_id", "broker_commissions", ["broker_id"])
    op.create_index("ix_broker_commissions_status", "broker_commissions", ["status"])

    # Provision channel_partner built-in role + partner.portal for all existing tenants
    op.execute(
        sa.text(
            """
            INSERT INTO roles (id, tenant_id, key, name, description, is_builtin, created_at, updated_at)
            SELECT gen_random_uuid(), t.id, 'channel_partner', 'Channel Partner (External Broker)',
                   'External channel partner portal; submit attributed leads, browse available units, and track commission payouts.',
                   true, now(), now()
            FROM tenants t
            WHERE NOT EXISTS (
                SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.key = 'channel_partner'
            )
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO role_permissions (role_id, permission)
            SELECT r.id, 'partner.portal'
            FROM roles r
            WHERE r.is_builtin = true AND r.key = 'channel_partner'
              AND NOT EXISTS (
                  SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission = 'partner.portal'
              )
            """
        )
    )
    # Grant partner.manage to existing tenant_admin, broker, accounts, management roles
    op.execute(
        sa.text(
            """
            INSERT INTO role_permissions (role_id, permission)
            SELECT r.id, 'partner.manage'
            FROM roles r
            WHERE r.is_builtin = true AND r.key IN ('tenant_admin', 'broker', 'accounts', 'management')
              AND NOT EXISTS (
                  SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission = 'partner.manage'
              )
            """
        )
    )
    # Grant partner.portal to tenant_admin
    op.execute(
        sa.text(
            """
            INSERT INTO role_permissions (role_id, permission)
            SELECT r.id, 'partner.portal'
            FROM roles r
            WHERE r.is_builtin = true AND r.key = 'tenant_admin'
              AND NOT EXISTS (
                  SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission = 'partner.portal'
              )
            """
        )
    )


def downgrade() -> None:
    op.execute(sa.text("DELETE FROM role_permissions WHERE permission IN ('partner.portal', 'partner.manage')"))
    op.execute(sa.text("DELETE FROM roles WHERE is_builtin = true AND key = 'channel_partner'"))
    op.drop_table("broker_commissions")
    op.drop_constraint("uq_broker_tenant_user", "brokers", type_="unique")
    op.drop_constraint("fk_brokers_user_id", "brokers", type_="foreignkey")
    op.drop_index("ix_brokers_user_id", "brokers")
    op.drop_column("brokers", "user_id")
