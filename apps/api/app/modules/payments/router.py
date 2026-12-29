import uuid

from fastapi import APIRouter
from sqlalchemy import select

from app.core.deps import DB, requires
from app.core.permissions import P
from app.modules.deals.access import get_visible_deal
from app.modules.payments import service
from app.modules.payments.models import Payment, PaymentMilestone
from app.modules.payments.schemas import (
    DecisionIn,
    MilestoneIn,
    MilestoneOut,
    MilestoneUpdate,
    PaymentIn,
    PaymentOut,
    ReverseIn,
)

router = APIRouter(tags=["payments"])


@router.get("/deals/{deal_id}/financials")
def deal_financials(deal_id: uuid.UUID, db: DB, ctx=requires(P.PAYMENT_READ)):
    return service.financial_summary(db, get_visible_deal(db, deal_id, ctx))


@router.get("/deals/{deal_id}/payment-milestones", response_model=list[MilestoneOut])
def list_milestones(deal_id: uuid.UUID, db: DB, ctx=requires(P.PAYMENT_READ)):
    deal = get_visible_deal(db, deal_id, ctx)
    return list(db.scalars(select(PaymentMilestone).where(PaymentMilestone.deal_id == deal.id).order_by(PaymentMilestone.position, PaymentMilestone.due_date)))


@router.post("/deals/{deal_id}/payment-milestones", response_model=MilestoneOut, status_code=201)
def create_milestone(deal_id: uuid.UUID, body: MilestoneIn, db: DB, ctx=requires(P.PAYMENT_WRITE)):
    deal = get_visible_deal(db, deal_id, ctx)
    return service.create_milestone(db, ctx, deal, body)


@router.patch("/deals/{deal_id}/payment-milestones/{milestone_id}", response_model=MilestoneOut)
def update_milestone(deal_id: uuid.UUID, milestone_id: uuid.UUID, body: MilestoneUpdate, db: DB, ctx=requires(P.PAYMENT_WRITE)):
    deal = get_visible_deal(db, deal_id, ctx)
    return service.update_milestone(db, ctx, deal, milestone_id, body)


@router.post("/deals/{deal_id}/payment-milestones/{milestone_id}/decision", response_model=MilestoneOut)
def decide_milestone(deal_id: uuid.UUID, milestone_id: uuid.UUID, body: DecisionIn, db: DB, ctx=requires(P.PAYMENT_APPROVE)):
    deal = get_visible_deal(db, deal_id, ctx)
    return service.decide_milestone(db, ctx, deal, milestone_id, body.decision, body.note)


@router.post("/deals/{deal_id}/payment-milestones/{milestone_id}/cancel", response_model=MilestoneOut)
def cancel_milestone(deal_id: uuid.UUID, milestone_id: uuid.UUID, body: ReverseIn, db: DB, ctx=requires(P.PAYMENT_APPROVE)):
    deal = get_visible_deal(db, deal_id, ctx)
    return service.cancel_milestone(db, ctx, deal, milestone_id, body.reason)


@router.get("/deals/{deal_id}/payments", response_model=list[PaymentOut])
def list_payments(deal_id: uuid.UUID, db: DB, ctx=requires(P.PAYMENT_READ)):
    deal = get_visible_deal(db, deal_id, ctx)
    return list(db.scalars(select(Payment).where(Payment.deal_id == deal.id).order_by(Payment.paid_on, Payment.created_at)))


@router.post("/deals/{deal_id}/payments", response_model=PaymentOut, status_code=201)
def record_payment(deal_id: uuid.UUID, body: PaymentIn, db: DB, ctx=requires(P.PAYMENT_WRITE)):
    deal = get_visible_deal(db, deal_id, ctx)
    return service.record_payment(db, ctx, deal, body)


@router.post("/deals/{deal_id}/payments/{payment_id}/decision", response_model=PaymentOut)
def decide_payment(deal_id: uuid.UUID, payment_id: uuid.UUID, body: DecisionIn, db: DB, ctx=requires(P.PAYMENT_APPROVE)):
    deal = get_visible_deal(db, deal_id, ctx)
    return service.decide_payment(db, ctx, deal, payment_id, body.decision, body.note)


@router.post("/deals/{deal_id}/payments/{payment_id}/reverse", response_model=PaymentOut)
def reverse_payment(deal_id: uuid.UUID, payment_id: uuid.UUID, body: ReverseIn, db: DB, ctx=requires(P.PAYMENT_APPROVE)):
    deal = get_visible_deal(db, deal_id, ctx)
    return service.reverse_payment(db, ctx, deal, payment_id, body.reason)
