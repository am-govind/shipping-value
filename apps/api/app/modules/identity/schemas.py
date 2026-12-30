import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field

from app.core.schemas import ORMModel


class TenantCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,78}$")
    country_code: str = "IN"
    default_currency: str = "INR"
    admin_email: EmailStr | None = None


class TenantStatusUpdate(BaseModel):
    is_active: bool


class TenantOut(ORMModel):
    id: uuid.UUID
    name: str
    slug: str
    country_code: str
    default_currency: str
    is_active: bool
    settings: dict


class PlatformTenantAdminOut(BaseModel):
    tenant_id: uuid.UUID
    tenant_name: str
    membership_id: uuid.UUID | None = None
    invitation_id: uuid.UUID | None = None
    email: str
    display_name: str | None = None
    is_active: bool | None = None
    can_reactivate: bool = False
    accepted_at: datetime | None = None
    created_at: datetime | None = None


class PlatformTenantAdminInvite(BaseModel):
    email: EmailStr


class PlatformTenantAdminUpdate(BaseModel):
    is_tenant_admin: bool


class TenantSettingsUpdate(BaseModel):
    settings: dict


class TenantFeaturesUpdate(BaseModel):
    features: dict[str, bool]


class MembershipSummary(BaseModel):
    tenant_id: uuid.UUID
    tenant_name: str
    branch_id: uuid.UUID | None = None
    role_keys: list[str]
    role_ids: list[uuid.UUID] = Field(default_factory=list)


class MeOut(BaseModel):
    id: uuid.UUID
    email: str | None
    display_name: str | None
    phone: str | None = None
    title: str | None = None
    is_system_admin: bool
    tenant_id: uuid.UUID | None
    branch_id: uuid.UUID | None = None
    active_branch_id: uuid.UUID | None = None
    permissions: list[str]
    role_keys: list[str]
    memberships: list[MembershipSummary]
    terminology: dict[str, str]
    features: dict[str, bool] = Field(default_factory=dict)


class MeUpdateIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=40)


class UserOut(ORMModel):
    id: uuid.UUID
    email: str | None
    display_name: str | None
    is_active: bool


class MemberOut(BaseModel):
    membership_id: uuid.UUID
    user: UserOut
    is_active: bool
    title: str | None
    role_keys: list[str]
    role_ids: list[uuid.UUID] = Field(default_factory=list)
    branch_id: uuid.UUID | None = None
    reports_to_id: uuid.UUID | None = None
    reports_to_name: str | None = None
    direct_reports_count: int = 0


class MemberCreate(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    display_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=40)
    title: str | None = Field(default=None, max_length=200)
    role_keys: list[str] = Field(default_factory=lambda: ["salesperson"])
    branch_id: uuid.UUID | None = None
    reports_to_id: uuid.UUID | None = None


class OrganizationChartMember(BaseModel):
    membership_id: uuid.UUID
    user_id: uuid.UUID
    display_name: str | None
    email: str | None
    phone: str | None
    last_login_at: datetime | None
    title: str | None
    role_keys: list[str]
    role_ids: list[uuid.UUID] = Field(default_factory=list)
    membership_is_active: bool
    user_is_active: bool
    reports_to_id: uuid.UUID | None = None
    reports_to_name: str | None = None
    direct_reports_count: int = 0


class OrganizationChartInvitation(BaseModel):
    id: uuid.UUID
    email: str
    role_keys: list[str]
    created_at: datetime
    expires_at: datetime | None


class OrganizationChartBranch(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    is_active: bool
    members: list[OrganizationChartMember]
    invitations: list[OrganizationChartInvitation]


class OrganizationChartTenant(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    is_active: bool
    branches: list[OrganizationChartBranch]
    leadership: list[OrganizationChartMember]
    unassigned_members: list[OrganizationChartMember]
    unassigned_invitations: list[OrganizationChartInvitation]


class OrganizationChartOut(BaseModel):
    tenants: list[OrganizationChartTenant]


class MemberUpdate(BaseModel):
    role_keys: list[str] | None = None
    role_ids: list[uuid.UUID] | None = None
    is_active: bool | None = None
    title: str | None = None
    branch_id: uuid.UUID | None = None
    reports_to_id: uuid.UUID | None = None
    display_name: str | None = None
    phone: str | None = None


class InvitationCreate(BaseModel):
    email: EmailStr
    role_keys: list[str] = Field(min_length=1)
    branch_id: uuid.UUID | None = None


class InvitationOut(ORMModel):
    id: uuid.UUID
    email: str
    role_keys: list[str]
    branch_id: uuid.UUID | None = None
    accepted_at: datetime | None
    created_at: datetime
    email_queued: bool = False


class RoleOut(BaseModel):
    id: uuid.UUID
    key: str
    name: str
    description: str | None
    is_builtin: bool
    permissions: list[str]


class RoleUpsert(BaseModel):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{1,79}$")
    name: str
    description: str | None = None
    permissions: list[str]
