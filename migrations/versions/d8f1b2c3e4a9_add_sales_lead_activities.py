"""add sales_lead_activities

Revision ID: d8f1b2c3e4a9
Revises: c2d5e9f1a4b8
Create Date: 2026-12-20 13:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d8f1b2c3e4a9"
down_revision: Union[str, None] = "c2d5e9f1a4b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "sales_lead_activities",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("branch_id", sa.Uuid(), nullable=True),
        sa.Column("lead_id", sa.Uuid(), nullable=False),
        sa.Column("activity_type", sa.String(length=30), nullable=False, server_default="call"),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("outcome", sa.String(length=40), nullable=True),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("next_follow_up_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status_after", sa.String(length=30), nullable=True),
        sa.Column("created_by_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.ForeignKeyConstraint(["branch_id"], ["branches.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_sales_lead_activities_tenant_id", "sales_lead_activities", ["tenant_id"])
    op.create_index("ix_sales_lead_activities_branch_id", "sales_lead_activities", ["branch_id"])
    op.create_index("ix_sales_lead_activities_lead_id", "sales_lead_activities", ["lead_id"])
    op.create_index("ix_sales_lead_activities_occurred_at", "sales_lead_activities", ["occurred_at"])


def downgrade() -> None:
    op.drop_index("ix_sales_lead_activities_occurred_at", table_name="sales_lead_activities")
    op.drop_index("ix_sales_lead_activities_lead_id", table_name="sales_lead_activities")
    op.drop_index("ix_sales_lead_activities_branch_id", table_name="sales_lead_activities")
    op.drop_index("ix_sales_lead_activities_tenant_id", table_name="sales_lead_activities")
    op.drop_table("sales_lead_activities")
