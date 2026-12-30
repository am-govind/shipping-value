"""Domain service for WhatsApp Business, Templates, Broadcasts, Automations, Inbox, and Billing."""

from __future__ import annotations

import json
import re
import uuid
from datetime import timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import Conflict, Forbidden, NotFound, ValidationFailed
from app.core.tenancy import get_scoped, scoped
from app.modules.audit import service as audit
from app.modules.sales.models import Lead, LeadActivity
from app.modules.whatsapp.engine import generate_flow_from_text, simulate_flow_step
from app.modules.whatsapp.gateway import WhatsAppGateway, resolve_gateway, verify_webhook_signature
from app.modules.whatsapp.models import (
    WhatsAppAccount,
    WhatsAppBroadcast,
    WhatsAppConversation,
    WhatsAppFlow,
    WhatsAppFlowExecution,
    WhatsAppMessage,
    WhatsAppTemplate,
    WhatsAppTransaction,
)
from app.modules.whatsapp.schemas import (
    AccountUpdateIn,
    BroadcastIn,
    ConversationStartIn,
    CreditsTopupIn,
    FlowIn,
    FlowUpdateIn,
    SendMessageIn,
    TemplateIn,
    TransactionOut,
)


def _count_vars(text: str) -> int:
    matches = re.findall(r"\{\{(\d+)\}\}", text or "")
    return max((int(m) for m in matches), default=0)


def _render_template(body_text: str, variables: list[str]) -> str:
    rendered = body_text
    for idx, val in enumerate(variables, start=1):
        rendered = rendered.replace(f"{{{{{idx}}}}}", str(val))
    return rendered


def get_or_create_account(db: Session, tenant_id: uuid.UUID) -> WhatsAppAccount:
    acc = db.scalar(select(WhatsAppAccount).where(WhatsAppAccount.tenant_id == tenant_id))
    if acc is None:
        acc = WhatsAppAccount(
            tenant_id=tenant_id,
            business_name="LandForge CRM",
            webhook_verify_token=f"lf_{tenant_id.hex[:12]}",
            credit_balance=Decimal("500.00"),
            currency="INR",
        )
        db.add(acc)
        db.flush()
    return acc


def serialize_account(acc: WhatsAppAccount) -> dict:
    return {
        "id": acc.id,
        "business_name": acc.business_name,
        "waba_id": acc.waba_id,
        "phone_number_id": acc.phone_number_id,
        "display_phone_number": acc.display_phone_number,
        "webhook_verify_token": acc.webhook_verify_token,
        "has_access_token": bool(acc.access_token),
        "has_app_secret": bool(acc.app_secret),
        "status": acc.status,
        "connected_at": acc.connected_at,
        "auto_topup_enabled": acc.auto_topup_enabled,
        "credit_balance": acc.credit_balance,
        "used_credits": acc.used_credits,
        "currency": acc.currency,
        "category_rates": acc.category_rates,
        "profile_about": acc.profile_about,
        "profile_category": acc.profile_category,
    }


def update_account(db: Session, ctx: RequestContext, body: AccountUpdateIn) -> dict:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    if body.disconnect:
        acc.status = "disconnected"
        acc.access_token = None
        acc.connected_at = None
        audit.record(db, ctx, "whatsapp.account.disconnected", "whatsapp_account", acc.id)
        db.flush()
        return serialize_account(acc)

    for field in (
        "business_name", "waba_id", "phone_number_id", "display_phone_number",
        "webhook_verify_token", "auto_topup_enabled", "currency", "profile_about", "profile_category",
    ):
        val = getattr(body, field)
        if val is not None:
            setattr(acc, field, val)
    if body.access_token is not None:
        acc.access_token = body.access_token.strip() or None
    if body.app_secret is not None:
        acc.app_secret = body.app_secret.strip() or None

    if acc.waba_id and acc.phone_number_id and acc.access_token:
        acc.status = "connected"
        if acc.connected_at is None:
            acc.connected_at = utcnow()
    audit.record(db, ctx, "whatsapp.account.updated", "whatsapp_account", acc.id, metadata={"status": acc.status})
    db.flush()
    return serialize_account(acc)


