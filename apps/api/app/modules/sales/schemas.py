import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.core.money import Money
from app.core.schemas import ORMModel


class ProjectIn(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    name: str = Field(min_length=2, max_length=200)
    property_id: uuid.UUID | None = None
    rera_number: str | None = None
    project_type: str = "residential"
    address: str | None = None


class ProjectFromDealIn(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    name: str = Field(min_length=2, max_length=200)
    rera_number: str | None = None
    project_type: str = "residential"
    address: str | None = None


class ProjectOut(ORMModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID | None
    code: str
    name: str
    source_deal_id: uuid.UUID | None
    property_id: uuid.UUID | None
    rera_number: str | None
    project_type: str
    status: str
    address: str | None


class UnitIn(BaseModel):
    unit_number: str = Field(min_length=1, max_length=40)
    unit_type: str = "plot"
    area_sqft: Decimal = Field(gt=0)
    base_price: Money = Field(ge=0)
    plc_charges: Money = Field(default=Decimal("0.00"), ge=0)


class UnitOut(ORMModel):
    id: uuid.UUID
    project_id: uuid.UUID
    branch_id: uuid.UUID | None
    unit_number: str
    unit_type: str
    area_sqft: Decimal
    base_price: Decimal
    plc_charges: Decimal
    status: str
    lock_version: int


class BrokerIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: str | None = None
    phone: str | None = None
    rera_number: str | None = None
    commission_percent: Money = Field(default=Decimal("0.00"), ge=0, le=100)
    referral_code: str = Field(min_length=3, max_length=40)
    bank_details: dict = Field(default_factory=dict)


class BrokerOut(ORMModel):
    id: uuid.UUID
    branch_id: uuid.UUID | None
    user_id: uuid.UUID | None = None
    name: str
    email: str | None
    phone: str | None
    rera_number: str | None
    commission_percent: Decimal
    referral_code: str
    is_active: bool


class BrokerInviteIn(BaseModel):
    email: str | None = None


class CommissionOut(ORMModel):
    id: uuid.UUID
    broker_id: uuid.UUID
    broker_name: str | None = None
    booking_id: uuid.UUID
    unit_id: uuid.UUID
    unit_number: str | None = None
    project_name: str | None = None
    lead_id: uuid.UUID
    lead_name: str | None = None
    base_amount: Decimal
    commission_percent: Decimal
    commission_amount: Decimal
    status: str
    payout_reference: str | None = None
    approved_at: datetime | None = None
    paid_at: datetime | None = None
    created_at: datetime


class CommissionPayIn(BaseModel):
    payout_reference: str = Field(min_length=2, max_length=120)


class PartnerLeadIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: str | None = None
    phone: str | None = None
    project_id: uuid.UUID | None = None
    notes: str | None = None


class PartnerLeadUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    email: str | None = None
    phone: str | None = None
    project_id: uuid.UUID | None = None
    notes: str | None = None


class LeadIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: str | None = None
    phone: str | None = None
    source: str = "direct"
    broker_id: uuid.UUID | None = None
    broker_referral_code: str | None = None
    project_id: uuid.UUID | None = None
    assigned_to_id: uuid.UUID | None = None
    notes: str | None = None


class LeadUpdateIn(BaseModel):
    status: Literal["new", "contacted", "qualified", "converted", "booked", "lost"] | None = None
    assigned_to_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    notes: str | None = None


class LeadActivityIn(BaseModel):
    activity_type: Literal["call", "whatsapp", "email", "meeting", "note"] = "call"
    occurred_at: datetime | None = None
    outcome: str | None = Field(default=None, max_length=40)
    summary: str = Field(min_length=1, max_length=4000)
    next_follow_up_at: datetime | None = None
    status: Literal["new", "contacted", "qualified", "converted", "booked", "lost"] | None = None


class LeadActivityOut(ORMModel):
    id: uuid.UUID
    lead_id: uuid.UUID
    activity_type: str
    occurred_at: datetime
    outcome: str | None
    summary: str
    next_follow_up_at: datetime | None
    status_after: str | None
    created_by_id: uuid.UUID | None
    created_by_name: str | None = None
    created_at: datetime


class LeadOut(ORMModel):
    id: uuid.UUID
    name: str
    email: str | None
    phone: str | None
    source: str
    status: str
    broker_id: uuid.UUID | None
    assigned_to_id: uuid.UUID | None
    project_id: uuid.UUID | None
    attribution_expires_at: datetime | None
    notes: str | None


class ReservationIn(BaseModel):
    lead_id: uuid.UUID
    token_amount: Money = Field(gt=0)
    receipt_reference: str = Field(min_length=2, max_length=100)


class ReservationOut(ORMModel):
    id: uuid.UUID
    unit_id: uuid.UUID
    lead_id: uuid.UUID
    broker_id: uuid.UUID | None
    token_amount: Decimal
    receipt_reference: str
    status: str
    expires_at: datetime


class ReservationDecision(BaseModel):
    approve: bool


class BookingOut(ORMModel):
    id: uuid.UUID
    reservation_id: uuid.UUID
    unit_id: uuid.UUID
    lead_id: uuid.UUID
    status: str
    booked_at: datetime
    agreement_reference: str | None


class MilestoneIn(BaseModel):
    key: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=120)
    percentage: Money = Field(gt=0, le=100)
    position: int = 0
    trigger: Literal["booking", "construction"] = "construction"
    due_date: date
    unit_id: uuid.UUID | None = None
    lead_id: uuid.UUID | None = None


class MilestoneUpdate(BaseModel):
    key: str | None = Field(default=None, min_length=2, max_length=40)
    name: str | None = Field(default=None, min_length=2, max_length=120)
    percentage: Money | None = Field(default=None, gt=0, le=100)
    position: int | None = None
    trigger: Literal["booking", "construction"] | None = None
    due_date: date | None = None
    unit_id: uuid.UUID | None = None
    lead_id: uuid.UUID | None = None


class MilestoneOut(ORMModel):
    id: uuid.UUID
    project_id: uuid.UUID
    unit_id: uuid.UUID | None
    lead_id: uuid.UUID | None
    key: str
    name: str
    percentage: Decimal
    position: int
    trigger: str
    due_date: date | None
    completed_at: datetime | None
    has_demand_notes: bool = False


class DemandNoteOut(ORMModel):
    id: uuid.UUID
    booking_id: uuid.UUID
    milestone_key: str
    description: str
    principal_amount: Decimal
    tax_amount: Decimal
    due_at: datetime
    status: str


class DemandNoteListOut(DemandNoteOut):
    project_id: uuid.UUID
    unit_number: str
    buyer_name: str


class BuyerReceiptIn(BaseModel):
    amount: Money = Field(gt=0)
    mode: Literal["bank_transfer", "cheque", "upi", "cash", "other"]
    reference: str = Field(min_length=2, max_length=120)


class BuyerReceiptDecision(BaseModel):
    approve: bool
    note: str | None = None


class BuyerReceiptOut(ORMModel):
    id: uuid.UUID
    demand_note_id: uuid.UUID
    amount: Decimal
    paid_at: datetime
    mode: str
    reference: str
    status: str
    reviewed_by_id: uuid.UUID | None
    reviewed_at: datetime | None
    review_note: str | None


class LeadImportErrorOut(BaseModel):
    row: int
    kind: str
    reason: str


class LeadImportResultOut(BaseModel):
    filename: str
    total_rows: int
    created: int
    skipped: int
    failed: int
    errors: list[LeadImportErrorOut] = Field(default_factory=list)
    errors_truncated: bool = False


class LeadImportJobOut(BaseModel):
    id: uuid.UUID
    status: str
    filename: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
    last_error: str | None = None
    result: LeadImportResultOut | None = None
