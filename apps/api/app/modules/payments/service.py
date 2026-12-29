"""Deep domain module for deal payment milestones and payments."""

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import Conflict, Forbidden, NotFound, ValidationFailed
from app.core.money import zero
from app.core.tenancy import get_scoped
from app.modules.audit import service as audit
from app.modules.branches.cascade import BranchCascadeContext, move_to_branch, register_branch_cascade
from app.modules.deals.models import Deal
from app.modules.documents.models import Document
from app.modules.payments.models import Payment, PaymentMilestone
from app.modules.payments.schemas import MilestoneIn, MilestoneUpdate, PaymentIn

ADVANCE_KINDS = ("token", "advance")


def _get_deal_child(session: Session, model, obj_id: uuid.UUID, deal: Deal, ctx: RequestContext, label: str):
    obj = get_scoped(session, model, obj_id, ctx, label=label)
    if obj.deal_id != deal.id:
        raise NotFound(f"{label} not found")
    return obj


def get_milestone(session: Session, ctx: RequestContext, deal: Deal, milestone_id: uuid.UUID) -> PaymentMilestone:
    return _get_deal_child(session, PaymentMilestone, milestone_id, deal, ctx, "Milestone")


def _get_payment(session: Session, ctx: RequestContext, deal: Deal, payment_id: uuid.UUID) -> Payment:
    return _get_deal_child(session, Payment, payment_id, deal, ctx, "Payment")


def _refresh_payment_milestone(session: Session, payment: Payment) -> None:
    if payment.milestone_id:
        m = session.scalar(
            select(PaymentMilestone).where(
                PaymentMilestone.id == payment.milestone_id,
                PaymentMilestone.tenant_id == payment.tenant_id,
            )
        )
        if m is not None:
            refresh_milestone_status(session, m)


def milestone_paid(session: Session, milestone: PaymentMilestone) -> tuple[Decimal, Decimal]:
    """Returns (approved paid, pending approval) totals for a milestone."""
    rows = session.scalars(
        select(Payment).where(Payment.milestone_id == milestone.id, Payment.tenant_id == milestone.tenant_id)
    ).all()
    approved = sum((p.amount for p in rows if p.status == "approved"), zero())
    pending = sum((p.amount for p in rows if p.status == "recorded"), zero())
    return approved, pending


def refresh_milestone_status(session: Session, milestone: PaymentMilestone) -> None:
    if milestone.status == "cancelled":
        return
    approved, _ = milestone_paid(session, milestone)
    if approved >= milestone.planned_amount:
        milestone.status = "paid"
    elif approved > 0:
        milestone.status = "partially_paid"
    elif milestone.due_date and milestone.due_date < date.today():
        milestone.status = "overdue"
    else:
        milestone.status = "planned"


def create_milestone(session: Session, ctx: RequestContext, deal: Deal, body: MilestoneIn) -> PaymentMilestone:
    m = PaymentMilestone(
        tenant_id=ctx.require_tenant(),
        branch_id=deal.branch_id,
        deal_id=deal.id,
        currency=deal.currency,
        created_by_id=ctx.user_id,
        **body.model_dump(),
    )
    session.add(m)
    session.flush()
    refresh_milestone_status(session, m)
    audit.record(session, ctx, "payment_milestone.created", "deal", deal.id, changes={"milestone": audit.snapshot(m)})
    return m


def update_milestone(
    session: Session, ctx: RequestContext, deal: Deal, milestone_id: uuid.UUID, body: MilestoneUpdate
) -> PaymentMilestone:
    m = get_milestone(session, ctx, deal, milestone_id)
    if m.status in ("paid", "cancelled"):
        raise Conflict(f"Milestone is {m.status}")
    before = audit.snapshot(m)
    changes = body.model_dump(exclude_unset=True, exclude={"reason"})
    for k, v in changes.items():
        setattr(m, k, v)
    if "planned_amount" in changes or "due_date" in changes:
        m.approval_status = "pending_approval"
        m.approved_by_id = None
        m.approved_at = None
    refresh_milestone_status(session, m)
    session.flush()
    audit.record_update(session, ctx, "payment_milestone", m, before, metadata={"deal_id": str(deal.id), "reason": body.reason})
    return m


def decide_milestone(
    session: Session, ctx: RequestContext, deal: Deal, milestone_id: uuid.UUID, decision: str, note: str | None
) -> PaymentMilestone:
    m = get_milestone(session, ctx, deal, milestone_id)
    if m.created_by_id == ctx.user_id and not ctx.is_system_admin:
        raise Forbidden("Milestones must be approved by someone other than their creator")
    before = m.approval_status
    m.approval_status = decision
    m.approved_by_id = ctx.user_id
    m.approved_at = utcnow()
    m.approval_note = note
    audit.record(
        session,
        ctx,
        "payment_milestone.decided",
        "deal",
        deal.id,
        changes={"approval_status": {"from": before, "to": decision}},
        metadata={"milestone_id": str(m.id), "note": note},
    )
    return m


def cancel_milestone(
    session: Session, ctx: RequestContext, deal: Deal, milestone_id: uuid.UUID, reason: str
) -> PaymentMilestone:
    m = get_milestone(session, ctx, deal, milestone_id)
    approved, pending = milestone_paid(session, m)
    if approved or pending:
        raise Conflict("Milestones with payments cannot be cancelled; reverse the payments first")
    m.status = "cancelled"
    audit.record(session, ctx, "payment_milestone.cancelled", "deal", deal.id, metadata={"milestone_id": str(m.id), "reason": reason})
    return m


