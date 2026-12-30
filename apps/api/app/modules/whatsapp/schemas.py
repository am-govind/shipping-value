"""Pydantic schemas for WhatsApp Business, Templates, Broadcasts, Flow Builder, and Billing."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.core.money import Money
from app.core.schemas import ORMModel

TemplateCategory = Literal["MARKETING", "UTILITY", "AUTHENTICATION"]
TemplateHeaderType = Literal["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT"]
FlowCategory = Literal["incoming", "lead_added", "reminder", "stage_nurture"]
FlowRunMode = Literal["every_time", "once"]
BroadcastType = Literal["individual", "stage_nurturing"]


class AccountOut(ORMModel):
    id: uuid.UUID
    business_name: str
    waba_id: str | None
    phone_number_id: str | None
    display_phone_number: str | None
    webhook_verify_token: str
    has_access_token: bool = False
    has_app_secret: bool = False
    status: str
    connected_at: datetime | None
    auto_topup_enabled: bool
    credit_balance: Decimal
    used_credits: Decimal
    currency: str
    category_rates: dict
    profile_about: str | None
    profile_category: str | None


class AccountUpdateIn(BaseModel):
    business_name: str | None = Field(default=None, min_length=1, max_length=200)
    waba_id: str | None = Field(default=None, max_length=120)
    phone_number_id: str | None = Field(default=None, max_length=120)
    display_phone_number: str | None = Field(default=None, max_length=40)
    access_token: str | None = None
    app_secret: str | None = None
    webhook_verify_token: str | None = Field(default=None, min_length=4, max_length=120)
    auto_topup_enabled: bool | None = None
    currency: str | None = Field(default=None, max_length=8)
    profile_about: str | None = Field(default=None, max_length=300)
    profile_category: str | None = Field(default=None, max_length=120)
    disconnect: bool = False


class TemplateIn(BaseModel):
    name: str = Field(min_length=2, max_length=120, pattern=r"^[a-z0-9_]+$")
    category: TemplateCategory = "MARKETING"
    language: str = Field(default="en", min_length=2, max_length=16)
    header_type: TemplateHeaderType = "NONE"
    header_text: str | None = Field(default=None, max_length=300)
    header_media_url: str | None = None
    body_text: str = Field(min_length=1, max_length=4096)
    footer_text: str | None = Field(default=None, max_length=200)
    buttons: list[dict] = Field(default_factory=list)
    sample_values: list[str] = Field(default_factory=list)
    submit_to_meta: bool = False


class TemplateOut(ORMModel):
    id: uuid.UUID
    name: str
    category: str
    language: str
    status: str
    header_type: str
    header_text: str | None
    header_media_url: str | None
    body_text: str
    footer_text: str | None
    buttons: list
    variable_count: int
    sample_values: list
    meta_template_id: str | None
    last_synced_at: datetime | None
    updated_at: datetime


class FlowIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=500)
    category: FlowCategory = "incoming"
    trigger_type: str = "keyword_or_any"
    trigger_config: dict = Field(default_factory=dict)
    run_mode: FlowRunMode = "every_time"
    is_active: bool = False
    nodes: list[dict] = Field(default_factory=list)
    edges: list[dict] = Field(default_factory=list)


class FlowUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=500)
    category: FlowCategory | None = None
    trigger_type: str | None = None
    trigger_config: dict | None = None
    run_mode: FlowRunMode | None = None
    is_active: bool | None = None
    nodes: list[dict] | None = None
    edges: list[dict] | None = None


class FlowOut(ORMModel):
    id: uuid.UUID
    name: str
    description: str | None
    category: str
    trigger_type: str
    trigger_config: dict
    run_mode: str
    is_active: bool
    nodes: list
    edges: list
    entered_count: int
    sent_count: int
    created_at: datetime
    updated_at: datetime


class FlowGenerateIn(BaseModel):
    description: str = Field(min_length=5, max_length=4000)
    preset: str | None = None


class FlowSimulateIn(BaseModel):
    message: str = Field(default="", max_length=2000)
    session_state: dict = Field(default_factory=dict)


class BroadcastRecipientIn(BaseModel):
    phone: str = Field(min_length=5, max_length=40)
    name: str | None = None
    variables: list[str] = Field(default_factory=list)


class BroadcastIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    broadcast_type: BroadcastType = "individual"
    template_id: uuid.UUID
    recipients: list[BroadcastRecipientIn] = Field(default_factory=list)
    lead_ids: list[uuid.UUID] = Field(default_factory=list)
    variable_mapping: dict = Field(default_factory=dict)
    send_now: bool = True


class BroadcastEstimateIn(BaseModel):
    template_id: uuid.UUID
    recipient_count: int = Field(ge=0, le=100000)


class BroadcastOut(ORMModel):
    id: uuid.UUID
    name: str
    broadcast_type: str
    template_id: uuid.UUID
    template_name: str | None = None
    status: str
    scheduled_at: datetime | None
    sent_at: datetime | None
    total_recipients: int
    sent_count: int
    delivered_count: int
    failed_count: int
    estimated_cost: Decimal
    actual_cost: Decimal
    created_at: datetime


class ConversationStartIn(BaseModel):
    phone: str = Field(min_length=5, max_length=40)
    contact_name: str | None = None
    lead_id: uuid.UUID | None = None


class ConversationOut(ORMModel):
    id: uuid.UUID
    contact_phone: str
    contact_name: str | None
    lead_id: uuid.UUID | None
    last_message_at: datetime | None
    last_message_preview: str | None
    unread_count: int
    status: str
    window_expires_at: datetime | None


class SendMessageIn(BaseModel):
    body: str | None = Field(default=None, max_length=4096)
    template_id: uuid.UUID | None = None
    variables: list[str] = Field(default_factory=list)


class MessageOut(ORMModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    direction: str
    message_type: str
    body: str
    template_name: str | None
    meta_message_id: str | None
    status: str
    category: str | None
    cost: Decimal
    broadcast_id: uuid.UUID | None
    flow_id: uuid.UUID | None
    error_message: str | None
    created_at: datetime


class CreditsTopupIn(BaseModel):
    amount: Money = Field(gt=0, le=1000000)
    reference: str | None = Field(default=None, max_length=120)
    description: str = Field(default="WhatsApp credit top-up", max_length=300)


class TransactionOut(ORMModel):
    id: uuid.UUID
    kind: str
    amount: Decimal
    balance_after: Decimal
    category: str | None
    description: str
    reference: str | None
    broadcast_id: uuid.UUID | None
    message_id: uuid.UUID | None
    created_at: datetime
