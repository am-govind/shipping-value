"""Pydantic schemas for Integrations Hub."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class IntegrationOut(BaseModel):
    provider: str
    name: str
    category: str
    method: str
    description: str
    status: str
    is_active: bool
    webhook_url: str
    webhook_secret: str
    has_credentials: bool
    credential_fields: list[dict]
    default_branch_id: uuid.UUID | None = None
    default_project_id: uuid.UUID | None = None
    default_assignee_id: uuid.UUID | None = None
    last_synced_at: datetime | None = None
    leads_captured: int = 0
    last_error: str | None = None


class IntegrationUpdateIn(BaseModel):
    is_active: bool | None = None
    credentials: dict[str, str] | None = None
    default_branch_id: uuid.UUID | None = None
    default_project_id: uuid.UUID | None = None
    default_assignee_id: uuid.UUID | None = None
    regenerate_secret: bool = False


class IntegrationLogOut(BaseModel):
    id: uuid.UUID
    provider: str
    direction: str
    status: str
    lead_id: uuid.UUID | None = None
    external_id: str | None = None
    payload_preview: str | None = None
    error: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class IntegrationTestOut(BaseModel):
    ok: bool
    lead_id: uuid.UUID | None = None
    message: str