def _debit_credits(
    db: Session,
    acc: WhatsAppAccount,
    *,
    amount: Decimal,
    category: str | None,
    description: str,
    broadcast_id: uuid.UUID | None = None,
    message_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
) -> None:
    if amount <= 0:
        return
    if acc.credit_balance < amount:
        if acc.auto_topup_enabled:
            acc.credit_balance += Decimal("500.00")
            db.add(
                WhatsAppTransaction(
                    tenant_id=acc.tenant_id,
                    kind="credit_topup",
                    amount=Decimal("500.00"),
                    balance_after=acc.credit_balance,
                    description="Auto top-up (+500.00)",
                    reference=f"auto-{uuid.uuid4().hex[:8]}",
                    actor_id=actor_id,
                )
            )
        else:
            raise ValidationFailed("Insufficient WhatsApp credits; please add credits in Billing")
    acc.credit_balance = (acc.credit_balance - amount).quantize(Decimal("0.01"))
    acc.used_credits = (acc.used_credits + amount).quantize(Decimal("0.01"))
    db.add(
        WhatsAppTransaction(
            tenant_id=acc.tenant_id,
            kind="message_debit",
            amount=-amount,
            balance_after=acc.credit_balance,
            category=category,
            description=description[:300],
            broadcast_id=broadcast_id,
            message_id=message_id,
            actor_id=actor_id,
        )
    )


def add_credits(db: Session, ctx: RequestContext, body: CreditsTopupIn) -> dict:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    amount = Decimal(body.amount).quantize(Decimal("0.01"))
    acc.credit_balance = (acc.credit_balance + amount).quantize(Decimal("0.01"))
    tx = WhatsAppTransaction(
        tenant_id=tenant_id,
        kind="credit_topup",
        amount=amount,
        balance_after=acc.credit_balance,
        description=body.description,
        reference=body.reference or f"topup-{uuid.uuid4().hex[:8]}",
        actor_id=ctx.user_id,
    )
    db.add(tx)
    audit.record(db, ctx, "whatsapp.credits.added", "whatsapp_account", acc.id, metadata={"amount": str(amount)})
    db.flush()
    return {"account": serialize_account(acc), "transaction": TransactionOut.model_validate(tx)}


def get_overview(db: Session, ctx: RequestContext, days: int = 7) -> dict:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    now = utcnow()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    window_start = today_start - timedelta(days=max(days - 1, 0))

    msgs = list(
        db.scalars(
            select(WhatsAppMessage).where(
                WhatsAppMessage.tenant_id == tenant_id,
                WhatsAppMessage.created_at >= window_start,
            )
        )
    )
    def _aware(dt):
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt

    today_sent = sum(1 for m in msgs if m.direction == "outbound" and _aware(m.created_at) >= today_start)
    today_received = sum(1 for m in msgs if m.direction == "inbound" and _aware(m.created_at) >= today_start)
    today_broadcasts = db.scalar(
        select(func.count(WhatsAppBroadcast.id)).where(
            WhatsAppBroadcast.tenant_id == tenant_id,
            WhatsAppBroadcast.created_at >= today_start,
        )
    ) or 0

    buckets: dict[str, dict] = {}
    for offset in range(days):
        d = (window_start + timedelta(days=offset)).date().isoformat()
        buckets[d] = {"date": d, "sent": 0, "received": 0}
    for m in msgs:
        d = m.created_at.date().isoformat()
        if d in buckets:
            if m.direction == "outbound":
                buckets[d]["sent"] += 1
            else:
                buckets[d]["received"] += 1

    active_chats = db.scalar(
        select(func.count(WhatsAppConversation.id)).where(
            WhatsAppConversation.tenant_id == tenant_id,
            WhatsAppConversation.status == "open",
        )
    ) or 0
    templates_count = db.scalar(
        select(func.count(WhatsAppTemplate.id)).where(WhatsAppTemplate.tenant_id == tenant_id)
    ) or 0
    broadcasts_count = db.scalar(
        select(func.count(WhatsAppBroadcast.id)).where(WhatsAppBroadcast.tenant_id == tenant_id)
    ) or 0
    flows_count = db.scalar(
        select(func.count(WhatsAppFlow.id)).where(WhatsAppFlow.tenant_id == tenant_id)
    ) or 0

    return {
        "account": serialize_account(acc),
        "today": {
            "sent": today_sent,
            "received": today_received,
            "broadcasts": today_broadcasts,
            "total": today_sent + today_received,
        },
        "series": list(buckets.values()),
        "summary": {
            "active_chats": active_chats,
            "templates": templates_count,
            "broadcasts": broadcasts_count,
            "flows": flows_count,
            "credits": acc.credit_balance,
            "currency": acc.currency,
        },
    }


