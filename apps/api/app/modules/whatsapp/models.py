"""SQLAlchemy models for the Meta WhatsApp Business, Automation Flow, Broadcast, and Billing module."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TenantScopedMixin, TimestampMixin


class WhatsAppAccount(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_accounts"
    __table_args__ = (
        UniqueConstraint("tenant_id", name="uq_whatsapp_account_tenant"),
    )

    business_name: Mapped[str] = mapped_column(String(200), default="LandForge CRM")
    waba_id: Mapped[str | None] = mapped_column(String(120), index=True)
    phone_number_id: Mapped[str | None] = mapped_column(String(120), index=True)
    display_phone_number: Mapped[str | None] = mapped_column(String(40))
    access_token: Mapped[str | None] = mapped_column(Text)
    app_secret: Mapped[str | None] = mapped_column(String(200))
    webhook_verify_token: Mapped[str] = mapped_column(String(120), default="landcrm-meta-verify")
    status: Mapped[str] = mapped_column(String(24), default="disconnected")  # disconnected | connected | error
    connected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    auto_topup_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    credit_balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"))
    used_credits: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"))
    currency: Mapped[str] = mapped_column(String(8), default="INR")
    category_rates: Mapped[dict] = mapped_column(
        JSON,
        default=lambda: {"MARKETING": "0.90", "UTILITY": "0.15", "AUTHENTICATION": "0.15"},
    )
    profile_about: Mapped[str | None] = mapped_column(String(300))
    profile_category: Mapped[str | None] = mapped_column(String(120))


class WhatsAppTemplate(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_templates"
    __table_args__ = (
        UniqueConstraint("tenant_id", "name", "language", name="uq_whatsapp_template_name_lang"),
    )

    name: Mapped[str] = mapped_column(String(120), index=True)
    category: Mapped[str] = mapped_column(String(32), default="MARKETING")  # MARKETING | UTILITY | AUTHENTICATION
    language: Mapped[str] = mapped_column(String(16), default="en")
    status: Mapped[str] = mapped_column(String(24), default="APPROVED")  # APPROVED | PENDING | REJECTED
    header_type: Mapped[str] = mapped_column(String(24), default="NONE")  # NONE | TEXT | IMAGE | VIDEO | DOCUMENT
    header_text: Mapped[str | None] = mapped_column(String(300))
    header_media_url: Mapped[str | None] = mapped_column(Text)
    body_text: Mapped[str] = mapped_column(Text)
    footer_text: Mapped[str | None] = mapped_column(String(200))
    buttons: Mapped[list] = mapped_column(JSON, default=list)
    variable_count: Mapped[int] = mapped_column(Integer, default=0)
    sample_values: Mapped[list] = mapped_column(JSON, default=list)
    meta_template_id: Mapped[str | None] = mapped_column(String(120))
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WhatsAppFlow(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_flows"

    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(String(500))
    category: Mapped[str] = mapped_column(String(32), default="incoming")  # incoming | lead_added | reminder | stage_nurture
    trigger_type: Mapped[str] = mapped_column(String(40), default="keyword_or_any")
    trigger_config: Mapped[dict] = mapped_column(JSON, default=dict)
    run_mode: Mapped[str] = mapped_column(String(20), default="every_time")  # every_time | once
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    nodes: Mapped[list] = mapped_column(JSON, default=list)
    edges: Mapped[list] = mapped_column(JSON, default=list)
    entered_count: Mapped[int] = mapped_column(Integer, default=0)
    sent_count: Mapped[int] = mapped_column(Integer, default=0)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))


class WhatsAppFlowExecution(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_flow_executions"
    __table_args__ = (
        Index("ix_wa_flow_exec_phone", "tenant_id", "contact_phone", "status"),
    )

    flow_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("whatsapp_flows.id", ondelete="CASCADE"), index=True)
    contact_phone: Mapped[str] = mapped_column(String(40))
    lead_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("sales_leads.id", ondelete="SET NULL"), index=True)
    current_node_id: Mapped[str | None] = mapped_column(String(80))
    variables: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(24), default="active")  # active | waiting_reply | completed | failed
    last_step_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WhatsAppBroadcast(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_broadcasts"

    name: Mapped[str] = mapped_column(String(200))
    broadcast_type: Mapped[str] = mapped_column(String(32), default="individual")  # individual | stage_nurturing
    template_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("whatsapp_templates.id", ondelete="RESTRICT"), index=True)
    status: Mapped[str] = mapped_column(String(24), default="draft")  # draft | scheduled | sending | sent | failed
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    total_recipients: Mapped[int] = mapped_column(Integer, default=0)
    sent_count: Mapped[int] = mapped_column(Integer, default=0)
    delivered_count: Mapped[int] = mapped_column(Integer, default=0)
    failed_count: Mapped[int] = mapped_column(Integer, default=0)
    estimated_cost: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"))
    actual_cost: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"))
    recipients: Mapped[list] = mapped_column(JSON, default=list)  # [{phone, name, vars?}]
    variable_mapping: Mapped[dict] = mapped_column(JSON, default=dict)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))


class WhatsAppConversation(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_conversations"
    __table_args__ = (
        UniqueConstraint("tenant_id", "contact_phone", name="uq_whatsapp_conv_phone"),
    )

    contact_phone: Mapped[str] = mapped_column(String(40), index=True)
    contact_name: Mapped[str | None] = mapped_column(String(200))
    lead_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("sales_leads.id", ondelete="SET NULL"), index=True)
    last_message_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    last_message_preview: Mapped[str | None] = mapped_column(String(300))
    unread_count: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="open")  # open | closed
    window_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WhatsAppMessage(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_messages"
    __table_args__ = (
        Index("ix_wa_msg_conv_created", "tenant_id", "conversation_id", "created_at"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("whatsapp_conversations.id", ondelete="CASCADE"), index=True
    )
    direction: Mapped[str] = mapped_column(String(16))  # inbound | outbound
    message_type: Mapped[str] = mapped_column(String(24), default="text")  # text | template | interactive | image | document
    body: Mapped[str] = mapped_column(Text)
    template_name: Mapped[str | None] = mapped_column(String(120))
    meta_message_id: Mapped[str | None] = mapped_column(String(120), index=True)
    status: Mapped[str] = mapped_column(String(24), default="sent")  # queued | sent | delivered | read | failed
    category: Mapped[str | None] = mapped_column(String(32))  # MARKETING | UTILITY | AUTHENTICATION | SERVICE
    cost: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"))
    broadcast_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("whatsapp_broadcasts.id", ondelete="SET NULL"), index=True
    )
    flow_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("whatsapp_flows.id", ondelete="SET NULL"), index=True
    )
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    error_message: Mapped[str | None] = mapped_column(String(500))


class WhatsAppTransaction(IdMixin, TimestampMixin, TenantScopedMixin, Base):
    __tablename__ = "whatsapp_transactions"
    __table_args__ = (
        Index("ix_wa_tx_tenant_created", "tenant_id", "created_at"),
    )

    kind: Mapped[str] = mapped_column(String(24))  # credit_topup | message_debit | refund
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    balance_after: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    category: Mapped[str | None] = mapped_column(String(32))  # MARKETING | UTILITY | AUTHENTICATION
    description: Mapped[str] = mapped_column(String(300))
    reference: Mapped[str | None] = mapped_column(String(120))
    broadcast_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("whatsapp_broadcasts.id", ondelete="SET NULL"), index=True
    )
    message_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("whatsapp_messages.id", ondelete="SET NULL"), index=True
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
