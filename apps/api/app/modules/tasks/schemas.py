import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.core.schemas import ORMModel

Status = Literal["open", "in_progress", "blocked", "done", "cancelled"]
Priority = Literal["low", "medium", "high", "urgent"]


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    description: str | None = None
    priority: Priority = "medium"
    due_date: date | None = None
    assignee_id: uuid.UUID | None = None
    property_id: uuid.UUID | None = None
    deal_id: uuid.UUID | None = None
    deal_stage_id: uuid.UUID | None = None
    site_visit_id: uuid.UUID | None = None
    client_ref: str | None = Field(default=None, max_length=64)


class TaskUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    status: Status | None = None
    priority: Priority | None = None
    due_date: date | None = None
    assignee_id: uuid.UUID | None = None


class TaskOut(ORMModel):
    id: uuid.UUID
    title: str
    description: str | None
    status: str
    priority: str
    due_date: date | None
    assignee_id: uuid.UUID | None
    property_id: uuid.UUID | None
    deal_id: uuid.UUID | None
    deal_stage_id: uuid.UUID | None
    site_visit_id: uuid.UUID | None
    completed_at: datetime | None
    created_by_id: uuid.UUID | None
    client_ref: str | None
    created_at: datetime
    updated_at: datetime