def list_templates(db: Session, ctx: RequestContext, *, category: str | None = None, status: str | None = None, q: str | None = None) -> list[WhatsAppTemplate]:
    stmt = scoped(WhatsAppTemplate, ctx)
    if category:
        stmt = stmt.where(WhatsAppTemplate.category == category)
    if status:
        stmt = stmt.where(WhatsAppTemplate.status == status)
    if q:
        stmt = stmt.where(WhatsAppTemplate.name.ilike(f"%{q.strip()}%"))
    return list(db.scalars(stmt.order_by(WhatsAppTemplate.updated_at.desc())))


def create_template(db: Session, ctx: RequestContext, body: TemplateIn) -> WhatsAppTemplate:
    tenant_id = ctx.require_tenant()
    dup = db.scalar(
        select(WhatsAppTemplate.id).where(
            WhatsAppTemplate.tenant_id == tenant_id,
            WhatsAppTemplate.name == body.name,
            WhatsAppTemplate.language == body.language,
        )
    )
    if dup:
        raise Conflict("A template with this name and language already exists")

    acc = get_or_create_account(db, tenant_id)
    status = "APPROVED"
    meta_id = None
    if body.submit_to_meta:
        gw = resolve_gateway(acc)
        ok, mid, err = gw.submit_template(
            payload={
                "name": body.name,
                "category": body.category,
                "language": body.language,
                "components": [{"type": "BODY", "text": body.body_text}],
            },
        )
        if not ok:
            raise ValidationFailed(f"Meta template submission failed: {err}")
        meta_id = mid
        status = "PENDING" if acc.status == "connected" else "APPROVED"

    tpl = WhatsAppTemplate(
        tenant_id=tenant_id,
        name=body.name,
        category=body.category,
        language=body.language,
        status=status,
        header_type=body.header_type,
        header_text=body.header_text,
        header_media_url=body.header_media_url,
        body_text=body.body_text,
        footer_text=body.footer_text,
        buttons=body.buttons,
        variable_count=_count_vars(body.body_text),
        sample_values=body.sample_values,
        meta_template_id=meta_id,
        last_synced_at=utcnow(),
    )
    db.add(tpl)
    db.flush()
    audit.record(db, ctx, "whatsapp.template.created", "whatsapp_template", tpl.id, metadata={"name": tpl.name})
    return tpl


def sync_templates(db: Session, ctx: RequestContext, *, gateway: WhatsAppGateway | None = None) -> dict:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    gw = gateway or resolve_gateway(acc)
    remote = gw.fetch_templates()
    synced = 0
    for item in remote:
        name = item.get("name")
        lang = item.get("language") or "en"
        if not name:
            continue
        existing = db.scalar(
            select(WhatsAppTemplate).where(
                WhatsAppTemplate.tenant_id == tenant_id,
                WhatsAppTemplate.name == name,
                WhatsAppTemplate.language == lang,
            )
        )
        body_comp = next((c for c in (item.get("components") or []) if c.get("type") == "BODY"), {})
        body_text = body_comp.get("text") or name
        if existing:
            existing.status = item.get("status", existing.status)
            existing.meta_template_id = item.get("id", existing.meta_template_id)
            existing.last_synced_at = utcnow()
        else:
            db.add(
                WhatsAppTemplate(
                    tenant_id=tenant_id,
                    name=name,
                    category=item.get("category", "MARKETING"),
                    language=lang,
                    status=item.get("status", "APPROVED"),
                    body_text=body_text,
                    variable_count=_count_vars(body_text),
                    meta_template_id=item.get("id"),
                    last_synced_at=utcnow(),
                )
            )
        synced += 1
    db.flush()
    return {"synced": synced, "total": len(list_templates(db, ctx))}


