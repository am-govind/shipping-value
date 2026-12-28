import json
import logging
import uuid
from dataclasses import replace
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from urllib.parse import urlparse

from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.core.auth import get_auth_provider
from app.core.auth.crypto import pkce_challenge, random_token
from app.core.config import get_settings
from app.core.deps import DB, Ctx, TenantCtx, requires
from app.core.db import utcnow
from app.core.errors import Forbidden, NotFound, Unauthorized, ValidationFailed
from app.core.permissions import ALL_PERMISSIONS, P
from app.modules.audit import service as audit
from app.modules.branches.models import Branch
from app.modules.identity import service
from app.modules.identity.models import (
    LoginAttempt,
    MembershipRole,
    Role,
    RolePermission,
    Tenant,
    TenantInvitation,
    TenantMembership,
    User,
)
from app.modules.identity.schemas import (
    InvitationCreate,
    InvitationOut,
    MemberOut,
    MembershipSummary,
    MemberUpdate,
    MeOut,
    MeUpdateIn,
    OrganizationChartBranch,
    OrganizationChartInvitation,
    OrganizationChartMember,
    OrganizationChartOut,
    OrganizationChartTenant,
    PlatformTenantAdminInvite,
    PlatformTenantAdminOut,
    PlatformTenantAdminUpdate,
    RoleOut,
    RoleUpsert,
    TenantCreate,
    TenantFeaturesUpdate,
    TenantOut,
    TenantStatusUpdate,
    TenantSettingsUpdate,
    UserOut,
)
from app.modules.identity.sessions import create_web_session, revoke_web_session
from app.modules.notifications.email import email_configured, queue_invitation_email

DEFAULT_TERMINOLOGY = {"state": "State", "district": "District", "tehsil": "Tehsil", "village": "Village"}
auth_log = logging.getLogger("landcrm.auth")

auth_router = APIRouter(prefix="/auth", tags=["auth"])
router = APIRouter(tags=["identity"])


def _guard_platform_user_scope(ctx) -> None:
    if ctx.is_system_admin:
        raise Forbidden("Platform administrators manage tenant administrators from platform administration")


def _safe_return_to(value: str | None) -> str:
    settings = get_settings()
    if not value:
        return settings.web_app_url
    parsed = urlparse(value)
    allowed = urlparse(settings.web_app_url)
    if parsed.scheme and (parsed.scheme, parsed.netloc) != (allowed.scheme, allowed.netloc):
        return settings.web_app_url
    return value if parsed.scheme else settings.web_app_url.rstrip("/") + "/" + value.lstrip("/")


def _callback_uri() -> str:
    return get_settings().public_api_url.rstrip("/") + "/auth/callback"


def _state_cookie_name(state: str) -> str:
    return f"landcrm_oidc_state_{state}"


@auth_router.get("/login")
def login(
    db: DB,
    return_to: str | None = None,
    email: str | None = None,
    prompt: str | None = None,
) -> RedirectResponse:
    settings = get_settings()
    if settings.auth_mode == "dev" and not email:
        return RedirectResponse(settings.web_app_url, status_code=302)
    verifier = random_token(48)
    attempt = LoginAttempt(
        state=random_token(24),
        code_verifier=verifier,
        nonce=random_token(24),
        return_to=_safe_return_to(return_to),
        expires_at=utcnow() + timedelta(minutes=10),
    )
    db.add(attempt)
    provider = get_auth_provider()
    clean_email = email.strip().lower() if email else None
    if clean_email and hasattr(provider, "login_email"):
        provider.login_email = clean_email
    url = provider.authorization_url(
        state=attempt.state,
        nonce=attempt.nonce,
        code_challenge=pkce_challenge(verifier),
        redirect_uri=_callback_uri(),
        login_hint=clean_email,
        prompt=prompt,
    )
    response = RedirectResponse(url, status_code=302)
    response.set_cookie(
        _state_cookie_name(attempt.state), attempt.state, max_age=600, httponly=True,
        secure=get_settings().session_cookie_secure, samesite="lax", path="/",
    )
    return response