def record_payment(session: Session, ctx: RequestContext, deal: Deal, body: PaymentIn) -> Payment:
    tenant_id = ctx.require_tenant()
    if body.milestone_id:
        m = get_milestone(session, ctx, deal, body.milestone_id)
        if m.status == "cancelled":
            raise Conflict("Cannot pay against a cancelled milestone")
        if m.approval_status != "approved":
            raise ValidationFailed("Milestone must be approved before payments are recorded against it")
    if body.receipt_document_id:
        doc = session.get(Document, body.receipt_document_id)
        if doc is None or doc.tenant_id != tenant_id or doc.deal_id != deal.id:
            raise NotFound("Receipt document not found on this deal")
    p = Payment(
        tenant_id=tenant_id,
        branch_id=deal.branch_id,
        deal_id=deal.id,
        currency=deal.currency,
        recorded_by_id=ctx.user_id,
        **body.model_dump(),
    )
    session.add(p)
    session.flush()
    audit.record(session, ctx, "payment.recorded", "deal", deal.id, changes={"payment": audit.snapshot(p)})
    return p


def decide_payment(
    session: Session, ctx: RequestContext, deal: Deal, payment_id: uuid.UUID, decision: str, note: str | None
) -> Payment:
    p = _get_payment(session, ctx, deal, payment_id)
    if p.status != "recorded":
        raise Conflict(f"Payment is {p.status}")
    if p.recorded_by_id == ctx.user_id and not ctx.is_system_admin:
        raise Forbidden("Payments must be approved by someone other than the recorder")
    if decision == "rejected" and not note:
        raise ValidationFailed("A note is required when rejecting a payment")
    p.status = decision
    p.approved_by_id = ctx.user_id
    p.approved_at = utcnow()
    p.decision_note = note
    _refresh_payment_milestone(session, p)
    audit.record(
        session,
        ctx,
        "payment.decided",
        "deal",
        deal.id,
        changes={"status": {"from": "recorded", "to": decision}},
        metadata={"payment_id": str(p.id), "note": note},
    )
    return p


def reverse_payment(session: Session, ctx: RequestContext, deal: Deal, payment_id: uuid.UUID, reason: str) -> Payment:
    p = _get_payment(session, ctx, deal, payment_id)
    if p.status == "reversed":
        raise Conflict("Payment is already reversed")
    before = p.status
    p.status = "reversed"
    p.reversal_reason = reason
    p.reversed_at = utcnow()
    p.reversed_by_id = ctx.user_id
    _refresh_payment_milestone(session, p)
    audit.record(
        session,
        ctx,
        "payment.reversed",
        "deal",
        deal.id,
        changes={"status": {"from": before, "to": "reversed"}},
        metadata={"payment_id": str(p.id), "reason": reason},
    )
    return p


def financial_summary(session: Session, deal: Deal) -> dict:
    milestones = session.scalars(
        select(PaymentMilestone)
        .where(PaymentMilestone.deal_id == deal.id, PaymentMilestone.tenant_id == deal.tenant_id)
        .order_by(PaymentMilestone.position, PaymentMilestone.due_date)
    ).all()
    payments = session.scalars(select(Payment).where(Payment.deal_id == deal.id, Payment.tenant_id == deal.tenant_id)).all()
    live = [m for m in milestones if m.status != "cancelled"]
    by_milestone = {m.id: m for m in milestones}

    paid = sum((p.amount for p in payments if p.status == "approved"), zero())
    pending = sum((p.amount for p in payments if p.status == "recorded"), zero())
    advance_planned = sum((m.planned_amount for m in live if m.kind in ADVANCE_KINDS), zero())
    advance_paid = sum(
        (p.amount for p in payments if p.status == "approved" and p.milestone_id and by_milestone[p.milestone_id].kind in ADVANCE_KINDS),
        zero(),
    )
    planned_total = sum((m.planned_amount for m in live), zero())
    basis = deal.negotiated_price if deal.negotiated_price is not None else deal.expected_price
    balance = (basis - paid) if basis is not None else None
    overdue = [m for m in live if m.status == "overdue" or (m.status in ("planned", "partially_paid") and m.due_date and m.due_date < date.today())]
    upcoming = sorted((m for m in live if m.status in ("planned", "partially_paid", "overdue") and m.due_date), key=lambda m: m.due_date)

    def s(v: Decimal | None) -> str | None:
        return format(v, "f") if v is not None else None

    return {
        "currency": deal.currency,
        "asking_price": s(deal.asking_price),
        "expected_price": s(deal.expected_price),
        "negotiated_price": s(deal.negotiated_price),
        "balance_basis": "negotiated_price" if deal.negotiated_price is not None else ("expected_price" if basis is not None else None),
        "planned_total": s(planned_total),
        "unplanned_amount": s(basis - planned_total) if basis is not None else None,
        "advance_planned": s(advance_planned),
        "advance_paid": s(advance_paid),
        "paid_total": s(paid),
        "pending_approval_total": s(pending),
        "balance_amount": s(balance),
        "overdue_milestones": len(overdue),
        "next_due": (
            {"milestone_id": str(upcoming[0].id), "label": upcoming[0].label, "due_date": upcoming[0].due_date.isoformat(),
             "planned_amount": s(upcoming[0].planned_amount)}
            if upcoming else None
        ),
    }


def _reassign_payments_branch(cascade: BranchCascadeContext) -> int:
    if not cascade.deal_ids:
        return 0
    changed = 0
    for model, label in ((PaymentMilestone, "payment_milestone"), (Payment, "payment")):
        rows = cascade.session.scalars(
            select(model).where(model.tenant_id == cascade.tenant_id, model.deal_id.in_(cascade.deal_ids))
        ).all()
        for row in rows:
            changed += move_to_branch(cascade.session, cascade.ctx, row, cascade.branch_id, label)
    return changed


register_branch_cascade(_reassign_payments_branch, order=20)
