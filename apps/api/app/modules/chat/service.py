"""Organization chat business logic with strict tenant isolation."""

from __future__ import annotations

import re
import uuid
from datetime import datetime

from fastapi import UploadFile
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import DomainError, Forbidden, NotFound, ValidationFailed
from app.core.storage import ObjectStorage, build_key, get_storage
from app.modules.branches.models import Branch
from app.modules.chat.models import ChatAttachment, ChatMessage, ChatRoom, ChatRoomMember
from app.modules.chat.ws import hub
from app.modules.deals.models import Deal, DealAssignment
from app.modules.identity.models import MembershipRole, Role, TenantMembership, User
from app.modules.notifications.service import notify

ALLOWED_CHAT_MIME_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
}

MENTION_RE = re.compile(r"@([A-Za-z0-9._+-]+(?:@[A-Za-z0-9.-]+)?)")


def list_directory(db: Session, ctx: RequestContext) -> list[dict]:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()

    memberships = db.scalars(
        select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_id,
            TenantMembership.is_active.is_(True),
        )
    ).all()
    user_ids = [m.user_id for m in memberships if m.user_id != ctx.user_id]
    if not user_ids:
        return []

    users = {
        u.id: u
        for u in db.scalars(
            select(User).where(
                User.id.in_(user_ids),
                User.is_active.is_(True),
                User.is_system_admin.is_(False),
            )
        ).all()
    }
    branches = {
        b.id: b.name
        for b in db.scalars(select(Branch).where(Branch.tenant_id == tenant_id)).all()
    }
    membership_ids = [m.id for m in memberships if m.user_id in users]
    role_rows = (
        db.execute(
            select(TenantMembership.user_id, Role.name)
            .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
            .join(Role, Role.id == MembershipRole.role_id)
            .where(TenantMembership.id.in_(membership_ids))
        ).all()
        if membership_ids
        else []
    )
    roles_by_user: dict[uuid.UUID, list[str]] = {}
    for uid, rname in role_rows:
        roles_by_user.setdefault(uid, []).append(rname)

    online_ids = hub.online_user_ids(tenant_id)
    result = []
    for m in memberships:
        u = users.get(m.user_id)
        if not u:
            continue
        result.append(
            {
                "id": u.id,
                "display_name": u.display_name,
                "email": u.email,
                "title": m.title,
                "branch_id": m.branch_id,
                "branch_name": branches.get(m.branch_id) if m.branch_id else None,
                "role_names": roles_by_user.get(u.id, []),
                "is_online": str(u.id) in online_ids,
            }
        )
    result.sort(key=lambda item: (item["display_name"] or item["email"] or "").lower())
    return result


def _ensure_tenant_member(db: Session, tenant_id: uuid.UUID, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None or not user.is_active or user.is_system_admin:
        raise NotFound("User not found in organization")
    membership = db.scalar(
        select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_id,
            TenantMembership.user_id == user_id,
            TenantMembership.is_active.is_(True),
        )
    )
    if membership is None:
        raise Forbidden("User is not an active member of this organization")
    return user