@auth_router.get("/callback")
def callback(request: Request, db: DB, code: str | None = None, state: str | None = None, error: str | None = None) -> RedirectResponse:
    if error:
        raise Unauthorized("Identity provider rejected sign-in", details={"reason": error})
    if not code or not state:
        raise Unauthorized("OIDC callback is missing its code or state")
    if request.cookies.get(_state_cookie_name(state)) != state:
        raise Unauthorized("OIDC state did not match this browser session")
    attempt = db.scalar(select(LoginAttempt).where(LoginAttempt.state == state).with_for_update())
    if attempt is None:
        raise Unauthorized("Unknown login attempt")
    expires = attempt.expires_at if attempt.expires_at.tzinfo else attempt.expires_at.replace(tzinfo=utcnow().tzinfo)
    if expires < utcnow():
        db.delete(attempt)
        raise Unauthorized("Login attempt expired")
    provider = get_auth_provider()
    tokens = provider.exchange_code(code=code, code_verifier=attempt.code_verifier, redirect_uri=_callback_uri())
    if not tokens.id_token:
        raise Unauthorized("Identity provider did not return an ID token")
    id_token_claims = provider.validate_id_token(tokens.id_token, nonce=attempt.nonce)
    claims = provider.validate_access_token(tokens.access_token)
    if claims.subject != id_token_claims.subject:
        raise Unauthorized("OIDC ID token and access token subjects do not match")
    claims = replace(
        claims,
        email=id_token_claims.email,
        email_verified=id_token_claims.email_verified,
        name=id_token_claims.name or claims.name,
        auth_time=id_token_claims.auth_time or claims.auth_time,
    )
    user = service.upsert_user_from_claims(db, claims)
    # Flush and reload so this diagnostic reflects the database's value after
    # SQLAlchemy writes the upsert, including any database-side trigger effects.
    db.flush()
    db.refresh(user)
    verification_claim_present = "email_verified" in id_token_claims.raw
    verification_claim = id_token_claims.raw.get("email_verified")
    auth_log.info(json.dumps({
        "event": "auth.email_verification_sync",
        "request_id": getattr(request.state, "request_id", None),
        "email_claim_present": "email" in id_token_claims.raw,
        "email_verified_claim_present": verification_claim_present,
        "email_verified_claim_type": type(verification_claim).__name__ if verification_claim_present else None,
        "email_verified_claim_value": verification_claim if isinstance(verification_claim, bool) else None,
        "email_verified_after_flush": user.email_verified,
    }))
    user.last_login_at = utcnow()
    raw = create_web_session(db, user, tokens, auth_time=claims.auth_time, user_agent=request.headers.get("user-agent"))
    return_to = attempt.return_to or get_settings().web_app_url
    db.delete(attempt)
    audit.record(db, None, "auth.login", "user", user.id, metadata={"channel": "web"})

    settings = get_settings()
    resp = RedirectResponse(return_to, status_code=302)
    resp.set_cookie(
        settings.session_cookie_name,
        raw,
        max_age=settings.session_ttl_seconds,
        httponly=True,
        secure=settings.session_cookie_secure,
        # Vercel and the API use different sites, so the browser must send
        # this cookie on credentialed cross-site fetches. Public deployments
        # require Secure cookies; local HTTP development keeps SameSite=Lax.
        samesite="none" if settings.session_cookie_secure else "lax",
        path="/",
    )
    resp.delete_cookie(_state_cookie_name(state), path="/")
    return resp


@auth_router.post("/logout")
def logout(request: Request, response: Response, db: DB) -> dict:
    settings = get_settings()
    raw = request.cookies.get(settings.session_cookie_name)
    end_session_url = None
    if raw:
        tokens = revoke_web_session(db, raw)
        if tokens is not None:
            end_session_url = get_auth_provider().end_session_url(
                id_token_hint=tokens.get("id_token"), post_logout_redirect_uri=settings.web_app_url
            )
    response.delete_cookie(settings.session_cookie_name, path="/")
    return {"end_session_url": end_session_url}


@router.get("/me", response_model=MeOut)
def me(ctx: Ctx, db: DB) -> MeOut:
    user = db.get(User, ctx.user_id)
    assert user is not None
    memberships = db.scalars(
        select(TenantMembership)
        .where(TenantMembership.user_id == user.id, TenantMembership.is_active.is_(True))
        .options(selectinload(TenantMembership.roles).selectinload(MembershipRole.role))
    ).all()
    from app.core.features import resolve_features

    tenants = {t.id: t for t in db.scalars(select(Tenant).where(Tenant.id.in_([m.tenant_id for m in memberships])))}
    active_tenant = tenants.get(ctx.tenant_id) if ctx.tenant_id else None
    if ctx.tenant_id and active_tenant is None:
        active_tenant = db.get(Tenant, ctx.tenant_id)
    terminology = dict(DEFAULT_TERMINOLOGY)
    if active_tenant is not None:
        terminology.update(active_tenant.settings.get("terminology", {}))
    features = resolve_features(active_tenant.settings if active_tenant is not None else None)
    active_membership = next((m for m in memberships if ctx.tenant_id and m.tenant_id == ctx.tenant_id), None)
    return MeOut(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        phone=user.phone,
        title=active_membership.title if active_membership else None,
        is_system_admin=user.is_system_admin,
        tenant_id=ctx.tenant_id,
        branch_id=ctx.branch_id,
        active_branch_id=ctx.active_branch_id,
        permissions=sorted(ctx.permissions),
        role_keys=sorted(ctx.role_keys),
        memberships=[
            MembershipSummary(
                tenant_id=m.tenant_id,
                tenant_name=tenants[m.tenant_id].name if m.tenant_id in tenants else "",
                branch_id=m.branch_id,
                role_keys=sorted(r.role.key for r in m.roles if r.role),
                role_ids=[r.role_id for r in m.roles if r.role_id],
            )
            for m in memberships
        ],
        terminology=terminology,
        features=features,
    )


