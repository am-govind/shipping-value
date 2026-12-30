import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, JSON, Numeric, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import ActorMixin, Base, IdMixin, MeasureType, TenantScopedMixin, TimestampMixin, utcnow, uuid_fk


class Project(IdMixin, TimestampMixin, TenantScopedMixin, ActorMixin, Base):
    __tablename__ = "projects"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    __table_args__ = (UniqueConstraint("tenant_id", "code", name="uq_project_tenant_code"),)

    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(200))
    source_deal_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("deals.id"), unique=True)
    property_id: Mapped[uuid.UUID | None] = uuid_fk("properties.id")
    rera_number: Mapped[str | None] = mapped_column(String(80))
    project_type: Mapped[str] = mapped_column(String(40), default="residential")
    status: Mapped[str] = mapped_column(String(30), default="planning", index=True)
    address: Mapped[str | None] = mapped_column(Text)


class SalesUnit(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "sales_units"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    __table_args__ = (UniqueConstraint("project_id", "unit_number", name="uq_sales_unit_project_number"),)

    project_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    unit_number: Mapped[str] = mapped_column(String(40))
    unit_type: Mapped[str] = mapped_column(String(40))
    area_sqft: Mapped[Decimal] = mapped_column(MeasureType)
    base_price: Mapped[Decimal] = mapped_column()
    plc_charges: Mapped[Decimal] = mapped_column(default=Decimal("0"))
    status: Mapped[str] = mapped_column(String(20), default="available", index=True)
    lock_version: Mapped[int] = mapped_column(Integer, default=0)


class Broker(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "brokers"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"), index=True)
    __table_args__ = (
        UniqueConstraint("tenant_id", "referral_code", name="uq_broker_referral_code"),
        UniqueConstraint("tenant_id", "user_id", name="uq_broker_tenant_user"),
    )

    name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(320), index=True)
    phone: Mapped[str | None] = mapped_column(String(40))
    rera_number: Mapped[str | None] = mapped_column(String(100))
    commission_percent: Mapped[Decimal] = mapped_column(default=Decimal("0"))
    referral_code: Mapped[str] = mapped_column(String(40))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    bank_details: Mapped[dict] = mapped_column(default=dict)


class Lead(IdMixin, TimestampMixin, TenantScopedMixin, ActorMixin, Base):
    __tablename__ = "sales_leads"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)

    name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(320), index=True)
    phone: Mapped[str | None] = mapped_column(String(40), index=True)
    alt_phone: Mapped[str | None] = mapped_column(String(40))
    source: Mapped[str] = mapped_column(String(40), default="direct")
    primary_source: Mapped[str] = mapped_column(String(40), default="manual")
    status: Mapped[str] = mapped_column(String(30), default="new", index=True)
    priority: Mapped[str] = mapped_column(String(20), default="low", index=True)
    broker_id: Mapped[uuid.UUID | None] = uuid_fk("brokers.id")
    assigned_to_id: Mapped[uuid.UUID | None] = uuid_fk("users.id")
    secondary_staff_id: Mapped[uuid.UUID | None] = uuid_fk("users.id")
    project_id: Mapped[uuid.UUID | None] = uuid_fk("projects.id")
    city: Mapped[str | None] = mapped_column(String(120))
    budget: Mapped[str | None] = mapped_column(String(120))
    listing_type: Mapped[str | None] = mapped_column(String(24))  # buy | rent
    construction_status: Mapped[str | None] = mapped_column(String(32))  # under_construction | ready_to_move
    property_type: Mapped[str | None] = mapped_column(String(40))  # residential | commercial | plot | villa
    bhk_config: Mapped[str | None] = mapped_column(String(40))
    tags: Mapped[list] = mapped_column(JSON, default=list)
    pinned_fields: Mapped[list] = mapped_column(JSON, default=lambda: ["stage", "budget", "project", "city"])
    is_starred: Mapped[bool] = mapped_column(Boolean, default=False)
    is_walk_in: Mapped[bool] = mapped_column(Boolean, default=False)
    latest_remark: Mapped[str | None] = mapped_column(String(400))
    attribution_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class LeadActivity(IdMixin, TimestampMixin, TenantScopedMixin, ActorMixin, Base):
    __tablename__ = "sales_lead_activities"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)

    lead_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_leads.id", ondelete="CASCADE"), index=True)
    activity_type: Mapped[str] = mapped_column(String(30), default="call", index=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    outcome: Mapped[str | None] = mapped_column(String(40))
    summary: Mapped[str] = mapped_column(Text)
    next_follow_up_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status_after: Mapped[str | None] = mapped_column(String(30))


class InventoryReservation(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "inventory_reservations"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)

    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_units.id", ondelete="CASCADE"), index=True)
    lead_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_leads.id"), index=True)
    broker_id: Mapped[uuid.UUID | None] = uuid_fk("brokers.id")
    reserved_by_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id"))
    token_amount: Mapped[Decimal] = mapped_column()
    receipt_reference: Mapped[str] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    reviewed_by_id: Mapped[uuid.UUID | None] = uuid_fk("users.id")
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CallLog(IdMixin, TimestampMixin, TenantScopedMixin, ActorMixin, Base):
    __tablename__ = "sales_call_logs"
    __table_args__ = (
        Index("ix_sales_call_logs_tenant_occurred", "tenant_id", "occurred_at"),
    )

    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    lead_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("sales_leads.id", ondelete="SET NULL"), index=True)
    staff_id: Mapped[uuid.UUID | None] = uuid_fk("users.id")
    lead_name: Mapped[str | None] = mapped_column(String(200))
    phone: Mapped[str] = mapped_column(String(40), index=True)
    direction: Mapped[str] = mapped_column(String(20), default="outgoing")  # outgoing | incoming
    status: Mapped[str] = mapped_column(String(24), default="dialed", index=True)  # dialed | answered | not_answered | missed
    duration_sec: Mapped[int] = mapped_column(Integer, default=0)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    before_stage: Mapped[str | None] = mapped_column(String(40))
    after_stage: Mapped[str | None] = mapped_column(String(40))
    notes: Mapped[str | None] = mapped_column(Text)