def _serialize_rooms(db: Session, tenant_id: uuid.UUID, viewer_id: uuid.UUID, rooms: list[ChatRoom]) -> list[dict]:
    if not rooms:
        return []
    room_ids = [r.id for r in rooms]

    member_rows = db.scalars(
        select(ChatRoomMember).where(
            ChatRoomMember.tenant_id == tenant_id,
            ChatRoomMember.room_id.in_(room_ids),
        )
    ).all()
    member_user_ids = list({m.user_id for m in member_rows})
    users = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(member_user_ids))).all()}
        if member_user_ids
        else {}
    )
    titles = {
        tm.user_id: tm.title
        for tm in db.scalars(
            select(TenantMembership).where(
                TenantMembership.tenant_id == tenant_id,
                TenantMembership.user_id.in_(member_user_ids),
            )
        ).all()
    } if member_user_ids else {}

    online_ids = hub.online_user_ids(tenant_id)
    members_by_room: dict[uuid.UUID, list[dict]] = {rid: [] for rid in room_ids}
    viewer_read_at: dict[uuid.UUID, datetime | None] = {}
    for m in member_rows:
        if m.user_id == viewer_id:
            viewer_read_at[m.room_id] = m.last_read_at
        u = users.get(m.user_id)
        if not u:
            continue
        members_by_room[m.room_id].append(
            {
                "user_id": u.id,
                "display_name": u.display_name,
                "email": u.email,
                "title": titles.get(u.id),
                "last_read_at": m.last_read_at,
                "is_online": str(u.id) in online_ids,
            }
        )

    out = []
    for r in rooms:
        last_msg = db.scalar(
            select(ChatMessage)
            .where(ChatMessage.tenant_id == tenant_id, ChatMessage.room_id == r.id)
            .order_by(ChatMessage.created_at.desc())
            .limit(1)
        )
        read_at = viewer_read_at.get(r.id)
        unread_q = select(func.count(ChatMessage.id)).where(
            ChatMessage.tenant_id == tenant_id,
            ChatMessage.room_id == r.id,
            ChatMessage.sender_id != viewer_id,
        )
        if read_at is not None:
            unread_q = unread_q.where(ChatMessage.created_at > read_at)
        unread_count = int(db.scalar(unread_q) or 0)

        last_sender = users.get(last_msg.sender_id) if last_msg else None
        out.append(
            {
                "id": r.id,
                "kind": r.kind,
                "name": r.name,
                "branch_id": r.branch_id,
                "deal_id": r.deal_id,
                "last_message_text": last_msg.body if last_msg else None,
                "last_message_at": last_msg.created_at if last_msg else r.created_at,
                "last_sender_name": (last_sender.display_name or last_sender.email) if last_sender else None,
                "unread_count": unread_count,
                "members": members_by_room.get(r.id, []),
            }
        )

    out.sort(key=lambda item: item["last_message_at"], reverse=True)
    return out


def _ensure_member_row(db: Session, tenant_id: uuid.UUID, room_id: uuid.UUID, user_id: uuid.UUID, mark_read: bool = False) -> None:
    exists = db.scalar(
        select(ChatRoomMember.id).where(
            ChatRoomMember.tenant_id == tenant_id,
            ChatRoomMember.room_id == room_id,
            ChatRoomMember.user_id == user_id,
        )
    )
    if exists is None:
        now = utcnow()
        db.add(
            ChatRoomMember(
                tenant_id=tenant_id,
                room_id=room_id,
                user_id=user_id,
                last_read_at=now if mark_read else None,
                joined_at=now,
            )
        )