@router.patch("/me", response_model=MeOut)
def update_me(body: MeUpdateIn, ctx: Ctx, db: DB) -> MeOut:
    user = db.get(User, ctx.user_id)
    assert user is not None
    changes: dict[str, dict[str, str | None]] = {}
    if "display_name" in body.model_fields_set:
        new_name = (body.display_name or "").strip() or None
        if new_name != user.display_name:
            changes["display_name"] = {"from": user.display_name, "to": new_name}
            user.display_name = new_name
    if "phone" in body.model_fields_set:
        new_phone = (body.phone or "").strip() or None
        if new_phone != user.phone:
            changes["phone"] = {"from": user.phone, "to": new_phone}
            user.phone = new_phone
    if changes:
        db.flush()
        if ctx.tenant_id:
            audit.record(db, ctx, "user.profile_updated", "user", user.id, changes=changes)
    return me(ctx, db)


@router.get("/permissions", response_model=list[str])
def list_permissions(_: Ctx) -> list[str]:
    return sorted(ALL_PERMISSIONS)


@router.get("/organization-chart", response_model=OrganizationChartOut)
def organization_chart(ctx: Ctx, db: DB) -> OrganizationChartOut:
    """Read-only organization roster for tenant administrators and platform administrators."""
    if not ctx.is_system_admin and "tenant_admin" not in ctx.role_keys:
        raise Forbidden("Tenant administrator or system administrator access required")

    tenant_stmt = select(Tenant).order_by(Tenant.name)
    if not ctx.is_system_admin:
        tenant_id = ctx.require_tenant()
        active_membership = db.scalar(select(TenantMembership.id).where(
            TenantMembership.user_id == ctx.user_id,
            TenantMembership.tenant_id == tenant_id,
            TenantMembership.is_active.is_(True),
        ))
        if active_membership is None:
            raise Forbidden("Organization chart is only available to active members of this tenant")
        tenant_stmt = tenant_stmt.where(Tenant.id == tenant_id)
    tenants = db.scalars(tenant_stmt).all()
    tenant_ids = [tenant.id for tenant in tenants]
    if not tenant_ids:
        return OrganizationChartOut(tenants=[])

    branches_by_tenant: dict[uuid.UUID, list[Branch]] = {tenant_id: [] for tenant_id in tenant_ids}
    for branch in db.scalars(
        select(Branch).where(Branch.tenant_id.in_(tenant_ids)).order_by(Branch.name)
    ):
        branches_by_tenant[branch.tenant_id].append(branch)

    member_rows = db.scalars(
        select(TenantMembership)
        .join(User, User.id == TenantMembership.user_id)
        .where(TenantMembership.tenant_id.in_(tenant_ids), User.is_system_admin.is_(False))
        .options(selectinload(TenantMembership.user), selectinload(TenantMembership.roles).selectinload(MembershipRole.role))
        .order_by(TenantMembership.created_at, User.display_name)
    ).all()
    invitations = db.scalars(
        select(TenantInvitation)
        .where(TenantInvitation.tenant_id.in_(tenant_ids), TenantInvitation.accepted_at.is_(None))
        .order_by(TenantInvitation.created_at, TenantInvitation.email)
    ).all()

    members_by_tenant: dict[uuid.UUID, list[OrganizationChartMember]] = {tenant_id: [] for tenant_id in tenant_ids}
    for membership in member_rows:
        members_by_tenant[membership.tenant_id].append(OrganizationChartMember(
            membership_id=membership.id,
            user_id=membership.user.id,
            display_name=membership.user.display_name,
            email=membership.user.email,
            phone=membership.user.phone,
            last_login_at=membership.user.last_login_at,
            title=membership.title,
            role_keys=sorted(role.role.key for role in membership.roles if role.role),
            role_ids=[role.role_id for role in membership.roles if role.role_id],
            membership_is_active=membership.is_active,
            user_is_active=membership.user.is_active,
        ))

    invites_by_tenant: dict[uuid.UUID, list[OrganizationChartInvitation]] = {tenant_id: [] for tenant_id in tenant_ids}
    for invitation in invitations:
        invites_by_tenant[invitation.tenant_id].append(OrganizationChartInvitation(
            id=invitation.id,
            email=invitation.email,
            role_keys=sorted(invitation.role_keys or []),
            created_at=invitation.created_at,
            expires_at=invitation.expires_at,
        ))

    tenant_charts = []
    for tenant in tenants:
        branches = branches_by_tenant[tenant.id]
        member_by_id = {member.membership_id: member for member in members_by_tenant[tenant.id]}
        invitation_by_id = {invitation.id: invitation for invitation in invites_by_tenant[tenant.id]}
        members_by_branch: dict[uuid.UUID, list[OrganizationChartMember]] = {branch.id: [] for branch in branches}
        leadership = []
        unassigned_members = []
        for membership in member_rows:
            if membership.tenant_id != tenant.id:
                continue
            member = member_by_id[membership.id]
            if "tenant_admin" in member.role_keys:
                leadership.append(member)
                continue
            if membership.branch_id in members_by_branch:
                members_by_branch[membership.branch_id].append(member)
            else:
                unassigned_members.append(member)
        invitations_by_branch: dict[uuid.UUID, list[OrganizationChartInvitation]] = {branch.id: [] for branch in branches}
        unassigned_invitations = []
        for invitation in invitations:
            if invitation.tenant_id != tenant.id:
                continue
            invitation_out = invitation_by_id[invitation.id]
            if invitation.branch_id in invitations_by_branch:
                invitations_by_branch[invitation.branch_id].append(invitation_out)
            else:
                unassigned_invitations.append(invitation_out)
        tenant_charts.append(OrganizationChartTenant(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            is_active=tenant.is_active,
            leadership=leadership,
            branches=[OrganizationChartBranch(
                id=branch.id,
                code=branch.code,
                name=branch.name,
                is_active=branch.is_active,
                members=members_by_branch[branch.id],
                invitations=invitations_by_branch[branch.id],
            ) for branch in branches],
            unassigned_members=unassigned_members,
            unassigned_invitations=unassigned_invitations,
        ))
    return OrganizationChartOut(tenants=tenant_charts)


