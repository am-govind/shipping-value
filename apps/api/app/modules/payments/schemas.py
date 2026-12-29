import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.core.money import Money
from app.core.schemas import ORMModel

Kind = Literal["token", "advance", "installment", "final", "other"]
Mode = Literal["bank_transfer", "cheque", "demand_draft", "upi", "cash", "other"]


class MilestoneIn(BaseModel):
    kind: Kind
    label: str = Field(min_length=1, max_length=200)
    planned_amount: Money = Field(gt=0)
    due_date: date | None = None
    position: int = 0
    payee_owner_id: uuid.UUID | None = None
    notes: str | None = None


class MilestoneUpdate(BaseModel):
    label: str | None = None
    planned_amount: Money | None = Field(default=None, gt=0)
    due_date: date | None = None
    position: int | None = None
    notes: str | None = None
    reason: str = Field(min_length=3)


class MilestoneOut(ORMModel):
    id: uuid.UUID
    deal_id: uuid.UUID
    kind: str
    label: str
    position: int
    planned_amount: Money
    currency: str
    due_date: date | None
    status: str
    approval_status: str
    approved_by_id: uuid.UUID | None
    approved_at: datetime | None
    approval_note: str | None
    payee_owner_id: uuid.UUID | None
    notes: str | None
    created_by_id: uuid.UUID | None
    created_at: datetime


class PaymentIn(BaseModel):
    milestone_id: uuid.UUID | None = None
    amount: Money = Field(gt=0)
    paid_on: date
    mode: Mode
    reference: str | None = None
    payee_owner_id: uuid.UUID | None = None
    receipt_document_id: uuid.UUID | None = None
    notes: str | None = None


class PaymentOut(ORMModel):
    id: uuid.UUID
    deal_id: uuid.UUID
    milestone_id: uuid.UUID | None
    amount: Money
    currency: str
    paid_on: date
    mode: str
    reference: str | None
    payee_owner_id: uuid.UUID | None
    receipt_document_id: uuid.UUID | None
    status: str
    recorded_by_id: uuid.UUID
    approved_by_id: uuid.UUID | None
    approved_at: datetime | None
    decision_note: str | None
    reversal_reason: str | None
    reversed_at: datetime | None
    notes: str | None
    created_at: datetime


class DecisionIn(BaseModel):
    decision: Literal["approved", "rejected"]
    note: str | None = None


class ReverseIn(BaseModel):
    reason: str = Field(min_length=3)