def _ensure_default_channels(db: Session, ctx: RequestContext, tenant_id: uuid.UUID) -> None:
    """Idempotently ensure #General and (if scoped) #<Branch> channels exist and include the viewer."""
    existing = db.execute(
        select(ChatRoom.kind, ChatRoom.name, ChatRoom.branch_id)
        .join(ChatRoomMember, ChatRoomMember.room_id == ChatRoom.id)
        .where(
            ChatRoom.tenant_id == tenant_id,
            ChatRoomMember.tenant_id == tenant_id,
            ChatRoomMember.user_id == ctx.user_id,
        )
    ).all()
    has_general = any(kind == "group" and name == "General" for kind, name, _ in existing)
    has_branch = ctx.branch_id is None or any(kind == "branch" and bid == ctx.branch_id for kind, _, bid in existing)
    if has_general and has_branch:
        return

    general = db.scalar(
        select(ChatRoom).where(
            ChatRoom.tenant_id == tenant_id,
            ChatRoom.kind == "group",
            ChatRoom.name == "General",
            ChatRoom.branch_id.is_(None),
            ChatRoom.deal_id.is_(None),
        )
    )
    if general is None:
        general = ChatRoom(
            tenant_id=tenant_id,
            kind="group",
            name="General",
            created_by_id=ctx.user_id,
        )
        db.add(general)
        db.flush()
        active_uids = list(
            db.scalars(
                select(TenantMembership.user_id)
                .join(User, User.id == TenantMembership.user_id)
                .where(
                    TenantMembership.tenant_id == tenant_id,
                    TenantMembership.is_active.is_(True),
                    User.is_active.is_(True),
                    User.is_system_admin.is_(False),
                )
            ).all()
        )
        for uid in active_uids:
            _ensure_member_row(db, tenant_id, general.id, uid, mark_read=(uid == ctx.user_id))
    else:
        _ensure_member_row(db, tenant_id, general.id, ctx.user_id, mark_read=True)

    if ctx.branch_id:
        branch = db.get(Branch, ctx.branch_id)
        if branch is not None and branch.tenant_id == tenant_id:
            b_room = db.scalar(
                select(ChatRoom).where(
                    ChatRoom.tenant_id == tenant_id,
                    ChatRoom.kind == "branch",
                    ChatRoom.branch_id == branch.id,
                )
            )
            if b_room is None:
                b_room = ChatRoom(
                    tenant_id=tenant_id,
                    kind="branch",
                    name=branch.name,
                    branch_id=branch.id,
                    created_by_id=ctx.user_id,
                )
                db.add(b_room)
                db.flush()
                b_uids = list(
                    db.scalars(
                        select(TenantMembership.user_id)
                        .join(User, User.id == TenantMembership.user_id)
                        .where(
                            TenantMembership.tenant_id == tenant_id,
                            TenantMembership.branch_id == branch.id,
                            TenantMembership.is_active.is_(True),
                            User.is_active.is_(True),
                            User.is_system_admin.is_(False),
                        )
                    ).all()
                )
                for uid in set(b_uids) | {ctx.user_id}:
                    _ensure_member_row(db, tenant_id, b_room.id, uid, mark_read=(uid == ctx.user_id))
            else:
                _ensure_member_row(db, tenant_id, b_room.id, ctx.user_id, mark_read=True)
    db.flush()


def list_rooms(db: Session, ctx: RequestContext) -> list[dict]:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    _ensure_default_channels(db, ctx, tenant_id)
    room_ids = list(
        db.scalars(
            select(ChatRoomMember.room_id).where(
                ChatRoomMember.tenant_id == tenant_id,
                ChatRoomMember.user_id == ctx.user_id,
            )
        ).all()
    )
    if not room_ids:
        return []
    rooms = list(
        db.scalars(
            select(ChatRoom).where(
                ChatRoom.tenant_id == tenant_id,
                ChatRoom.id.in_(room_ids),
            )
        ).all()
    )
    return _serialize_rooms(db, tenant_id, ctx.user_id, rooms)


def get_or_create_direct_room(db: Session, ctx: RequestContext, target_user_id: uuid.UUID) -> dict:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    if target_user_id == ctx.user_id:
        raise DomainError("Cannot start a direct chat with yourself")
    _ensure_tenant_member(db, tenant_id, target_user_id)

    ids_sorted = sorted([str(ctx.user_id), str(target_user_id)])
    direct_key = f"{ids_sorted[0]}:{ids_sorted[1]}"

    room = db.scalar(
        select(ChatRoom).where(
            ChatRoom.tenant_id == tenant_id,
            ChatRoom.direct_key == direct_key,
        )
    )
    if room is None:
        now = utcnow()
        room = ChatRoom(
            tenant_id=tenant_id,
            kind="direct",
            name=None,
            direct_key=direct_key,
            created_by_id=ctx.user_id,
        )
        db.add(room)
        db.flush()
        db.add(
            ChatRoomMember(
                tenant_id=tenant_id,
                room_id=room.id,
                user_id=ctx.user_id,
                last_read_at=now,
                joined_at=now,
            )
        )
        db.add(
            ChatRoomMember(
                tenant_id=tenant_id,
                room_id=room.id,
                user_id=target_user_id,
                last_read_at=None,
                joined_at=now,
            )
        )
        db.flush()
        hub.publish_sync(
            tenant_id,
            [ctx.user_id, target_user_id],
            {"type": "room.created", "room_id": str(room.id)},
        )

    return _serialize_rooms(db, tenant_id, ctx.user_id, [room])[0]