# ---- System administration ----


@router.post("/admin/tenants", response_model=TenantOut, status_code=201)
def create_tenant(body: TenantCreate, ctx: Ctx, db: DB) -> Tenant:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")
    tenant = service.create_tenant(
        db, ctx, name=body.name, slug=body.slug, country_code=body.country_code, default_currency=body.default_currency
    )
    if body.admin_email:
        invitation = TenantInvitation(tenant_id=tenant.id, email=body.admin_email.lower(), role_keys=["tenant_admin"], invited_by_id=ctx.user_id)
        db.add(invitation)
        db.flush()
        invitation.email_queued = queue_invitation_email(db, invitation, tenant.name)
    return tenant


@router.get("/admin/tenants", response_model=list[TenantOut])
def list_tenants(ctx: Ctx, db: DB) -> list[Tenant]:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")
    return list(db.scalars(select(Tenant).order_by(Tenant.name)))


@router.patch("/admin/tenants/{tenant_id}/status", response_model=TenantOut)
def update_tenant_status(tenant_id: uuid.UUID, body: TenantStatusUpdate, ctx: Ctx, db: DB) -> Tenant:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")
    tenant = db.scalar(select(Tenant).where(Tenant.id == tenant_id).with_for_update())
    if tenant is None:
        raise NotFound("Tenant not found")
    return service.set_tenant_active(db, ctx, tenant, is_active=body.is_active)


@router.patch("/admin/tenants/{tenant_id}/features", response_model=TenantOut)
def update_tenant_features(tenant_id: uuid.UUID, body: TenantFeaturesUpdate, ctx: Ctx, db: DB) -> Tenant:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")
    from app.core.features import ALLOWED_FEATURE_KEYS, resolve_features

    unknown = set(body.features.keys()) - ALLOWED_FEATURE_KEYS
    if unknown:
        raise ValidationFailed(f"Unknown feature flag(s): {', '.join(sorted(unknown))}")
    tenant = db.scalar(select(Tenant).where(Tenant.id == tenant_id).with_for_update())
    if tenant is None:
        raise NotFound("Tenant not found")
    before = dict(tenant.settings or {})
    merged_features = resolve_features(before)
    for k, val in body.features.items():
        merged_features[k] = bool(val)
    tenant.settings = {**before, "features": merged_features}
    audit.record(
        db,
        ctx,
        "tenant.features_updated",
        "tenant",
        tenant.id,
        changes={"from": resolve_features(before), "to": merged_features},
    )
    return tenant


@router.get("/admin/tenant-administrators", response_model=list[PlatformTenantAdminOut])
def list_tenant_administrators(ctx: Ctx, db: DB) -> list[PlatformTenantAdminOut]:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")

    memberships = db.scalars(
        select(TenantMembership)
        .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
        .join(Role, Role.id == MembershipRole.role_id)
        .join(User, User.id == TenantMembership.user_id)
        .where(Role.key == "tenant_admin", User.is_system_admin.is_(False))
        .options(selectinload(TenantMembership.user))
        .order_by(TenantMembership.created_at)
    ).unique().all()
    invitations = db.scalars(select(TenantInvitation).where(TenantInvitation.accepted_at.is_(None))).all()
    tenant_ids = {membership.tenant_id for membership in memberships}
    tenant_ids.update(invitation.tenant_id for invitation in invitations if "tenant_admin" in invitation.role_keys)
    tenants = {tenant.id: tenant for tenant in db.scalars(select(Tenant).where(Tenant.id.in_(tenant_ids)))} if tenant_ids else {}

    role_keys_by_membership: dict[uuid.UUID, list[str]] = {}
    if memberships:
        role_rows = db.execute(
            select(MembershipRole.membership_id, Role.key)
            .join(Role, Role.id == MembershipRole.role_id)
            .where(MembershipRole.membership_id.in_([m.id for m in memberships]))
        ).all()
        for mid, rkey in role_rows:
            role_keys_by_membership.setdefault(mid, []).append(rkey)

    rows = []
    for membership in memberships:
        if membership.tenant_id not in tenants:
            continue
        rkeys = role_keys_by_membership.get(membership.id, [])
        rows.append(PlatformTenantAdminOut(
            tenant_id=membership.tenant_id, tenant_name=tenants[membership.tenant_id].name,
            membership_id=membership.id, email=membership.user.email or "", display_name=membership.user.display_name,
            is_active=membership.is_active,
            can_reactivate=not any(k != "tenant_admin" for k in rkeys),
        ))

    rows.extend(
        PlatformTenantAdminOut(
            tenant_id=invitation.tenant_id, tenant_name=tenants[invitation.tenant_id].name,
            invitation_id=invitation.id, email=invitation.email, accepted_at=None, created_at=invitation.created_at,
        )
        for invitation in invitations
        if "tenant_admin" in invitation.role_keys and invitation.tenant_id in tenants
    )
    return sorted(rows, key=lambda row: (row.tenant_name.lower(), row.email.lower()))