def delete_template(db: Session, ctx: RequestContext, template_id: uuid.UUID) -> None:
    tpl = get_scoped(db, WhatsAppTemplate, template_id, ctx, label="WhatsApp template")
    used = db.scalar(select(WhatsAppBroadcast.id).where(WhatsAppBroadcast.template_id == tpl.id))
    if used:
        raise Conflict("Cannot delete a template that is referenced by existing broadcasts")
    db.delete(tpl)
    audit.record(db, ctx, "whatsapp.template.deleted", "whatsapp_template", tpl.id)


def _get_or_create_conversation(
    db: Session,
    tenant_id: uuid.UUID,
    phone: str,
    *,
    contact_name: str | None = None,
    lead_id: uuid.UUID | None = None,
) -> WhatsAppConversation:
    norm = phone.strip()
    conv = db.scalar(
        select(WhatsAppConversation).where(
            WhatsAppConversation.tenant_id == tenant_id,
            WhatsAppConversation.contact_phone == norm,
        )
    )
    if conv is None:
        conv = WhatsAppConversation(
            tenant_id=tenant_id,
            contact_phone=norm,
            contact_name=contact_name or norm,
            lead_id=lead_id,
            status="open",
        )
        db.add(conv)
        db.flush()
    elif contact_name and not conv.contact_name:
        conv.contact_name = contact_name
    return conv


def start_conversation(db: Session, ctx: RequestContext, body: ConversationStartIn) -> WhatsAppConversation:
    tenant_id = ctx.require_tenant()
    return _get_or_create_conversation(
        db,
        tenant_id,
        body.phone,
        contact_name=body.contact_name,
        lead_id=body.lead_id,
    )


def list_conversations(db: Session, ctx: RequestContext) -> list[WhatsAppConversation]:
    return list(
        db.scalars(
            scoped(WhatsAppConversation, ctx).order_by(
                WhatsAppConversation.last_message_at.is_(None),
                WhatsAppConversation.last_message_at.desc(),
            )
        )
    )


def list_messages(db: Session, ctx: RequestContext, conv_id: uuid.UUID) -> list[WhatsAppMessage]:
    conv = get_scoped(db, WhatsAppConversation, conv_id, ctx, label="Conversation")
    conv.unread_count = 0
    return list(
        db.scalars(
            select(WhatsAppMessage)
            .where(WhatsAppMessage.tenant_id == ctx.require_tenant(), WhatsAppMessage.conversation_id == conv.id)
            .order_by(WhatsAppMessage.created_at)
        )
    )


def send_conversation_message(db: Session, ctx: RequestContext, conv_id: uuid.UUID, body: SendMessageIn) -> WhatsAppMessage:
    tenant_id = ctx.require_tenant()
    conv = get_scoped(db, WhatsAppConversation, conv_id, ctx, label="Conversation")
    acc = get_or_create_account(db, tenant_id)

    gw = resolve_gateway(acc)
    if body.template_id:
        tpl = get_scoped(db, WhatsAppTemplate, body.template_id, ctx, label="WhatsApp template")
        rendered = _render_template(tpl.body_text, body.variables)
        rate = Decimal(str((acc.category_rates or {}).get(tpl.category, "0.90")))
        res = gw.send_template(
            to_phone=conv.contact_phone,
            template_name=tpl.name,
            language=tpl.language,
            variables=body.variables,
        )
        msg_type = "template"
        tpl_name = tpl.name
        category = tpl.category
    elif body.body and body.body.strip():
        rendered = body.body.strip()
        rate = Decimal("0.00")
        res = gw.send_text(
            to_phone=conv.contact_phone,
            body=rendered,
        )
        msg_type = "text"
        tpl_name = None
        category = "SERVICE"
    else:
        raise ValidationFailed("Provide either message body or template_id")

    msg = WhatsAppMessage(
        tenant_id=tenant_id,
        conversation_id=conv.id,
        direction="outbound",
        message_type=msg_type,
        body=rendered,
        template_name=tpl_name,
        meta_message_id=res.meta_message_id,
        status="sent" if res.ok else "failed",
        category=category,
        cost=rate if res.ok else Decimal("0.00"),
        error_message=res.error,
    )
    db.add(msg)
    db.flush()
    if res.ok and rate > 0:
        _debit_credits(
            db,
            acc,
            amount=rate,
            category=category,
            description=f"Template: {tpl_name} -> {conv.contact_phone}",
            message_id=msg.id,
            actor_id=ctx.user_id,
        )
    conv.last_message_at = utcnow()
    conv.last_message_preview = rendered[:280]
    db.flush()
    audit.record(db, ctx, "whatsapp.message.sent", "whatsapp_message", msg.id, metadata={"conversation_id": str(conv.id), "type": msg_type})
    return msg