def create_group_room(
    db: Session,
    ctx: RequestContext,
    name: str,
    member_ids: list[uuid.UUID],
    branch_id: uuid.UUID | None = None,
    deal_id: uuid.UUID | None = None,
) -> dict:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()

    unique_members = list({ctx.user_id, *member_ids})
    for uid in unique_members:
        if uid != ctx.user_id:
            _ensure_tenant_member(db, tenant_id, uid)

    kind = "deal" if deal_id else ("branch" if branch_id else "group")
    now = utcnow()
    room = ChatRoom(
        tenant_id=tenant_id,
        kind=kind,
        name=name.strip(),
        branch_id=branch_id,
        deal_id=deal_id,
        created_by_id=ctx.user_id,
    )
    db.add(room)
    db.flush()
    for uid in unique_members:
        db.add(
            ChatRoomMember(
                tenant_id=tenant_id,
                room_id=room.id,
                user_id=uid,
                last_read_at=now if uid == ctx.user_id else None,
                joined_at=now,
            )
        )
    db.flush()
    hub.publish_sync(
        tenant_id,
        unique_members,
        {"type": "room.created", "room_id": str(room.id)},
    )
    return _serialize_rooms(db, tenant_id, ctx.user_id, [room])[0]


def get_or_create_deal_room(db: Session, ctx: RequestContext, deal_id: uuid.UUID) -> dict:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()

    deal = db.get(Deal, deal_id)
    if deal is None or deal.tenant_id != tenant_id:
        raise NotFound("Deal not found")

    room = db.scalar(
        select(ChatRoom).where(
            ChatRoom.tenant_id == tenant_id,
            ChatRoom.kind == "deal",
            ChatRoom.deal_id == deal_id,
        )
    )
    assigned_uids = list(
        db.scalars(
            select(DealAssignment.user_id).where(DealAssignment.deal_id == deal_id)
        ).all()
    )
    if room is None:
        room = ChatRoom(
            tenant_id=tenant_id,
            kind="deal",
            name=f"{deal.code} · {deal.title}"[:200],
            deal_id=deal_id,
            created_by_id=ctx.user_id,
        )
        db.add(room)
        db.flush()
        for uid in set(assigned_uids) | {ctx.user_id}:
            _ensure_member_row(db, tenant_id, room.id, uid, mark_read=(uid == ctx.user_id))
        db.flush()
        hub.publish_sync(
            tenant_id,
            list(set(assigned_uids) | {ctx.user_id}),
            {"type": "room.created", "room_id": str(room.id)},
        )
    else:
        _ensure_member_row(db, tenant_id, room.id, ctx.user_id, mark_read=True)
        db.flush()

    return _serialize_rooms(db, tenant_id, ctx.user_id, [room])[0]


def require_room_member(db: Session, tenant_id: uuid.UUID, room_id: uuid.UUID, user_id: uuid.UUID) -> ChatRoom:
    room = db.get(ChatRoom, room_id)
    if room is None or room.tenant_id != tenant_id:
        raise NotFound("Chat room not found")
    member = db.scalar(
        select(ChatRoomMember).where(
            ChatRoomMember.tenant_id == tenant_id,
            ChatRoomMember.room_id == room_id,
            ChatRoomMember.user_id == user_id,
        )
    )
    if member is None:
        raise Forbidden("You are not a member of this chat room")
    return room


