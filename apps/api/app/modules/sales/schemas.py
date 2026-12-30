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


LeadStatus = Literal[
    "new",
    "contacted",
    "qualified",
    "visit_booked",
    "visit_completed",
    "under_negotiation",
    "cold",
    "converted",
    "booked",
    "lost",
]
LeadPriority = Literal["low", "medium", "high", "urgent"]


class LeadIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: str | None = None
    phone: str | None = None
    alt_phone: str | None = None
    source: str = "direct"
    primary_source: str = "manual"
    status: LeadStatus = "new"
    priority: LeadPriority = "low"
    broker_id: uuid.UUID | None = None
    broker_referral_code: str | None = None
    project_id: uuid.UUID | None = None
    assigned_to_id: uuid.UUID | None = None
    secondary_staff_id: uuid.UUID | None = None
    city: str | None = None
    budget: str | None = None
    listing_type: str | None = None
    construction_status: str | None = None
    property_type: str | None = None
    bhk_config: str | None = None
    tags: list[str] = Field(default_factory=list)
    is_walk_in: bool = False
    notes: str | None = None


class LeadUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    email: str | None = None
    phone: str | None = None
    alt_phone: str | None = None
    status: LeadStatus | None = None
    priority: LeadPriority | None = None
    primary_source: str | None = None
    assigned_to_id: uuid.UUID | None = None
    secondary_staff_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    city: str | None = None
    budget: str | None = None
    listing_type: str | None = None
    construction_status: str | None = None
    property_type: str | None = None
    bhk_config: str | None = None
    tags: list[str] | None = None
    pinned_fields: list[str] | None = None
    is_starred: bool | None = None
    notes: str | None = None


class LeadActivityIn(BaseModel):
    activity_type: Literal["call", "whatsapp", "email", "meeting", "note", "share_brochure"] = "call"
    occurred_at: datetime | None = None
    outcome: str | None = Field(default=None, max_length=40)
    summary: str = Field(min_length=1, max_length=4000)
    next_follow_up_at: datetime | None = None
    status: LeadStatus | None = None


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
    alt_phone: str | None = None
    source: str
    primary_source: str = "manual"
    status: str
    priority: str = "low"
    broker_id: uuid.UUID | None
    assigned_to_id: uuid.UUID | None
    secondary_staff_id: uuid.UUID | None = None
    project_id: uuid.UUID | None
    city: str | None = None
    budget: str | None = None
    listing_type: str | None = None
    construction_status: str | None = None
    property_type: str | None = None
    bhk_config: str | None = None
    tags: list[str] = Field(default_factory=list)
    pinned_fields: list[str] = Field(default_factory=lambda: ["stage", "budget", "project", "city"])
    is_starred: bool = False
    is_walk_in: bool = False
    latest_remark: str | None = None
    attribution_expires_at: datetime | None
    notes: str | None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class CallLogIn(BaseModel):
    lead_id: uuid.UUID | None = None
    lead_name: str | None = None
    phone: str = Field(min_length=4, max_length=40)
    direction: Literal["outgoing", "incoming"] = "outgoing"
    status: Literal["dialed", "answered", "not_answered", "missed"] = "dialed"
    duration_sec: int = Field(default=0, ge=0, le=86400)
    occurred_at: datetime | None = None
    before_stage: str | None = None
    after_stage: LeadStatus | None = None
    notes: str | None = None


class CallLogOut(ORMModel):
    id: uuid.UUID
    lead_id: uuid.UUID | None
    staff_id: uuid.UUID | None
    staff_name: str | None = None
    lead_name: str | None
    phone: str
    direction: str
    status: str
    duration_sec: int
    occurred_at: datetime
    before_stage: str | None
    after_stage: str | None
    notes: str | None


class StaffMemberOut(BaseModel):
    id: uuid.UUID
    display_name: str | None
    email: str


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
