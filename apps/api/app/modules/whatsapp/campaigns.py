"""Deep WhatsApp Credit Ledger & Broadcast Dispatch module."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import ValidationFailed
from app.core.tenancy import get_scoped, scoped
from app.modules.audit import service as audit
from app.modules.sales.models import Lead
from app.modules.whatsapp.gateway import WhatsAppGateway, resolve_gateway
from app.modules.whatsapp.models import (
    WhatsAppAccount,
    WhatsAppBroadcast,
    WhatsAppConversation,
    WhatsAppMessage,
    WhatsAppTemplate,
    WhatsAppTransaction,
)
from app.modules.whatsapp.schemas import BroadcastIn, CreditsTopupIn, SendMessageIn, TransactionOut


def _render_template(body_text: str, variables: list[str]) -> str:
    rendered = body_text
    for idx, val in enumerate(variables, start=1):
        rendered = rendered.replace(f"{{{{{idx}}}}}", str(val))
    return rendered


def debit_credits(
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
    from app.modules.whatsapp.service import get_or_create_account, serialize_account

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


def send_conversation_message(
    db: Session,
    ctx: RequestContext,
    conv_id: uuid.UUID,
    body: SendMessageIn,
    *,
    gateway: WhatsAppGateway | None = None,
) -> WhatsAppMessage:
    from app.modules.whatsapp.service import get_or_create_account

    tenant_id = ctx.require_tenant()
    conv = get_scoped(db, WhatsAppConversation, conv_id, ctx, label="Conversation")
    acc = get_or_create_account(db, tenant_id)
    gw = gateway or resolve_gateway(acc)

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
        res = gw.send_text(to_phone=conv.contact_phone, body=rendered)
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
        status="delivered" if (res.ok and res.simulated) else ("sent" if res.ok else "failed"),
        error_message=res.error,
        category=category,
        cost=rate if res.ok else Decimal("0.00"),
    )
    db.add(msg)
    db.flush()
    if res.ok and rate > 0:
        debit_credits(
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
    from app.modules.whatsapp.service import get_or_create_account

    tenant_id = ctx.require_tenant()
    acc = get_or_create_account(db, tenant_id)
    tpl = get_scoped(db, WhatsAppTemplate, template_id, ctx, label="WhatsApp template")
    rate = Decimal(str((acc.category_rates or {}).get(tpl.category, "0.90")))
    total = (rate * Decimal(recipient_count)).quantize(Decimal("0.01"))
    return {"unit_cost": rate, "recipient_count": recipient_count, "estimated_cost": total, "currency": acc.currency}


def create_and_send_broadcast(
    db: Session,
    ctx: RequestContext,
    body: BroadcastIn,
    *,
    gateway: WhatsAppGateway | None = None,
) -> WhatsAppBroadcast:
    from app.modules.whatsapp.service import get_or_create_account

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
        return dispatch_broadcast(db, ctx, bc.id, gateway=gateway)
    return bc


def dispatch_broadcast(
    db: Session,
    ctx: RequestContext,
    broadcast_id: uuid.UUID,
    *,
    gateway: WhatsAppGateway | None = None,
) -> WhatsAppBroadcast:
    from app.modules.whatsapp.service import _get_or_create_conversation, get_or_create_account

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

    gw = gateway or resolve_gateway(acc)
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
            error_message=res.error,
            category=tpl.category,
            cost=rate if res.ok else Decimal("0.00"),
            broadcast_id=bc.id,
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
            debit_credits(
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


def get_billing_summary(db: Session, ctx: RequestContext) -> dict:
    from app.modules.whatsapp.service import get_or_create_account, serialize_account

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