def list_messages(
    db: Session,
    ctx: RequestContext,
    room_id: uuid.UUID,
    limit: int = 80,
    before_id: uuid.UUID | None = None,
) -> list[dict]:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    require_room_member(db, tenant_id, room_id, ctx.user_id)

    stmt = select(ChatMessage).where(ChatMessage.tenant_id == tenant_id, ChatMessage.room_id == room_id)
    if before_id is not None:
        cursor = db.scalar(
            select(ChatMessage).where(
                ChatMessage.id == before_id,
                ChatMessage.tenant_id == tenant_id,
                ChatMessage.room_id == room_id,
            )
        )
        if cursor is None:
            raise NotFound("Cursor message not found")
        stmt = stmt.where(
            or_(
                ChatMessage.created_at < cursor.created_at,
                and_(ChatMessage.created_at == cursor.created_at, ChatMessage.id < cursor.id),
            )
        )

    msgs = list(
        db.scalars(
            stmt.order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc()).limit(min(max(limit, 1), 200))
        ).all()
    )
    msgs.reverse()

    sender_ids = list({m.sender_id for m in msgs})
    senders = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(sender_ids))).all()}
        if sender_ids
        else {}
    )
    msg_ids = [m.id for m in msgs]
    att_by_msg: dict[uuid.UUID, list[dict]] = {}
    if msg_ids:
        atts = db.scalars(
            select(ChatAttachment)
            .where(ChatAttachment.tenant_id == tenant_id, ChatAttachment.message_id.in_(msg_ids))
            .order_by(ChatAttachment.created_at)
        ).all()
        for a in atts:
            att_by_msg.setdefault(a.message_id, []).append(
                {
                    "id": a.id,
                    "filename": a.filename,
                    "content_type": a.content_type,
                    "size_bytes": a.size_bytes,
                    "created_at": a.created_at,
                }
            )

    return [
        {
            "id": m.id,
            "room_id": m.room_id,
            "sender_id": m.sender_id,
            "sender_name": senders[m.sender_id].display_name if m.sender_id in senders else None,
            "sender_email": senders[m.sender_id].email if m.sender_id in senders else None,
            "message_kind": m.message_kind or "text",
            "body": m.body,
            "attachments": att_by_msg.get(m.id, []),
            "created_at": m.created_at,
        }
        for m in msgs
    ]


def _notify_mentions(
    db: Session,
    *,
    tenant_id: uuid.UUID,
    room: ChatRoom,
    msg: ChatMessage,
    sender: User | None,
    body: str,
) -> None:
    tokens = {t.lower() for t in MENTION_RE.findall(body or "")}
    if not tokens:
        return

    members = db.scalars(
        select(User)
        .join(TenantMembership, TenantMembership.user_id == User.id)
        .where(
            TenantMembership.tenant_id == tenant_id,
            TenantMembership.is_active.is_(True),
            User.is_active.is_(True),
        )
    ).all()

    mentioned_ids: list[uuid.UUID] = []
    for u in members:
        if u.id == msg.sender_id:
            continue
        email = (u.email or "").lower()
        local_part = email.split("@")[0] if "@" in email else ""
        handle = re.sub(r"[^a-z0-9._-]+", "", (u.display_name or "").lower().replace(" ", "."))
        compact_name = re.sub(r"[^a-z0-9]+", "", (u.display_name or "").lower())
        if any(tok in {email, local_part, handle, compact_name} for tok in tokens if tok):
            mentioned_ids.append(u.id)

    if not mentioned_ids:
        return

    if room.kind != "direct":
        for uid in mentioned_ids:
            _ensure_member_row(db, tenant_id, room.id, uid, mark_read=False)

    sender_label = (sender.display_name or sender.email) if sender else "Someone"
    room_label = room.name or "a conversation"
    notify(
        db,
        tenant_id=tenant_id,
        user_ids=mentioned_ids,
        kind="chat.mention",
        title=f"{sender_label} mentioned you in {room_label}",
        body=body[:180],
        link=f"/messages?room={room.id}",
        entity_type="chat_message",
        entity_id=str(msg.id),
        push=True,
    )