def estimate_broadcast(db: Session, ctx: RequestContext, template_id: uuid.UUID, recipient_count: int) -> dict:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    tpl = get_scoped(db, WhatsAppTemplate, template_id, ctx, label="WhatsApp template")
    rate = Decimal(str((acc.category_rates or {}).get(tpl.category, "0.90")))
    total = (rate * Decimal(recipient_count)).quantize(Decimal("0.01"))
    return {"unit_cost": rate, "recipient_count": recipient_count, "estimated_cost": total, "currency": acc.currency}


def create_and_send_broadcast(db: Session, ctx: RequestContext, body: BroadcastIn) -> WhatsAppBroadcast:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    tpl = get_scoped(db, WhatsAppTemplate, body.template_id, ctx, label="WhatsApp template")

    recipients: list[dict] = [r.model_dump() for r in body.recipients]
    if body.lead_ids:
        leads = list(db.scalars(select(Lead).where(Lead.tenant_id == tenant_id, Lead.id.in_(body.lead_ids))))
        for lead in leads:
            if lead.phone:
                recipients.append({"phone": lead.phone, "name": lead.name, "variables": [lead.name]})

    if not recipients:
        raise ValidationFailed("Select at least one recipient with a phone number")

    rate = Decimal(str((acc.category_rates or {}).get(tpl.category, "0.90")))
    est_cost = (rate * Decimal(len(recipients))).quantize(Decimal("0.01"))

    bc = WhatsAppBroadcast(
        tenant_id=tenant_id,
        name=body.name,
        broadcast_type=body.broadcast_type,
        template_id=tpl.id,
        status="draft",
        total_recipients=len(recipients),
        estimated_cost=est_cost,
        recipients=recipients,
        variable_mapping=body.variable_mapping,
        created_by_id=ctx.user_id,
    )
    db.add(bc)
    db.flush()
    audit.record(db, ctx, "whatsapp.broadcast.created", "whatsapp_broadcast", bc.id, metadata={"recipients": len(recipients)})

    if body.send_now:
        return dispatch_broadcast(db, ctx, bc.id)
    return bc


def dispatch_broadcast(db: Session, ctx: RequestContext, broadcast_id: uuid.UUID) -> WhatsAppBroadcast:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    bc = get_scoped(db, WhatsAppBroadcast, broadcast_id, ctx, label="WhatsApp broadcast")
    tpl = get_scoped(db, WhatsAppTemplate, bc.template_id, ctx, label="WhatsApp template")
    rate = Decimal(str((acc.category_rates or {}).get(tpl.category, "0.90")))

    needed = (rate * Decimal(len(bc.recipients))).quantize(Decimal("0.01"))
    if not acc.auto_topup_enabled and acc.credit_balance < needed:
        raise ValidationFailed("Insufficient WhatsApp credits for this broadcast")

    sent = 0
    delivered = 0
    failed = 0
    actual_cost = Decimal("0.00")

    gw = resolve_gateway(acc)
    for rec in bc.recipients:
        phone = str(rec.get("phone") or "").strip()
        if not phone:
            failed += 1
            continue
        vars_list = list(rec.get("variables") or [])
        rendered = _render_template(tpl.body_text, vars_list)
        conv = _get_or_create_conversation(db, tenant_id, phone, contact_name=rec.get("name"))
        res = gw.send_template(
            to_phone=phone,
            template_name=tpl.name,
            language=tpl.language,
            variables=vars_list,
        )
        msg = WhatsAppMessage(
            tenant_id=tenant_id,
            conversation_id=conv.id,
            direction="outbound",
            message_type="template",
            body=rendered,
            template_name=tpl.name,
            meta_message_id=res.meta_message_id,
            status="delivered" if (res.ok and res.simulated) else ("sent" if res.ok else "failed"),
            category=tpl.category,
            cost=rate if res.ok else Decimal("0.00"),
            broadcast_id=bc.id,
            error_message=res.error,
        )
        db.add(msg)
        db.flush()
        conv.last_message_at = utcnow()
        conv.last_message_preview = rendered[:280]
        if res.ok:
            sent += 1
            if res.simulated:
                delivered += 1
            actual_cost += rate
            _debit_credits(
                db,
                acc,
                amount=rate,
                category=tpl.category,
                description=f"Broadcast {bc.name}: {tpl.name} -> {phone}",
                broadcast_id=bc.id,
                message_id=msg.id,
                actor_id=ctx.user_id,
            )
        else:
            failed += 1

    bc.sent_count = sent
    bc.delivered_count = delivered
    bc.failed_count = failed
    bc.actual_cost = actual_cost.quantize(Decimal("0.01"))
    bc.sent_at = utcnow()
    bc.status = "sent" if sent > 0 else "failed"
    audit.record(db, ctx, "whatsapp.broadcast.sent", "whatsapp_broadcast", bc.id, metadata={"sent": sent, "failed": failed})
    db.flush()
    return bc


