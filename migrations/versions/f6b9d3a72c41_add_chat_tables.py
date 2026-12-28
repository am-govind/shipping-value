"""Add organization chat rooms, members, messages, and chat permissions.

Revision ID: f6b9d3a72c41
Revises: e5a8c2f61b35
Create Date: 2026-11-28
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "f6b9d3a72c41"
down_revision = "e5a8c2f61b35"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "chat_rooms",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False, server_default="direct"),
        sa.Column("name", sa.String(200), nullable=True),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("branches.id", ondelete="SET NULL"), nullable=True),
        sa.Column("deal_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("deals.id", ondelete="SET NULL"), nullable=True),
        sa.Column("direct_key", sa.String(80), nullable=True),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("tenant_id", "direct_key", name="uq_chat_room_direct_key"),
    )
    op.create_index("ix_chat_rooms_tenant_id", "chat_rooms", ["tenant_id"])
    op.create_index("ix_chat_rooms_branch_id", "chat_rooms", ["branch_id"])
    op.create_index("ix_chat_rooms_deal_id", "chat_rooms", ["deal_id"])

    op.create_table(
        "chat_room_members",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("room_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("chat_rooms.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("last_read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("room_id", "user_id", name="uq_chat_room_member"),
    )
    op.create_index("ix_chat_room_members_tenant_id", "chat_room_members", ["tenant_id"])
    op.create_index("ix_chat_room_members_room_id", "chat_room_members", ["room_id"])
    op.create_index("ix_chat_room_members_user_id", "chat_room_members", ["user_id"])

    op.create_table(
        "chat_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("room_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("chat_rooms.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sender_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_chat_messages_room_created", "chat_messages", ["tenant_id", "room_id", "created_at"])
    op.create_index("ix_chat_messages_sender_id", "chat_messages", ["sender_id"])

    # Grant chat.read & chat.write to all existing built-in roles.
    for perm in ("chat.read", "chat.write"):
        op.execute(
            sa.text(
                f"""
                INSERT INTO role_permissions (role_id, permission)
                SELECT r.id, '{perm}'
                FROM roles r
                WHERE r.is_builtin = true
                  AND NOT EXISTS (
                      SELECT 1 FROM role_permissions rp
                      WHERE rp.role_id = r.id AND rp.permission = '{perm}'
                  )
                """
            )
        )


def downgrade() -> None:
    op.execute(sa.text("DELETE FROM role_permissions WHERE permission IN ('chat.read', 'chat.write')"))
    op.drop_table("chat_messages")
    op.drop_table("chat_room_members")
    op.drop_table("chat_rooms")