def _publish_new_message(
    db: Session,
    *,
    tenant_id: uuid.UUID,
    room_id: uuid.UUID,
    msg: ChatMessage,
    sender: User | None,
    attachments: list[dict],
) -> dict:
    out = {
        "id": msg.id,
        "room_id": msg.room_id,
        "sender_id": msg.sender_id,
        "sender_name": sender.display_name if sender else None,
        "sender_email": sender.email if sender else None,
        "message_kind": msg.message_kind or "text",
        "body": msg.body,
        "attachments": attachments,
        "created_at": msg.created_at,
    }
    member_ids = list(
        db.scalars(
            select(ChatRoomMember.user_id).where(
                ChatRoomMember.tenant_id == tenant_id,
                ChatRoomMember.room_id == room_id,
            )
        ).all()
    )
    hub.publish_sync(
        tenant_id,
        member_ids,
        {
            "type": "message.new",
            "room_id": str(room_id),
            "message": {
                "id": str(msg.id),
                "room_id": str(msg.room_id),
                "sender_id": str(msg.sender_id),
                "sender_name": out["sender_name"],
                "sender_email": out["sender_email"],
                "message_kind": out["message_kind"],
                "body": out["body"],
                "attachments": [
                    {
                        "id": str(a["id"]),
                        "filename": a["filename"],
                        "content_type": a["content_type"],
                        "size_bytes": a["size_bytes"],
                        "created_at": a["created_at"].isoformat(),
                    }
                    for a in attachments
                ],
                "created_at": msg.created_at.isoformat(),
            },
        },
    )
    return out


def send_message(db: Session, ctx: RequestContext, room_id: uuid.UUID, body: str) -> dict:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    room = require_room_member(db, tenant_id, room_id, ctx.user_id)

    text = body.strip()
    if not text:
        raise DomainError("Message cannot be empty")

    now = utcnow()
    msg = ChatMessage(
        tenant_id=tenant_id,
        room_id=room_id,
        sender_id=ctx.user_id,
        message_kind="text",
        body=text,
        created_at=now,
    )
    db.add(msg)

    sender_member = db.scalar(
        select(ChatRoomMember).where(
            ChatRoomMember.tenant_id == tenant_id,
            ChatRoomMember.room_id == room_id,
            ChatRoomMember.user_id == ctx.user_id,
        )
    )
    if sender_member is not None:
        sender_member.last_read_at = now
    db.flush()

    sender = db.get(User, ctx.user_id)
    _notify_mentions(db, tenant_id=tenant_id, room=room, msg=msg, sender=sender, body=text)
    return _publish_new_message(db, tenant_id=tenant_id, room_id=room_id, msg=msg, sender=sender, attachments=[])


def send_attachment(
    db: Session,
    ctx: RequestContext,
    room_id: uuid.UUID,
    file: UploadFile,
    body: str = "",
    *,
    storage: ObjectStorage | None = None,
) -> dict:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    room = require_room_member(db, tenant_id, room_id, ctx.user_id)

    content_type = (file.content_type or "").lower().split(";")[0].strip()
    filename = file.filename or "attachment"
    if content_type not in ALLOWED_CHAT_MIME_TYPES:
        lower = filename.lower()
        if lower.endswith(".pdf"):
            content_type = "application/pdf"
        elif lower.endswith((".jpg", ".jpeg")):
            content_type = "image/jpeg"
        elif lower.endswith(".png"):
            content_type = "image/png"
        elif lower.endswith(".webp"):
            content_type = "image/webp"
        elif lower.endswith(".gif"):
            content_type = "image/gif"
        else:
            raise ValidationFailed("Only images (JPEG, PNG, WebP, GIF) and PDF files can be shared in chat")

    key = build_key(tenant_id, "chat", ctx.user_id, filename)
    stored = (storage or get_storage()).put(key, file.file, content_type)

    now = utcnow()
    caption = body.strip() or filename
    msg = ChatMessage(
        tenant_id=tenant_id,
        room_id=room_id,
        sender_id=ctx.user_id,
        message_kind="text",
        body=caption,
        created_at=now,
    )
    db.add(msg)
    db.flush()

    att = ChatAttachment(
        tenant_id=tenant_id,
        room_id=room_id,
        message_id=msg.id,
        filename=filename[:255],
        content_type=content_type,
        size_bytes=stored.size_bytes,
        storage_key=stored.key,
        sha256=stored.sha256,
        uploaded_by_id=ctx.user_id,
        created_at=now,
    )
    db.add(att)

    sender_member = db.scalar(
        select(ChatRoomMember).where(
            ChatRoomMember.tenant_id == tenant_id,
            ChatRoomMember.room_id == room_id,
            ChatRoomMember.user_id == ctx.user_id,
        )
    )
    if sender_member is not None:
        sender_member.last_read_at = now
    db.flush()

    sender = db.get(User, ctx.user_id)
    _notify_mentions(db, tenant_id=tenant_id, room=room, msg=msg, sender=sender, body=caption)
    att_out = [
        {
            "id": att.id,
            "filename": att.filename,
            "content_type": att.content_type,
            "size_bytes": att.size_bytes,
            "created_at": att.created_at,
        }
    ]
    return _publish_new_message(db, tenant_id=tenant_id, room_id=room_id, msg=msg, sender=sender, attachments=att_out)


