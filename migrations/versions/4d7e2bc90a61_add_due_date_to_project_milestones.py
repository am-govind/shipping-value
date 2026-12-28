"""Add planned due dates to project billing milestones."""

from alembic import op
import sqlalchemy as sa


revision = "4d7e2bc90a61"
down_revision = "e7c92d4f1b05"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "project_payment_milestones",
        sa.Column("due_date", sa.Date(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("project_payment_milestones", "due_date")