def list_broadcasts(db: Session, ctx: RequestContext, *, broadcast_type: str | None = None) -> list[dict]:
    stmt = scoped(WhatsAppBroadcast, ctx)
    if broadcast_type:
        stmt = stmt.where(WhatsAppBroadcast.broadcast_type == broadcast_type)
    rows = list(db.scalars(stmt.order_by(WhatsAppBroadcast.created_at.desc())))
    tpl_ids = {r.template_id for r in rows}
    tenant_id = ctx.require_tenant()
    tpl_names = (
        dict(
            db.execute(
                select(WhatsAppTemplate.id, WhatsAppTemplate.name).where(
                    WhatsAppTemplate.tenant_id == tenant_id,
                    WhatsAppTemplate.id.in_(tpl_ids),
                )
            ).all()
        )
        if tpl_ids
        else {}
    )
    return [
        {
            "id": r.id,
            "name": r.name,
            "broadcast_type": r.broadcast_type,
            "template_id": r.template_id,
            "template_name": tpl_names.get(r.template_id),
            "status": r.status,
            "scheduled_at": r.scheduled_at,
            "sent_at": r.sent_at,
            "total_recipients": r.total_recipients,
            "sent_count": r.sent_count,
            "delivered_count": r.delivered_count,
            "failed_count": r.failed_count,
            "estimated_cost": r.estimated_cost,
            "actual_cost": r.actual_cost,
            "created_at": r.created_at,
        }
        for r in rows
    ]


def list_flows(db: Session, ctx: RequestContext, *, category: str | None = None, q: str | None = None) -> list[WhatsAppFlow]:
    stmt = scoped(WhatsAppFlow, ctx)
    if category:
        stmt = stmt.where(WhatsAppFlow.category == category)
    if q:
        stmt = stmt.where(WhatsAppFlow.name.ilike(f"%{q.strip()}%"))
    return list(db.scalars(stmt.order_by(WhatsAppFlow.updated_at.desc())))


def create_flow(db: Session, ctx: RequestContext, body: FlowIn) -> WhatsAppFlow:
    flow = WhatsAppFlow(
        tenant_id=ctx.require_tenant(),
        created_by_id=ctx.user_id,
        **body.model_dump(),
    )
    db.add(flow)
    db.flush()
    audit.record(db, ctx, "whatsapp.flow.created", "whatsapp_flow", flow.id, metadata={"name": flow.name})
    return flow


def update_flow(db: Session, ctx: RequestContext, flow_id: uuid.UUID, body: FlowUpdateIn) -> WhatsAppFlow:
    flow = get_scoped(db, WhatsAppFlow, flow_id, ctx, label="WhatsApp flow")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(flow, k, v)
    db.flush()
    audit.record(db, ctx, "whatsapp.flow.updated", "whatsapp_flow", flow.id)
    return flow