def get_attachment(db: Session, ctx: RequestContext, attachment_id: uuid.UUID) -> ChatAttachment:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    att = db.get(ChatAttachment, attachment_id)
    if att is None or att.tenant_id != tenant_id:
        raise NotFound("Attachment not found")
    require_room_member(db, tenant_id, att.room_id, ctx.user_id)
    return att


def post_deal_activity(
    db: Session,
    *,
    tenant_id: uuid.UUID,
    deal: Deal,
    actor_id: uuid.UUID | None,
    text: str,
) -> None:
    """Post an automated activity message into a Deal's Discuss room (creating it if needed)."""
    from app.core.features import is_feature_enabled

    if not is_feature_enabled(db, tenant_id, "messaging"):
        return
    effective_actor = actor_id or deal.created_by_id
    if not effective_actor:
        return
    room = db.scalar(
        select(ChatRoom).where(
            ChatRoom.tenant_id == tenant_id,
            ChatRoom.deal_id == deal.id,
            ChatRoom.kind == "deal",
        )
    )
    if room is None:
        room = ChatRoom(
            tenant_id=tenant_id,
            kind="deal",
            name=f"{deal.code} · {deal.title}",
            branch_id=deal.branch_id,
            deal_id=deal.id,
            created_by_id=effective_actor,
        )
        db.add(room)
        db.flush()
        assignee_ids = list(
            db.scalars(select(DealAssignment.user_id).where(DealAssignment.deal_id == deal.id)).all()
        )
        for uid in {effective_actor, deal.created_by_id, *assignee_ids}:
            if uid:
                _ensure_member_row(db, tenant_id, room.id, uid, mark_read=False)
    else:
        _ensure_member_row(db, tenant_id, room.id, effective_actor, mark_read=False)

    msg = ChatMessage(
        tenant_id=tenant_id,
        room_id=room.id,
        sender_id=effective_actor,
        message_kind="activity",
        body=text,
        created_at=utcnow(),
    )
    db.add(msg)
    db.flush()
    sender = db.get(User, effective_actor)
    _publish_new_message(db, tenant_id=tenant_id, room_id=room.id, msg=msg, sender=sender, attachments=[])


def mark_room_read(db: Session, ctx: RequestContext, room_id: uuid.UUID) -> None:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    require_room_member(db, tenant_id, room_id, ctx.user_id)

    now = utcnow()
    member = db.scalar(
        select(ChatRoomMember).where(
            ChatRoomMember.tenant_id == tenant_id,
            ChatRoomMember.room_id == room_id,
            ChatRoomMember.user_id == ctx.user_id,
        )
    )
    if member is not None:
        member.last_read_at = now
        db.flush()
    member_ids = list(
        db.scalars(
            select(ChatRoomMember.user_id).where(
                ChatRoomMember.tenant_id == tenant_id,
                ChatRoomMember.room_id == room_id,
            )
        ).all()
    )
    hub.publish_sync(
        tenant_id,
        member_ids,
        {
            "type": "read.ack",
            "room_id": str(room_id),
            "user_id": str(ctx.user_id),
            "read_at": now.isoformat(),
        },
    )
