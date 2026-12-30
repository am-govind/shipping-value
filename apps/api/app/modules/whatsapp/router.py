"""FastAPI router for the WhatsApp Business & Automation Suite."""

import uuid

from fastapi import APIRouter, Query, Request, Response

from app.core.deps import DB, requires
from app.core.features import feature_gate
from app.core.permissions import P
from app.modules.whatsapp import campaigns, service
from app.modules.whatsapp.schemas import (
    AccountOut,
    AccountUpdateIn,
    BroadcastEstimateIn,
    BroadcastIn,
    BroadcastOut,
    ConversationOut,
    ConversationStartIn,
    CreditsTopupIn,
    FlowGenerateIn,
    FlowIn,
    FlowOut,
    FlowSimulateIn,
    FlowUpdateIn,
    MessageOut,
    SendMessageIn,
    TemplateIn,
    TemplateOut,
    TransactionOut,
)

router = APIRouter(prefix="/whatsapp", tags=["whatsapp"])
_GATE = [feature_gate("whatsapp_automation")]


@router.get("/overview", dependencies=_GATE)
def overview(db: DB, ctx=requires(P.WHATSAPP_READ), days: int = Query(default=7, ge=1, le=30)) -> dict:
    return service.get_overview(db, ctx, days=days)


@router.get("/profile", response_model=AccountOut, dependencies=_GATE)
def get_profile(db: DB, ctx=requires(P.WHATSAPP_READ)):
    acc = service.get_or_create_account(db, ctx.require_tenant())
    return service.serialize_account(acc)


@router.put("/profile", response_model=AccountOut, dependencies=_GATE)
def update_profile(body: AccountUpdateIn, db: DB, ctx=requires(P.WHATSAPP_ADMIN)):
    return service.update_account(db, ctx, body)


@router.get("/templates", response_model=list[TemplateOut], dependencies=_GATE)
def list_templates(
    db: DB,
    ctx=requires(P.WHATSAPP_READ),
    category: str | None = None,
    status: str | None = None,
    q: str | None = None,
):
    return service.list_templates(db, ctx, category=category, status=status, q=q)


@router.post("/templates", response_model=TemplateOut, status_code=201, dependencies=_GATE)
def create_template(body: TemplateIn, db: DB, ctx=requires(P.WHATSAPP_WRITE)):
    return service.create_template(db, ctx, body)


@router.post("/templates/sync", dependencies=_GATE)
def sync_templates(db: DB, ctx=requires(P.WHATSAPP_WRITE)) -> dict:
    return service.sync_templates(db, ctx)


@router.delete("/templates/{template_id}", status_code=204, dependencies=_GATE)
def delete_template(template_id: uuid.UUID, db: DB, ctx=requires(P.WHATSAPP_WRITE)) -> None:
    service.delete_template(db, ctx, template_id)


@router.get("/conversations", response_model=list[ConversationOut], dependencies=_GATE)
def list_conversations(db: DB, ctx=requires(P.WHATSAPP_READ)):
    return service.list_conversations(db, ctx)


@router.post("/conversations/start", response_model=ConversationOut, status_code=201, dependencies=_GATE)
def start_conversation(body: ConversationStartIn, db: DB, ctx=requires(P.WHATSAPP_WRITE)):
    return service.start_conversation(db, ctx, body)


@router.get("/conversations/{conv_id}/messages", response_model=list[MessageOut], dependencies=_GATE)
def list_messages(conv_id: uuid.UUID, db: DB, ctx=requires(P.WHATSAPP_READ)):
    return service.list_messages(db, ctx, conv_id)


@router.post("/conversations/{conv_id}/messages", response_model=MessageOut, status_code=201, dependencies=_GATE)
def send_message(conv_id: uuid.UUID, body: SendMessageIn, db: DB, ctx=requires(P.WHATSAPP_WRITE)):
    return campaigns.send_conversation_message(db, ctx, conv_id, body)


@router.get("/broadcasts", response_model=list[BroadcastOut], dependencies=_GATE)
def list_broadcasts(db: DB, ctx=requires(P.WHATSAPP_READ), broadcast_type: str | None = None):
    return campaigns.list_broadcasts(db, ctx, broadcast_type=broadcast_type)


@router.post("/broadcasts/estimate", dependencies=_GATE)
def estimate_broadcast(body: BroadcastEstimateIn, db: DB, ctx=requires(P.WHATSAPP_READ)) -> dict:
    return campaigns.estimate_broadcast(db, ctx, body.template_id, body.recipient_count)


