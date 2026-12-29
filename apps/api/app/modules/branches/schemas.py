import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.core.schemas import ORMModel


class BranchCreate(BaseModel):
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=200)
    address: str | None = None
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=320)


class BranchUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    address: str | None = None
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=320)
    is_active: bool | None = None


class PropertyAssignmentIn(BaseModel):
    property_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)


class BranchOut(ORMModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    code: str
    name: str
    address: str | None
    phone: str | None
    email: str | None
    is_active: bool


class AssignmentOut(BaseModel):
    id: uuid.UUID
    unit_id: uuid.UUID
    salesperson_user_id: uuid.UUID
    branch_id: uuid.UUID
    assigned_by_id: uuid.UUID
    assigned_at: datetime


class SalespersonOut(BaseModel):
    membership_id: uuid.UUID
    id: uuid.UUID
    email: str
    display_name: str | None