def delete_flow(db: Session, ctx: RequestContext, flow_id: uuid.UUID) -> None:
    flow = get_scoped(db, WhatsAppFlow, flow_id, ctx, label="WhatsApp flow")
    db.delete(flow)
    audit.record(db, ctx, "whatsapp.flow.deleted", "whatsapp_flow", flow.id)


def get_billing_summary(db: Session, ctx: RequestContext) -> dict:
    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    msgs = list(
        db.scalars(
            select(WhatsAppMessage)
            .where(WhatsAppMessage.tenant_id == tenant_id, WhatsAppMessage.direction == "outbound")
            .order_by(WhatsAppMessage.created_at.desc())
            .limit(200)
        )
    )
    breakdown: dict[str, dict] = {
        "MARKETING": {"count": 0, "spend": Decimal("0.00")},
        "UTILITY": {"count": 0, "spend": Decimal("0.00")},
        "AUTHENTICATION": {"count": 0, "spend": Decimal("0.00")},
    }
    conv_ids = {m.conversation_id for m in msgs}
    conv_map = (
        {
            c.id: c
            for c in db.scalars(
                select(WhatsAppConversation).where(
                    WhatsAppConversation.tenant_id == tenant_id,
                    WhatsAppConversation.id.in_(conv_ids),
                )
            )
        }
        if conv_ids
        else {}
    )
    bc_ids = {m.broadcast_id for m in msgs if m.broadcast_id}
    bc_map = (
        dict(
            db.execute(
                select(WhatsAppBroadcast.id, WhatsAppBroadcast.name).where(
                    WhatsAppBroadcast.tenant_id == tenant_id,
                    WhatsAppBroadcast.id.in_(bc_ids),
                )
            ).all()
        )
        if bc_ids
        else {}
    )
    rows = []
    for m in msgs:
        cat = m.category if m.category in breakdown else None
        if cat:
            breakdown[cat]["count"] += 1
            breakdown[cat]["spend"] += m.cost or Decimal("0.00")
        conv = conv_map.get(m.conversation_id)
        rows.append({
            "id": m.id,
            "created_at": m.created_at,
            "broadcast_name": bc_map.get(m.broadcast_id) if m.broadcast_id else None,
            "template_name": m.template_name,
            "recipient": conv.contact_phone if conv else "",
            "recipient_name": conv.contact_name if conv else None,
            "message": m.body[:140],
            "category": m.category,
            "cost": m.cost,
            "status": m.status,
        })
    return {
        "account": serialize_account(acc),
        "breakdown": {k: {"count": v["count"], "spend": v["spend"]} for k, v in breakdown.items()},
        "usage": rows,
    }


def list_transactions(db: Session, ctx: RequestContext) -> list[WhatsAppTransaction]:
    return list(
        db.scalars(
            scoped(WhatsAppTransaction, ctx).order_by(WhatsAppTransaction.created_at.desc()).limit(200)
        )
    )


def handle_meta_webhook(db: Session, payload: dict) -> dict:
    """Process inbound WhatsApp messages and delivery statuses from Meta Cloud API."""
    processed_messages = 0
    processed_statuses = 0
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            metadata = value.get("metadata") or {}
            phone_number_id = metadata.get("phone_number_id")
            acc = (
                db.scalar(select(WhatsAppAccount).where(WhatsAppAccount.phone_number_id == phone_number_id))
                if phone_number_id
                else None
            )
            if acc is None:
                continue

            # Delivery / read status updates
            for st in value.get("statuses") or []:
                mid = st.get("id")
                status_val = st.get("status")
                if mid and status_val:
                    msg = db.scalar(
                        select(WhatsAppMessage).where(
                            WhatsAppMessage.tenant_id == acc.tenant_id,
                            WhatsAppMessage.meta_message_id == mid,
                        )
                    )
                    if msg:
                        msg.status = status_val
                        if msg.broadcast_id and status_val == "delivered":
                            bc = db.get(WhatsAppBroadcast, msg.broadcast_id)
                            if bc:
                                bc.delivered_count += 1
                        processed_statuses += 1

            # Inbound messages
            contacts = {c.get("wa_id"): (c.get("profile") or {}).get("name") for c in (value.get("contacts") or [])}
            for inc in value.get("messages") or []:
                sender = str(inc.get("from") or "").strip()
                if not sender:
                    continue
                text_body = (inc.get("text") or {}).get("body") or ((inc.get("interactive") or {}).get("button_reply") or {}).get("title") or "[media]"
                conv = _get_or_create_conversation(
                    db,
                    acc.tenant_id,
                    sender,
                    contact_name=contacts.get(sender),
                )
                msg = WhatsAppMessage(
                    tenant_id=acc.tenant_id,
                    conversation_id=conv.id,
                    direction="inbound",
                    message_type=inc.get("type", "text"),
                    body=text_body,
                    meta_message_id=inc.get("id"),
                    status="delivered",
                    category="SERVICE",
                )
                db.add(msg)
                conv.last_message_at = utcnow()
                conv.last_message_preview = text_body[:280]
                conv.unread_count += 1
                conv.window_expires_at = utcnow() + timedelta(hours=24)
                processed_messages += 1

                _run_incoming_flows(db, acc, conv, text_body)

    db.flush()
    return {"messages": processed_messages, "statuses": processed_statuses}