@router.post("/admin/tenants/{tenant_id}/administrators", response_model=PlatformTenantAdminOut, status_code=201)
def invite_tenant_administrator(tenant_id: uuid.UUID, body: PlatformTenantAdminInvite, ctx: Ctx, db: DB) -> PlatformTenantAdminOut:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")
    tenant = db.get(Tenant, tenant_id)
    if tenant is None or not tenant.is_active:
        raise NotFound("Active tenant not found")
    email = str(body.email).lower()
    existing_user = db.scalar(select(User).where(func.lower(User.email) == email))
    if existing_user:
        if existing_user.is_system_admin:
            raise ValidationFailed("A platform administrator cannot be invited as a tenant administrator")
        existing_membership = db.scalar(select(TenantMembership).where(
            TenantMembership.tenant_id == tenant.id, TenantMembership.user_id == existing_user.id,
        ))
        if existing_membership:
            role_keys = set(service.get_membership_role_keys(db, existing_membership.id))
            if "tenant_admin" in role_keys:
                raise ValidationFailed("This user is already a tenant administrator")
            if not existing_membership.is_active and role_keys:
                raise ValidationFailed("This member is inactive; ask the tenant administrator to reactivate them first")
            admin_role = db.scalar(select(Role).where(Role.tenant_id == tenant.id, Role.key == "tenant_admin"))
            if admin_role is None:
                raise NotFound("Tenant administrator role not found")
            existing_membership.roles.append(MembershipRole(role=admin_role, role_id=admin_role.id))
            existing_membership.is_active = True
            db.flush()
            audit.record(db, ctx, "tenant_administrator.granted", "tenant_membership", existing_membership.id,
                         tenant_id=tenant.id, metadata={"email": email})
            return PlatformTenantAdminOut(
                tenant_id=tenant.id, tenant_name=tenant.name, membership_id=existing_membership.id,
                email=email, display_name=existing_user.display_name, is_active=True, can_reactivate=True,
            )

    pending = db.scalar(select(TenantInvitation).where(
        TenantInvitation.tenant_id == tenant.id,
        TenantInvitation.email == email,
        TenantInvitation.accepted_at.is_(None),
    ))
    if pending:
        if "tenant_admin" in pending.role_keys:
            raise ValidationFailed("A tenant administrator invitation is already pending for this email")
        pending.role_keys = [*pending.role_keys, "tenant_admin"]
        db.flush()
        pending.email_queued = queue_invitation_email(db, pending, tenant.name)
        audit.record(db, ctx, "tenant_administrator.added_to_invitation", "tenant_invitation", pending.id,
                     tenant_id=tenant.id, metadata={"email": email})
        return PlatformTenantAdminOut(
            tenant_id=tenant.id, tenant_name=tenant.name, invitation_id=pending.id,
            email=email, accepted_at=None, created_at=pending.created_at,
        )

    invitation = TenantInvitation(
        tenant_id=tenant.id, email=email, role_keys=["tenant_admin"], invited_by_id=ctx.user_id,
    )
    db.add(invitation)
    db.flush()
    invitation.email_queued = queue_invitation_email(db, invitation, tenant.name)
    audit.record(db, ctx, "membership.invited", "tenant_invitation", invitation.id, tenant_id=tenant.id, metadata={"email": email, "roles": ["tenant_admin"]})
    return PlatformTenantAdminOut(
        tenant_id=tenant.id, tenant_name=tenant.name, invitation_id=invitation.id,
        email=invitation.email, accepted_at=None, created_at=invitation.created_at,
    )


@router.delete("/admin/tenant-administrator-invitations/{invitation_id}", status_code=204)
def cancel_tenant_administrator_invitation(invitation_id: uuid.UUID, ctx: Ctx, db: DB) -> Response:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")
    invitation = db.get(TenantInvitation, invitation_id)
    if invitation is None or invitation.accepted_at is not None or "tenant_admin" not in invitation.role_keys:
        raise NotFound("Pending tenant administrator invitation not found")
    before = list(invitation.role_keys)
    remaining_roles = [role for role in invitation.role_keys if role != "tenant_admin"]
    if remaining_roles:
        invitation.role_keys = remaining_roles
    else:
        db.delete(invitation)
    audit.record(db, ctx, "tenant_administrator.invitation_cancelled", "tenant_invitation", invitation_id,
                 tenant_id=invitation.tenant_id, changes={"role_keys": {"from": before, "to": remaining_roles}})
    return Response(status_code=204)


