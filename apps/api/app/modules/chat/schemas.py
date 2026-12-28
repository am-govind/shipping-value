import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.core.schemas import ORMModel


class DirectRoomIn(BaseModel):
    user_id: uuid.UUID


class DealRoomIn(BaseModel):
    deal_id: uuid.UUID


class GroupRoomIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    member_ids: list[uuid.UUID] = Field(min_length=1)
    branch_id: uuid.UUID | None = None
    deal_id: uuid.UUID | None = None


class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)


class DirectoryUserOut(BaseModel):
    id: uuid.UUID
    display_name: str | None
    email: str | None
    title: str | None
    branch_id: uuid.UUID | None
    branch_name: str | None
    role_names: list[str]
    is_online: bool


class RoomMemberOut(BaseModel):
    user_id: uuid.UUID
    display_name: str | None
    email: str | None
    title: str | None
    last_read_at: datetime | None
    is_online: bool


class AttachmentOut(ORMModel):
    id: uuid.UUID
    filename: str
    content_type: str
    size_bytes: int
    created_at: datetime


class MessageOut(ORMModel):
    id: uuid.UUID
    room_id: uuid.UUID
    sender_id: uuid.UUID
    sender_name: str | None = None
    sender_email: str | None = None
    message_kind: str = "text"
    body: str
    attachments: list[AttachmentOut] = []
    created_at: datetime


class RoomOut(BaseModel):
    id: uuid.UUID
    kind: str
    name: str | None
    branch_id: uuid.UUID | None
    deal_id: uuid.UUID | None
    last_message_text: str | None
    last_message_at: datetime | None
    last_sender_name: str | None
    unread_count: int
    members: list[RoomMemberOut]


class WsTicketOut(BaseModel):
    ticket: str
    expires_in_seconds: int
