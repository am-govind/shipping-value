import json
import time
import uuid

from fastapi import APIRouter, File, Form, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import RedirectResponse, StreamingResponse
from sqlalchemy import select

from app.core.context import RequestContext
from app.core.db import apply_tenant_guc
from app.core.deps import DB, StorageDep, TenantCtx
from app.core.features import require_feature
from app.core.permissions import P
from app.core.storage import safe_filename
from app.modules.chat import service
from app.modules.chat.models import ChatRoomMember
from app.modules.chat.schemas import (
    DealRoomIn,
    DirectRoomIn,
    DirectoryUserOut,
    GroupRoomIn,
    MessageIn,
    MessageOut,
    RoomOut,
    WsTicketOut,
)
from app.modules.chat.ws import consume_ws_ticket, hub, issue_ws_ticket
from app.modules.identity.models import User

router = APIRouter(tags=["chat"])


def _require_messaging(db: DB, ctx: TenantCtx) -> None:
    require_feature(db, ctx.require_tenant(), "messaging", "Messaging is disabled for this organization")


@router.get("/chat/directory", response_model=list[DirectoryUserOut])
def chat_directory(ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_READ)
    _require_messaging(db, ctx)
    return service.list_directory(db, ctx)


@router.get("/chat/rooms", response_model=list[RoomOut])
def list_chat_rooms(ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_READ)
    _require_messaging(db, ctx)
    return service.list_rooms(db, ctx)


@router.post("/chat/rooms/direct", response_model=RoomOut)
def create_direct_room(body: DirectRoomIn, ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_WRITE)
    _require_messaging(db, ctx)
    return service.get_or_create_direct_room(db, ctx, body.user_id)


@router.post("/chat/rooms/deal", response_model=RoomOut)
def open_deal_room(body: DealRoomIn, ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_WRITE)
    _require_messaging(db, ctx)
    return service.get_or_create_deal_room(db, ctx, body.deal_id)


@router.post("/chat/rooms", response_model=RoomOut)
def create_group_room(body: GroupRoomIn, ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_WRITE)
    _require_messaging(db, ctx)
    return service.create_group_room(db, ctx, body.name, body.member_ids, body.branch_id, body.deal_id)


@router.get("/chat/rooms/{room_id}/messages", response_model=list[MessageOut])
def list_room_messages(room_id: uuid.UUID, ctx: TenantCtx, db: DB, limit: int = 80, before_id: uuid.UUID | None = None):
    ctx.require(P.CHAT_READ)
    _require_messaging(db, ctx)
    return service.list_messages(db, ctx, room_id, limit=limit, before_id=before_id)


@router.post("/chat/rooms/{room_id}/messages", response_model=MessageOut)
def post_room_message(room_id: uuid.UUID, body: MessageIn, ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_WRITE)
    _require_messaging(db, ctx)
    return service.send_message(db, ctx, room_id, body.body)


@router.post("/chat/rooms/{room_id}/attachments", response_model=MessageOut)
def post_room_attachment(
    room_id: uuid.UUID,
    ctx: TenantCtx,
    db: DB,
    storage: StorageDep,
    file: UploadFile = File(...),
    body: str = Form(""),
):
    ctx.require(P.CHAT_WRITE)
    _require_messaging(db, ctx)
    return service.send_attachment(db, ctx, room_id, file, body, storage=storage)


@router.get("/chat/attachments/{attachment_id}/file")
def download_chat_attachment(attachment_id: uuid.UUID, ctx: TenantCtx, db: DB, storage: StorageDep):
    ctx.require(P.CHAT_READ)
    _require_messaging(db, ctx)
    att = service.get_attachment(db, ctx, attachment_id)
    presigned = storage.presigned_get(att.storage_key, filename=att.filename, content_type=att.content_type)
    if presigned:
        return RedirectResponse(presigned)
    return StreamingResponse(
        storage.open(att.storage_key),
        media_type=att.content_type,
        headers={"Content-Disposition": f'inline; filename="{safe_filename(att.filename)}"'},
    )


@router.post("/chat/rooms/{room_id}/read", status_code=204)
def mark_room_read(room_id: uuid.UUID, ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_READ)
    _require_messaging(db, ctx)
    service.mark_room_read(db, ctx, room_id)


@router.post("/chat/ws-ticket", response_model=WsTicketOut)
def create_ws_ticket(ctx: TenantCtx, db: DB):
    ctx.require(P.CHAT_READ)
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    require_feature(db, tenant_id, "messaging", "Messaging is disabled for this organization")
    ticket = issue_ws_ticket(ctx.user_id, tenant_id, ctx.branch_id)
    return {"ticket": ticket, "expires_in_seconds": 30}


@router.websocket("/ws/chat")
async def chat_websocket(websocket: WebSocket, ticket: str = ""):
    info = consume_ws_ticket(ticket)
    if not info:
        await websocket.close(code=4401)
        return

    user_id = uuid.UUID(info["user_id"])
    tenant_id = uuid.UUID(info["tenant_id"])
    branch_id = uuid.UUID(info["branch_id"]) if info.get("branch_id") else None

    container = getattr(websocket.app.state, "container", None)
    if container is None:
        await websocket.close(code=1011)
        return
    session_factory = container.session_factory

    await websocket.accept()
    await hub.register(tenant_id, user_id, websocket)

    with session_factory() as db:
        apply_tenant_guc(db, tenant_id)
        user = db.get(User, user_id)
        cached_user_name = (user.display_name or user.email) if user else None
    room_members_cache: dict[uuid.UUID, tuple[float, list[uuid.UUID]]] = {}

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                frame = json.loads(raw)
            except ValueError:
                continue

            kind = frame.get("type")
            room_id_str = frame.get("room_id")
            if not room_id_str:
                continue
            try:
                room_id = uuid.UUID(str(room_id_str))
            except ValueError:
                continue

            if kind == "typing":
                is_typing = bool(frame.get("is_typing", False))
                now_mono = time.monotonic()
                cached = room_members_cache.get(room_id)
                if cached is None or cached[0] < now_mono:
                    with session_factory() as db:
                        apply_tenant_guc(db, tenant_id)
                        member_ids = list(
                            db.scalars(
                                select(ChatRoomMember.user_id).where(
                                    ChatRoomMember.tenant_id == tenant_id,
                                    ChatRoomMember.room_id == room_id,
                                )
                            ).all()
                        )
                    room_members_cache[room_id] = (now_mono + 30.0, member_ids)
                else:
                    member_ids = cached[1]
                if user_id in member_ids:
                    targets = [u for u in member_ids if u != user_id]
                    await hub.publish(
                        tenant_id,
                        targets,
                        {
                            "type": "typing",
                            "room_id": str(room_id),
                            "user_id": str(user_id),
                            "user_name": cached_user_name,
                            "is_typing": is_typing,
                        },
                    )
            elif kind == "message.send":
                text = str(frame.get("body") or "").strip()
                if not text:
                    continue
                with session_factory() as db:
                    apply_tenant_guc(db, tenant_id)
                    ctx = RequestContext(
                        user_id=user_id,
                        email=None,
                        is_system_admin=False,
                        tenant_id=tenant_id,
                        branch_id=branch_id,
                        permissions=frozenset({P.CHAT_READ.value, P.CHAT_WRITE.value}),
                        role_keys=frozenset(),
                    )
                    service.send_message(db, ctx, room_id, text)
                    db.commit()
    except WebSocketDisconnect:
        pass
    finally:
        await hub.unregister(tenant_id, user_id, websocket)