@router.patch("/admin/tenant-administrators/{membership_id}", response_model=PlatformTenantAdminOut)
def update_tenant_administrator(membership_id: uuid.UUID, body: PlatformTenantAdminUpdate, ctx: Ctx, db: DB) -> PlatformTenantAdminOut:
    if not ctx.is_system_admin:
        raise Forbidden("System administrator only")
    membership = db.scalar(
        select(TenantMembership)
        .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
        .join(Role, Role.id == MembershipRole.role_id)
        .join(User, User.id == TenantMembership.user_id)
        .where(TenantMembership.id == membership_id, Role.key == "tenant_admin", User.is_system_admin.is_(False))
        .options(selectinload(TenantMembership.user), selectinload(TenantMembership.roles))
    )
    if membership is None:
        raise NotFound("Tenant administrator not found")

    # Use a direct DB query for role keys instead of walking relationships.
    before_roles = service.get_membership_role_keys(db, membership.id)
    before_active = membership.is_active

    # Find the tenant_admin MembershipRole link by role_id, not by traversing .role.
    admin_role = db.scalar(select(Role).where(Role.tenant_id == membership.tenant_id, Role.key == "tenant_admin"))
    tenant_admin_mr = next((mr for mr in membership.roles if mr.role_id == admin_role.id), None) if admin_role else None
    if tenant_admin_mr is None:
        raise NotFound("Tenant administrator role link not found")

    if not body.is_tenant_admin:
        if membership.is_active:
            active_admins = db.scalar(
                select(func.count()).select_from(TenantMembership)
                .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
                .join(Role, Role.id == MembershipRole.role_id)
                .join(User, User.id == TenantMembership.user_id)
                .where(TenantMembership.tenant_id == membership.tenant_id, TenantMembership.is_active.is_(True), Role.key == "tenant_admin", User.is_system_admin.is_(False))
            ) or 0
            if active_admins <= 1:
                raise ValidationFailed("A tenant must retain at least one active tenant administrator")
        membership.roles.remove(tenant_admin_mr)
        if not membership.roles:
            membership.is_active = False
    elif not membership.is_active:
        other_keys = [k for k in before_roles if k != "tenant_admin"]
        if other_keys:
            raise Forbidden("This account has other tenant roles; only its tenant administrator can reactivate it")
        membership.is_active = True
    db.flush()
    after_role_keys = service.get_membership_role_keys(db, membership.id)
    audit.record(db, ctx, "tenant_administrator.status_changed", "tenant_membership", membership.id,
                 tenant_id=membership.tenant_id, changes={
                     "tenant_admin": {"from": "tenant_admin" in before_roles, "to": body.is_tenant_admin},
                     "is_active": {"from": before_active, "to": membership.is_active},
                 })
    tenant = db.get(Tenant, membership.tenant_id)
    assert tenant is not None
    return PlatformTenantAdminOut(
        tenant_id=tenant.id, tenant_name=tenant.name, membership_id=membership.id,
        email=membership.user.email or "", display_name=membership.user.display_name, is_active=membership.is_active,
        can_reactivate=not any(k != "tenant_admin" for k in after_role_keys),
    )


# ---- Current tenant ----


@router.get("/tenant", response_model=TenantOut)
def get_tenant(ctx: TenantCtx, db: DB) -> Tenant:
    tenant = db.get(Tenant, ctx.tenant_id)
    if tenant is None:
        raise NotFound("Tenant not found")
    return tenant


@router.patch("/tenant/settings", response_model=TenantOut)
def update_tenant_settings(body: TenantSettingsUpdate, db: DB, ctx=requires(P.TENANT_MANAGE)) -> Tenant:
    tenant = db.get(Tenant, ctx.tenant_id)
    assert tenant is not None
    before = dict(tenant.settings or {})
    settings = dict(body.settings)
    # Feature flags are system-admin controlled; never let tenant settings overwrite them.
    settings.pop("features", None)
    if "gst_percent" in settings:
        try:
            gst = Decimal(str(settings["gst_percent"]))
        except (InvalidOperation, ValueError) as exc:
            raise ValidationFailed("gst_percent must be a number from 0 to 100") from exc
        if not gst.is_finite() or not Decimal("0") <= gst <= Decimal("100"):
            raise ValidationFailed("gst_percent must be a number from 0 to 100")
        settings["gst_percent"] = format(gst, "f")
    for key, maximum in (("lead_attribution_days", 90), ("demand_due_days", 365)):
        if key in settings:
            value = settings[key]
            if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= maximum:
                raise ValidationFailed(f"{key} must be a whole number from 1 to {maximum}")
    if "company_profile" in settings:
        raw_profile = settings["company_profile"]
        if not isinstance(raw_profile, dict):
            raise ValidationFailed("company_profile must be an object")
        allowed_profile = ("legal_name", "gstin", "rera_number", "address", "support_email", "support_phone")
        settings["company_profile"] = {
            k: str(raw_profile[k]).strip()[:300]
            for k in allowed_profile
            if k in raw_profile and raw_profile[k] is not None and str(raw_profile[k]).strip()
        }
    if "bank_details" in settings:
        raw_bank = settings["bank_details"]
        if not isinstance(raw_bank, dict):
            raise ValidationFailed("bank_details must be an object")
        allowed_bank = ("account_name", "bank_name", "account_number", "ifsc", "upi_id")
        settings["bank_details"] = {
            k: str(raw_bank[k]).strip()[:200]
            for k in allowed_bank
            if k in raw_bank and raw_bank[k] is not None and str(raw_bank[k]).strip()
        }
    tenant.settings = {**before, **settings}
    audit.record(db, ctx, "tenant.settings_updated", "tenant", tenant.id, changes={"from": before, "to": tenant.settings})
    return tenant