@router.post("/broadcasts", response_model=BroadcastOut, status_code=201, dependencies=_GATE)
def create_broadcast(body: BroadcastIn, db: DB, ctx=requires(P.WHATSAPP_WRITE)):
    return campaigns.create_and_send_broadcast(db, ctx, body)


@router.post("/broadcasts/{broadcast_id}/send", response_model=BroadcastOut, dependencies=_GATE)
def send_broadcast(broadcast_id: uuid.UUID, db: DB, ctx=requires(P.WHATSAPP_WRITE)):
    return campaigns.dispatch_broadcast(db, ctx, broadcast_id)


@router.get("/flows", response_model=list[FlowOut], dependencies=_GATE)
def list_flows(db: DB, ctx=requires(P.WHATSAPP_READ), category: str | None = None, q: str | None = None):
    return service.list_flows(db, ctx, category=category, q=q)


@router.post("/flows", response_model=FlowOut, status_code=201, dependencies=_GATE)
def create_flow(body: FlowIn, db: DB, ctx=requires(P.WHATSAPP_WRITE)):
    return service.create_flow(db, ctx, body)


@router.post("/flows/generate-from-text", dependencies=_GATE)
def generate_from_text(body: FlowGenerateIn, ctx=requires(P.WHATSAPP_WRITE)) -> dict:
    return service.generate_flow(body.description, preset=body.preset)


@router.get("/flows/{flow_id}", response_model=FlowOut, dependencies=_GATE)
def get_flow(flow_id: uuid.UUID, db: DB, ctx=requires(P.WHATSAPP_READ)):
    return service.get_flow(db, ctx, flow_id)


@router.patch("/flows/{flow_id}", response_model=FlowOut, dependencies=_GATE)
def update_flow(flow_id: uuid.UUID, body: FlowUpdateIn, db: DB, ctx=requires(P.WHATSAPP_WRITE)):
    return service.update_flow(db, ctx, flow_id, body)


@router.delete("/flows/{flow_id}", status_code=204, dependencies=_GATE)
def delete_flow(flow_id: uuid.UUID, db: DB, ctx=requires(P.WHATSAPP_WRITE)) -> None:
    service.delete_flow(db, ctx, flow_id)


@router.post("/flows/{flow_id}/simulate", dependencies=_GATE)
def simulate_flow(flow_id: uuid.UUID, body: FlowSimulateIn, db: DB, ctx=requires(P.WHATSAPP_READ)) -> dict:
    return service.simulate_flow(db, ctx, flow_id, user_message=body.message, session_state=body.session_state)


@router.get("/billing", dependencies=_GATE)
def billing_summary(db: DB, ctx=requires(P.WHATSAPP_READ)) -> dict:
    return campaigns.get_billing_summary(db, ctx)


@router.post("/billing/credits", dependencies=_GATE)
def add_credits(body: CreditsTopupIn, db: DB, ctx=requires(P.WHATSAPP_ADMIN)) -> dict:
    return campaigns.add_credits(db, ctx, body)


@router.get("/transactions", response_model=list[TransactionOut], dependencies=_GATE)
def list_transactions(db: DB, ctx=requires(P.WHATSAPP_READ)):
    return campaigns.list_transactions(db, ctx)


@router.get("/api-docs", dependencies=_GATE)
def api_docs(request: Request, db: DB, ctx=requires(P.WHATSAPP_READ)) -> dict:
    acc = service.get_or_create_account(db, ctx.require_tenant())
    base = str(request.base_url).rstrip("/")
    return {
        "webhook_url": f"{base}/api/v1/whatsapp/webhook",
        "verify_token": acc.webhook_verify_token,
        "phone_number_id": acc.phone_number_id,
        "waba_id": acc.waba_id,
        "send_endpoint": f"{base}/api/v1/whatsapp/conversations/{{conversation_id}}/messages",
        "broadcast_endpoint": f"{base}/api/v1/whatsapp/broadcasts",
    }


@router.get("/webhook", include_in_schema=False)
def verify_webhook(
    db: DB,
    hub_mode: str = Query(default="", alias="hub.mode"),
    hub_verify_token: str = Query(default="", alias="hub.verify_token"),
    hub_challenge: str = Query(default="", alias="hub.challenge"),
):
    challenge = service.verify_webhook_subscription(db, mode=hub_mode, verify_token=hub_verify_token, challenge=hub_challenge)
    return Response(content=challenge, media_type="text/plain")


@router.post("/webhook", include_in_schema=False)
async def receive_webhook(request: Request, db: DB) -> dict:
    raw = await request.body()
    sig = request.headers.get("X-Hub-Signature-256")
    return service.receive_meta_webhook(db, raw_body=raw, signature_header=sig)