class Booking(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "sales_bookings"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    __table_args__ = (UniqueConstraint("reservation_id", name="uq_booking_reservation"),)

    reservation_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("inventory_reservations.id"))
    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_units.id"), index=True)
    lead_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_leads.id"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="booked", index=True)
    booked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    agreement_reference: Mapped[str | None] = mapped_column(String(100))


class PaymentMilestone(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "project_payment_milestones"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    __table_args__ = (UniqueConstraint("project_id", "key", name="uq_payment_milestone_project_key"),)

    project_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    unit_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("sales_units.id", ondelete="CASCADE"), index=True)
    lead_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("sales_leads.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(120))
    percentage: Mapped[Decimal] = mapped_column()
    position: Mapped[int] = mapped_column(Integer, default=0)
    trigger: Mapped[str] = mapped_column(String(30), default="booking")
    due_date: Mapped[date | None] = mapped_column(Date)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DemandNote(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "buyer_demand_notes"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    __table_args__ = (UniqueConstraint("booking_id", "milestone_key", name="uq_demand_booking_milestone"),)

    booking_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_bookings.id", ondelete="CASCADE"), index=True)
    milestone_key: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(200))
    principal_amount: Mapped[Decimal] = mapped_column()
    tax_amount: Mapped[Decimal] = mapped_column(default=Decimal("0"))
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(20), default="due", index=True)


class BuyerPaymentReceipt(IdMixin, TimestampMixin, TenantScopedMixin, ActorMixin, Base):
    __tablename__ = "buyer_payment_receipts"
    branch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("branches.id", ondelete="SET NULL"), index=True)

    demand_note_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("buyer_demand_notes.id"), index=True)
    amount: Mapped[Decimal] = mapped_column()
    paid_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    mode: Mapped[str] = mapped_column(String(30))
    reference: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(20), default="recorded", index=True)
    reviewed_by_id: Mapped[uuid.UUID | None] = uuid_fk("users.id")
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_note: Mapped[str | None] = mapped_column(Text)


class BrokerCommission(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "broker_commissions"
    __table_args__ = (UniqueConstraint("booking_id", name="uq_broker_commission_booking"),)

    broker_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("brokers.id", ondelete="CASCADE"), index=True)
    booking_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_bookings.id", ondelete="CASCADE"), index=True)
    unit_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_units.id", ondelete="CASCADE"))
    lead_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("sales_leads.id", ondelete="CASCADE"))
    base_amount: Mapped[Decimal] = mapped_column(Numeric(16, 2))
    commission_percent: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    commission_amount: Mapped[Decimal] = mapped_column(Numeric(16, 2))
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)  # pending | approved | paid
    payout_reference: Mapped[str | None] = mapped_column(String(120))
    approved_by_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    paid_by_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