@router.get("/tenant/users", response_model=list[UserOut])
def list_tenant_users(ctx: TenantCtx, db: DB) -> list[User]:
    stmt = (
        select(User)
        .join(TenantMembership, TenantMembership.user_id == User.id)
        .where(
            TenantMembership.tenant_id == ctx.tenant_id,
            TenantMembership.is_active.is_(True),
            User.is_system_admin.is_(False),
        )
    )
    if "broker" in ctx.role_keys and ctx.branch_id is not None:
        stmt = stmt.where(TenantMembership.branch_id == ctx.branch_id)
    return list(db.scalars(stmt.order_by(User.display_name)))


@router.get("/tenant/members", response_model=list[MemberOut])
def list_members(db: DB, ctx=requires(P.USER_MANAGE)) -> list[MemberOut]:
    if ctx.tenant_id is None:
        return []
    stmt = (
        select(TenantMembership)
        .join(User, User.id == TenantMembership.user_id)
        .where(
            TenantMembership.tenant_id == ctx.tenant_id,
            User.is_system_admin.is_(False),
        )
    )
    rows = db.scalars(
        stmt.options(selectinload(TenantMembership.user), selectinload(TenantMembership.roles).selectinload(MembershipRole.role))
    ).all()
    return [
        MemberOut(
            membership_id=m.id,
            user=UserOut.model_validate(m.user),
            is_active=m.is_active,
            title=m.title,
            role_keys=sorted(r.role.key for r in m.roles if r.role),
            role_ids=[r.role_id for r in m.roles if r.role_id],
            branch_id=m.branch_id,
        )
        for m in rows
    ]


@router.patch("/tenant/members/{membership_id}", response_model=MemberOut)
def update_member(membership_id: uuid.UUID, body: MemberUpdate, db: DB, ctx=requires(P.USER_MANAGE)) -> MemberOut:
    _guard_platform_user_scope(ctx)
    m = db.scalar(
        select(TenantMembership)
        .where(TenantMembership.id == membership_id)
        .options(selectinload(TenantMembership.user))
    )
    if m is None or m.tenant_id != ctx.tenant_id or m.user.is_system_admin:
        raise NotFound("Member not found")

    # Snapshot *before* state using a direct DB join — no ORM relationship walk.
    before_role_keys = service.get_membership_role_keys(db, m.id)
    before_role_ids = service.get_membership_role_ids(db, m.id)
    before = {"roles": before_role_keys, "role_ids": [str(i) for i in before_role_ids], "is_active": m.is_active, "title": m.title}

    if "branch_id" in body.model_fields_set:
        from app.modules.branches.models import Branch
        branch = db.scalar(select(Branch).where(Branch.id == body.branch_id, Branch.tenant_id == ctx.require_tenant(), Branch.is_active.is_(True))) if body.branch_id else None
        if body.branch_id is not None and branch is None:
            raise NotFound("Branch not found")
        m.branch_id = body.branch_id

    # set_membership_roles returns the authoritative key list it wrote.
    current_role_keys: list[str] = before_role_keys
    if body.role_ids is not None or body.role_keys is not None:
        if m.user_id == ctx.user_id:
            requested_keys = set(body.role_keys or [])
            if body.role_ids is not None and body.role_ids:
                requested_keys |= set(
                    db.scalars(select(Role.key).where(Role.tenant_id == ctx.require_tenant(), Role.id.in_(body.role_ids))).all()
                )
            if requested_keys != set(before_role_keys):
                raise Forbidden("You cannot modify your own roles or permissions")
        current_role_keys = service.set_membership_roles(
            db, m, role_keys=body.role_keys, role_ids=body.role_ids
        )

    if body.is_active is not None:
        if m.user_id == ctx.user_id and not body.is_active:
            raise ValidationFailed("You cannot deactivate yourself")
        m.is_active = body.is_active
    if body.title is not None:
        m.title = body.title

    # Branch-scoped role check using the keys we already have — no ORM walk.
    if set(current_role_keys).intersection({"broker", "salesperson", "accounts"}) and m.branch_id is None:
        raise ValidationFailed("Branch-scoped roles require an assigned branch")

    db.flush()

    # Read the final role keys and IDs directly from the DB after flush.
    after_role_keys = service.get_membership_role_keys(db, m.id)
    after_role_ids = service.get_membership_role_ids(db, m.id)
    after = {"roles": after_role_keys, "role_ids": [str(i) for i in after_role_ids], "is_active": m.is_active, "title": m.title, "branch_id": str(m.branch_id) if m.branch_id else None}
    audit.record(db, ctx, "membership.updated", "tenant_membership", m.id, changes={"from": before, "to": after})
    return MemberOut(
        membership_id=m.id, user=UserOut.model_validate(m.user), is_active=m.is_active, title=m.title,
        role_keys=after_role_keys, role_ids=after_role_ids, branch_id=m.branch_id,
    )


