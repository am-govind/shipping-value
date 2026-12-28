import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TenantScopedMixin, TimestampMixin


class ChatRoom(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "chat_rooms"
    __table_args__ = (
        UniqueConstraint("tenant_id", "direct_key", name="uq_chat_room_direct_key"),
    )

    kind: Mapped[str] = mapped_column(String(20), default="direct")  # direct | group | branch | deal
    name: Mapped[str | None] = mapped_column(String(200))
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    deal_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("deals.id", ondelete="SET NULL"), index=True)
    direct_key: Mapped[str | None] = mapped_column(String(80))
    created_by_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id"))


class ChatRoomMember(IdMixin, TenantScopedMixin, Base):
    __tablename__ = "chat_room_members"
    __table_args__ = (
        UniqueConstraint("room_id", "user_id", name="uq_chat_room_member"),
    )

    room_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("chat_rooms.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    last_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ChatMessage(IdMixin, TenantScopedMixin, Base):
    __tablename__ = "chat_messages"
    __table_args__ = (
        Index("ix_chat_messages_room_created", "tenant_id", "room_id", "created_at"),
    )

    room_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("chat_rooms.id", ondelete="CASCADE"), index=True)
    sender_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id"), index=True)
    message_kind: Mapped[str] = mapped_column(String(20), default="text")  # text | activity
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ChatAttachment(IdMixin, TenantScopedMixin, Base):
    __tablename__ = "chat_attachments"

    room_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("chat_rooms.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("chat_messages.id", ondelete="CASCADE"), index=True)
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(120))
    size_bytes: Mapped[int] = mapped_column(Integer)
    storage_key: Mapped[str] = mapped_column(String(500))
    sha256: Mapped[str] = mapped_column(String(64))
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