def _run_incoming_flows(db: Session, acc: WhatsAppAccount, conv: WhatsAppConversation, text_body: str) -> None:
    from app.modules.whatsapp.engine import advance_inbound_flow

    advance_inbound_flow(db, acc, conv, text_body, resolve_gateway(acc))


def generate_flow(description: str, *, preset: str | None = None) -> dict:
    return generate_flow_from_text(description, preset=preset)


def get_flow(db: Session, ctx: RequestContext, flow_id: uuid.UUID) -> WhatsAppFlow:
    return get_scoped(db, WhatsAppFlow, flow_id, ctx, label="WhatsApp flow")


def simulate_flow(
    db: Session,
    ctx: RequestContext,
    flow_id: uuid.UUID,
    *,
    user_message: str,
    session_state: dict | None = None,
) -> dict:
    flow = get_scoped(db, WhatsAppFlow, flow_id, ctx, label="WhatsApp flow")
    return simulate_flow_step(flow.nodes or [], flow.edges or [], user_message=user_message, session_state=session_state)


def verify_webhook_subscription(db: Session, *, mode: str, verify_token: str, challenge: str) -> str:
    if mode == "subscribe" and verify_token:
        acc = db.scalar(select(WhatsAppAccount).where(WhatsAppAccount.webhook_verify_token == verify_token))
        if acc:
            return challenge
    raise Forbidden("Webhook verification failed")


def receive_meta_webhook(db: Session, *, raw_body: bytes, signature_header: str | None) -> dict:
    from app.core.config import get_settings

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except ValueError:
        raise NotFound("Invalid JSON payload")

    is_dev = get_settings().env == "development"
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            pid = ((change.get("value") or {}).get("metadata") or {}).get("phone_number_id")
            if pid:
                acc = db.scalar(select(WhatsAppAccount).where(WhatsAppAccount.phone_number_id == pid))
                if acc is None:
                    if not is_dev:
                        raise Forbidden("Unknown WhatsApp Phone Number ID")
                    continue
                if acc.app_secret:
                    if not verify_webhook_signature(acc.app_secret, raw_body, signature_header):
                        raise Forbidden("Invalid X-Hub-Signature-256")
                elif not is_dev:
                    raise Forbidden("Meta App Secret is required for webhook verification in production")

    return handle_meta_webhook(db, payload)


def get_messaging_metrics(db: Session, tenant_id: uuid.UUID) -> dict:
    """Scoped messaging summary for reporting composition."""
    wa_convs = int(db.scalar(select(func.count(WhatsAppConversation.id)).where(WhatsAppConversation.tenant_id == tenant_id)) or 0)
    wa_sent = int(
        db.scalar(
            select(func.count(WhatsAppMessage.id)).where(
                WhatsAppMessage.tenant_id == tenant_id,
                WhatsAppMessage.direction == "outbound",
            )
        )
        or 0
    )
    wa_broadcasts = int(db.scalar(select(func.count(WhatsAppBroadcast.id)).where(WhatsAppBroadcast.tenant_id == tenant_id)) or 0)
    return {
        "whatsapp_conversations": wa_convs,
        "whatsapp_messages_sent": wa_sent,
        "whatsapp_broadcasts": wa_broadcasts,
    }