@router.delete("/tenant/members/{membership_id}", status_code=204)
def delete_member(membership_id: uuid.UUID, db: DB, ctx=requires(P.USER_MANAGE)) -> None:
    _guard_platform_user_scope(ctx)
    m = db.scalar(
        select(TenantMembership)
        .where(TenantMembership.id == membership_id)
        .options(selectinload(TenantMembership.user))
    )
    if m is None or m.tenant_id != ctx.tenant_id or m.user.is_system_admin:
        raise NotFound("Member not found")
    if m.user_id == ctx.user_id:
        raise ValidationFailed("You cannot delete yourself")
    if m.is_active:
        raise ValidationFailed("Deactivate the member before deleting")

    audit.record(
        db,
        ctx,
        "membership.deleted",
        "tenant_membership",
        m.id,
        changes={"email": m.user.email, "user_id": str(m.user_id)},
    )
    db.delete(m)
    db.flush()


@router.get("/tenant/invitations", response_model=list[InvitationOut])
def list_invitations(db: DB, ctx=requires(P.USER_MANAGE)) -> list[TenantInvitation]:
    if ctx.tenant_id is None:
        return []
    return list(db.scalars(select(TenantInvitation).where(TenantInvitation.tenant_id == ctx.tenant_id)))


@router.get("/tenant/email-status")
def tenant_email_status(ctx=requires(P.USER_MANAGE)) -> dict:
    return {"configured": email_configured(), "provider": "Brevo"}


@router.post("/tenant/invitations", response_model=InvitationOut, status_code=201)
def create_invitation(body: InvitationCreate, db: DB, ctx=requires(P.USER_MANAGE)) -> TenantInvitation:
    _guard_platform_user_scope(ctx)
    branch_id = body.branch_id
    if branch_id is not None:
        from app.modules.branches.models import Branch
        branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == ctx.require_tenant(), Branch.is_active.is_(True)))
        if branch is None:
            raise NotFound("Branch not found")
    elif set(body.role_keys).intersection({"broker", "salesperson", "accounts"}):
        raise ValidationFailed("Branch-scoped roles require an assigned branch")
    return service.invite(db, ctx, email=body.email, role_keys=body.role_keys, branch_id=branch_id)


def _role_out(role: Role) -> RoleOut:
    return RoleOut(
        id=role.id, key=role.key, name=role.name, description=role.description, is_builtin=role.is_builtin,
        permissions=sorted(p.permission for p in role.permissions),
    )


@router.get("/tenant/roles", response_model=list[RoleOut])
def list_roles(ctx: TenantCtx, db: DB) -> list[RoleOut]:
    roles = db.scalars(select(Role).where(Role.tenant_id == ctx.tenant_id).options(selectinload(Role.permissions)))
    return [_role_out(r) for r in roles]


@router.post("/tenant/roles", response_model=RoleOut, status_code=201)
def create_role(body: RoleUpsert, db: DB, ctx=requires(P.ROLE_MANAGE)) -> RoleOut:
    if body.key.strip().lower() == "tenant_admin":
        raise Forbidden("The Tenant administrator role cannot be created or modified")
    unknown = set(body.permissions) - ALL_PERMISSIONS
    if unknown:
        raise ValidationFailed("Unknown permissions", details={"permissions": sorted(unknown)})
    role = Role(tenant_id=ctx.tenant_id, key=body.key, name=body.name, description=body.description)
    role.permissions = [RolePermission(permission=p) for p in sorted(set(body.permissions))]
    db.add(role)
    db.flush()
    audit.record(db, ctx, "role.created", "role", role.id, metadata={"key": role.key, "permissions": body.permissions})
    return _role_out(role)


@router.put("/tenant/roles/{role_id}", response_model=RoleOut)
def update_role(role_id: uuid.UUID, body: RoleUpsert, db: DB, ctx=requires(P.ROLE_MANAGE)) -> RoleOut:
    role = db.get(Role, role_id)
    if role is None or role.tenant_id != ctx.tenant_id:
        raise NotFound("Role not found")
    if role.key == "tenant_admin" or (not ctx.is_system_admin and role.key in ctx.role_keys):
        raise Forbidden("You cannot edit permissions for the Tenant administrator role or your own assigned role")
    unknown = set(body.permissions) - ALL_PERMISSIONS
    if unknown:
        raise ValidationFailed("Unknown permissions", details={"permissions": sorted(unknown)})
    before = sorted(p.permission for p in role.permissions)
    role.name = body.name
    role.description = body.description
    role.permissions = [RolePermission(permission=p) for p in sorted(set(body.permissions))]
    db.flush()
    audit.record(db, ctx, "role.updated", "role", role.id, changes={"permissions": {"from": before, "to": sorted(set(body.permissions))}})
    return _role_out(role)
