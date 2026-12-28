"""Allow payment milestones to target a unit or buyer."""

from alembic import op
import sqlalchemy as sa


revision = "b7c9e11a4f20"
down_revision = "4d7e2bc90a61"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "project_payment_milestones",
        sa.Column("unit_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "project_payment_milestones",
        sa.Column("lead_id", sa.Uuid(), nullable=True),
    )
    op.create_index("ix_project_payment_milestones_unit_id", "project_payment_milestones", ["unit_id"])
    op.create_index("ix_project_payment_milestones_lead_id", "project_payment_milestones", ["lead_id"])
    op.create_foreign_key(
        "fk_project_payment_milestones_unit_id_sales_units",
        "project_payment_milestones",
        "sales_units",
        ["unit_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_foreign_key(
        "fk_project_payment_milestones_lead_id_sales_leads",
        "project_payment_milestones",
        "sales_leads",
        ["lead_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(
        "ck_payment_milestone_single_scope_target",
        "project_payment_milestones",
        "unit_id IS NULL OR lead_id IS NULL",
    )


def downgrade() -> None:
    op.drop_constraint("ck_payment_milestone_single_scope_target", "project_payment_milestones", type_="check")
    op.drop_constraint("fk_project_payment_milestones_lead_id_sales_leads", "project_payment_milestones", type_="foreignkey")
    op.drop_constraint("fk_project_payment_milestones_unit_id_sales_units", "project_payment_milestones", type_="foreignkey")
    op.drop_index("ix_project_payment_milestones_lead_id", table_name="project_payment_milestones")
    op.drop_index("ix_project_payment_milestones_unit_id", table_name="project_payment_milestones")
    op.drop_column("project_payment_milestones", "lead_id")
    op.drop_column("project_payment_milestones", "unit_id")
