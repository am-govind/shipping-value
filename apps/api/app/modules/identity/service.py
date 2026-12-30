import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.auth.dev import DEV_ISSUER
from app.core.auth.provider import TokenClaims
from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import Conflict, Forbidden, NotFound
from app.core.permissions import ALL_PERMISSIONS, DEFAULT_ROLES
from app.modules.audit import service as audit
from app.modules.notifications.email import queue_invitation_email
from app.modules.identity.models import (
    MembershipRole,
    Role,
    RolePermission,
    Tenant,
    TenantInvitation,
    TenantMembership,
    User,
)


def require_tenant_member(
    session: Session, tenant_id: uuid.UUID, user_id: uuid.UUID, *, label: str = "User"
) -> None:
    if (
        session.scalar(
            select(TenantMembership.id).where(TenantMembership.tenant_id == tenant_id, TenantMembership.user_id == user_id)
        )
        is None
    ):
        raise NotFound(f"{label} is not a member of this tenant")


def upsert_user_from_claims(session: Session, claims: TokenClaims) -> User:
    user = session.scalar(
        select(User).where(User.oidc_issuer == claims.issuer, User.oidc_subject == claims.subject)
    )
    if user is None:
        user = User(
            oidc_issuer=claims.issuer,
            oidc_subject=claims.subject,
            email=claims.email.lower() if claims.email and claims.email_verified is True else None,
            email_verified=claims.email_verified is True,
            display_name=claims.name,
        )
        session.add(user)
        session.flush()
        audit.record(session, None, "user.provisioned", "user", user.id, metadata={"issuer": claims.issuer})
    else:
        if claims.email_verified is not None:
            user.email_verified = claims.email_verified
        if claims.email and claims.email_verified is True:
            user.email = claims.email.lower()
        # Local dev tokens use the email prefix as their name. Preserve a seeded or
        # administrator-maintained profile name instead of replacing it on login.
        if claims.name and (claims.issuer != DEV_ISSUER or not user.display_name):
            user.display_name = claims.name
    if not user.is_active:
        raise Forbidden("User is deactivated")
    if claims.email and claims.email_verified:
        _accept_invitations(session, user)
    return user


def _accept_invitations(session: Session, user: User) -> None:
    invitations = session.scalars(
        select(TenantInvitation).where(TenantInvitation.email == user.email, TenantInvitation.accepted_at.is_(None))
    ).all()
    now = utcnow()
    for inv in invitations:
        if inv.expires_at and inv.expires_at < now:
            continue
        tenant = session.get(Tenant, inv.tenant_id)
        if tenant is None or not tenant.is_active:
            continue
        membership = session.scalar(
            select(TenantMembership).where(
                TenantMembership.tenant_id == inv.tenant_id, TenantMembership.user_id == user.id
            )
        )
        if membership is None:
            membership = TenantMembership(tenant_id=inv.tenant_id, user_id=user.id, invited_by_id=inv.invited_by_id, branch_id=inv.branch_id)
            session.add(membership)
            session.flush()
        else:
            membership.branch_id = inv.branch_id
        set_membership_roles(session, membership, inv.role_keys)
        if "channel_partner" in inv.role_keys and user.email:
            from app.modules.sales.models import Broker

            broker = session.scalar(
                select(Broker).where(
                    Broker.tenant_id == inv.tenant_id,
                    Broker.email == user.email,
                    Broker.user_id.is_(None),
                )
            )
            if broker is not None:
                broker.user_id = user.id
                session.flush()
        inv.accepted_at = now
        audit.record(
            session, None, "membership.invitation_accepted", "tenant_membership", membership.id,
            tenant_id=inv.tenant_id, metadata={"user_id": str(user.id), "roles": inv.role_keys},
        )


def get_membership_role_keys(session: Session, membership_id: uuid.UUID) -> list[str]:
    """Return the role keys for a membership via a direct JOIN on the DB tables.

    This avoids walking ORM relationship chains (membership.roles → mr.role.key)
    which are fragile after in-session mutations, flushes, and refreshes.
    """
    return sorted(session.scalars(
        select(Role.key)
        .join(MembershipRole, MembershipRole.role_id == Role.id)
        .where(MembershipRole.membership_id == membership_id)
    ).all())


def get_membership_role_ids(session: Session, membership_id: uuid.UUID) -> list[uuid.UUID]:
    """Return the role IDs directly from the membership_roles table."""
    return list(session.scalars(
        select(MembershipRole.role_id)
        .where(MembershipRole.membership_id == membership_id)
    ).all())


def set_membership_roles(
    session: Session,
    membership: TenantMembership,
    role_keys: list[str] | None = None,
    *,
    role_ids: list[uuid.UUID] | None = None,
) -> list[str]:
    """Replace the roles on a membership, returning the final sorted role keys.

    Uses direct ID-level operations on ``membership_roles`` rows, matching by
    ``role_ids`` or ``role_keys``, and ensuring both ``role_id`` and ``role``
    relationship references are set on new MembershipRole rows.
    """
    if role_ids is not None:
        roles = session.scalars(
            select(Role).where(Role.tenant_id == membership.tenant_id, Role.id.in_(role_ids))
        ).all()
        found_ids = {r.id for r in roles}
        missing_ids = set(role_ids) - found_ids
        if missing_ids:
            raise NotFound("Unknown roles", details={"role_ids": [str(i) for i in missing_ids]})
    elif role_keys is not None:
        roles = session.scalars(
            select(Role).where(Role.tenant_id == membership.tenant_id, Role.key.in_(role_keys))
        ).all()
        found = {r.key for r in roles}
        missing = set(role_keys) - found
        if missing:
            raise NotFound("Unknown roles", details={"roles": sorted(missing)})
    else:
        roles = []

    desired_by_id = {role.id: role for role in roles}

    # Reconcile the association rows in place by role_id. Replacing the whole
    # collection can schedule a new row with the same composite key before
    # SQLAlchemy deletes the old row when a role is retained during reassignment.
    existing_by_role_id = {mr.role_id: mr for mr in membership.roles}
    for role_id, mr in list(existing_by_role_id.items()):
        if role_id not in desired_by_id:
            membership.roles.remove(mr)
    for role in roles:
        if role.id not in existing_by_role_id:
            membership.roles.append(MembershipRole(role=role, role_id=role.id))

    return sorted(r.key for r in roles)


def build_context(
    session: Session,
    user: User,
    requested_tenant_id: uuid.UUID | None,
    *,
    request_id: str | None = None,
    ip_address: str | None = None,
    auth_time: int | None = None,
    requested_branch_id: uuid.UUID | None = None,
) -> RequestContext:
    memberships = session.scalars(
        select(TenantMembership)
        .where(TenantMembership.user_id == user.id, TenantMembership.is_active.is_(True))
        .options(selectinload(TenantMembership.roles).selectinload(MembershipRole.role).selectinload(Role.permissions))
    ).all()

    membership: TenantMembership | None = None
    if requested_tenant_id is not None:
        membership = next((m for m in memberships if m.tenant_id == requested_tenant_id), None)
        if membership is None and not user.is_system_admin:
            raise Forbidden("You are not a member of this tenant")
    elif len(memberships) == 1:
        membership = memberships[0]

    tenant_id = membership.tenant_id if membership else requested_tenant_id
    if tenant_id is not None:
        tenant = session.get(Tenant, tenant_id)
        if tenant is None or not tenant.is_active:
            raise Forbidden("Tenant is not active")

    permissions: set[str] = set()
    role_keys: set[str] = set()
    if membership:
        for mr in membership.roles:
            if mr.role:
                role_keys.add(mr.role.key)
                permissions.update(rp.permission for rp in mr.role.permissions if rp)
            elif mr.role_id:
                r = session.get(Role, mr.role_id, options=[selectinload(Role.permissions)])
                if r:
                    role_keys.add(r.key)
                    permissions.update(rp.permission for rp in r.permissions if rp)
    if user.is_system_admin:
        permissions = set(ALL_PERMISSIONS)

    role_key_set = frozenset(role_keys)
    is_tenant_admin = "tenant_admin" in role_key_set
    if requested_branch_id is not None:
        if not (user.is_system_admin or is_tenant_admin):
            raise Forbidden("Only tenant administrators can switch branches")
        from app.modules.branches.models import Branch

        branch = session.scalar(select(Branch).where(Branch.id == requested_branch_id, Branch.tenant_id == tenant_id, Branch.is_active.is_(True)))
        if branch is None:
            raise Forbidden("Branch is not available in this tenant")
    if role_key_set.intersection({"broker", "salesperson", "accounts"}) and not role_key_set.intersection({"tenant_admin", "builder"}):
        if membership is None or membership.branch_id is None:
            raise Forbidden("A branch must be assigned to this membership")
        from app.modules.branches.models import Branch
        active_branch = session.scalar(select(Branch.id).where(
            Branch.id == membership.branch_id, Branch.tenant_id == tenant_id, Branch.is_active.is_(True),
        ))
        if active_branch is None:
            raise Forbidden("The assigned branch is inactive")

    return RequestContext(
        user_id=user.id,
        tenant_id=tenant_id,
        email=user.email,
        is_system_admin=user.is_system_admin,
        permissions=frozenset(permissions),
        role_keys=frozenset(role_keys),
        request_id=request_id,
        ip_address=ip_address,
        auth_time=auth_time,
        branch_id=membership.branch_id if membership else None,
        active_branch_id=requested_branch_id,
    )


def seed_default_roles(session: Session, tenant: Tenant) -> list[Role]:
    roles = []
    for key, spec in DEFAULT_ROLES.items():
        role = session.scalar(select(Role).where(Role.tenant_id == tenant.id, Role.key == key))
        if role is None:
            role = Role(tenant_id=tenant.id, key=key, name=spec["name"], description=spec.get("description"), is_builtin=True)
            session.add(role)
        else:
            role.name = spec["name"]
            role.description = spec.get("description")
        role.permissions = [RolePermission(permission=str(p)) for p in sorted(spec["permissions"])]
        roles.append(role)
    session.flush()
    return roles


def reconcile_default_roles(session: Session, tenant: Tenant) -> list[Role]:
    """Add newly shipped defaults and permissions without removing tenant customizations."""
    roles: list[Role] = []
    for key, spec in DEFAULT_ROLES.items():
        role = session.scalar(
            select(Role).where(Role.tenant_id == tenant.id, Role.key == key)
            .options(selectinload(Role.permissions))
        )
        if role is None:
            role = Role(tenant_id=tenant.id, key=key, name=spec["name"], description=spec.get("description"), is_builtin=True)
            role.permissions = [RolePermission(permission=str(p)) for p in sorted(spec["permissions"])]
            session.add(role)
        elif role.is_builtin:
            role.name = spec["name"]
            role.description = spec.get("description")
            present = {rp.permission for rp in role.permissions}
            role.permissions.extend(RolePermission(permission=str(p)) for p in sorted(spec["permissions"]) if str(p) not in present)
        roles.append(role)
    session.flush()
    return roles


def create_tenant(session: Session, ctx: RequestContext | None, *, name: str, slug: str, **extra) -> Tenant:
    if session.scalar(select(Tenant).where(Tenant.slug == slug)):
        raise Conflict("Tenant slug already in use")
    tenant = Tenant(name=name, slug=slug, **extra)
    session.add(tenant)
    session.flush()
    seed_default_roles(session, tenant)
    audit.record(session, ctx, "tenant.created", "tenant", tenant.id, tenant_id=tenant.id, metadata={"slug": slug})
    return tenant


def set_tenant_active(session: Session, ctx: RequestContext, tenant: Tenant, *, is_active: bool) -> Tenant:
    if tenant.is_active == is_active:
        return tenant
    before = tenant.is_active
    tenant.is_active = is_active
    audit.record(
        session,
        ctx,
        "tenant.status_changed",
        "tenant",
        tenant.id,
        tenant_id=tenant.id,
        changes={"is_active": {"from": before, "to": is_active}},
    )
    return tenant


def invite(session: Session, ctx: RequestContext, *, email: str, role_keys: list[str], branch_id: uuid.UUID | None = None) -> TenantInvitation:
    tenant_id = ctx.require_tenant()
    email = email.lower()
    existing = session.scalar(
        select(TenantInvitation).where(TenantInvitation.tenant_id == tenant_id, TenantInvitation.email == email)
    )
    if existing and existing.accepted_at is None:
        existing.role_keys = role_keys
        existing.branch_id = branch_id
        inv = existing
    else:
        inv = TenantInvitation(tenant_id=tenant_id, email=email, role_keys=role_keys, branch_id=branch_id, invited_by_id=ctx.user_id)
        session.add(inv)
    session.flush()
    audit.record(session, ctx, "membership.invited", "tenant_invitation", inv.id, metadata={"email": email, "roles": role_keys})
    tenant = session.get(Tenant, tenant_id)
    inv.email_queued = queue_invitation_email(session, inv, tenant.name if tenant else "your company")
    return inv


def _guard_platform_user_scope(ctx: RequestContext) -> None:
    if ctx.is_system_admin:
        raise Forbidden("Platform administrators manage tenant administrators from platform administration")


def validate_reports_to(
    session: Session,
    tenant_id: uuid.UUID,
    membership_id: uuid.UUID | None,
    reports_to_id: uuid.UUID | None,
) -> None:
    if reports_to_id is None:
        return
    if membership_id is not None and reports_to_id == membership_id:
        raise ValidationFailed("A staff member cannot report to themselves")
    mgr = session.scalar(
        select(TenantMembership).where(TenantMembership.id == reports_to_id, TenantMembership.tenant_id == tenant_id)
    )
    if mgr is None:
        raise NotFound("Manager membership not found")
    if membership_id is not None:
        visited = {membership_id}
        curr = mgr
        while curr is not None:
            if curr.id in visited:
                raise ValidationFailed("Circular reporting hierarchy is not allowed")
            visited.add(curr.id)
            curr = (
                session.scalar(
                    select(TenantMembership).where(
                        TenantMembership.id == curr.reports_to_id,
                        TenantMembership.tenant_id == tenant_id,
                    )
                )
                if curr.reports_to_id
                else None
            )


def _serialize_member(
    session: Session,
    m: TenantMembership,
    mgr_names: dict[uuid.UUID, str],
    counts: dict[uuid.UUID, int],
):
    from app.modules.identity.schemas import MemberOut, UserOut

    return MemberOut(
        membership_id=m.id,
        user=UserOut.model_validate(m.user),
        is_active=m.is_active,
        title=m.title,
        role_keys=get_membership_role_keys(session, m.id),
        role_ids=get_membership_role_ids(session, m.id),
        branch_id=m.branch_id,
        reports_to_id=m.reports_to_id,
        reports_to_name=mgr_names.get(m.reports_to_id) if m.reports_to_id else None,
        direct_reports_count=counts.get(m.id, 0),
    )


def list_members(session: Session, ctx: RequestContext) -> list:
    from sqlalchemy.orm import selectinload
    from app.modules.identity.schemas import MemberOut, UserOut

    if ctx.tenant_id is None:
        return []
    stmt = (
        select(TenantMembership)
        .join(User, User.id == TenantMembership.user_id)
        .where(TenantMembership.tenant_id == ctx.tenant_id, User.is_system_admin.is_(False))
        .options(selectinload(TenantMembership.user), selectinload(TenantMembership.roles).selectinload(MembershipRole.role))
    )
    rows = session.scalars(stmt).all()
    mgr_names = {m.id: (m.user.display_name or m.user.email or "Staff") for m in rows}
    counts: dict[uuid.UUID, int] = {}
    for m in rows:
        if m.reports_to_id:
            counts[m.reports_to_id] = counts.get(m.reports_to_id, 0) + 1
    return [
        MemberOut(
            membership_id=m.id,
            user=UserOut.model_validate(m.user),
            is_active=m.is_active,
            title=m.title,
            role_keys=sorted(r.role.key for r in m.roles if r.role),
            role_ids=[r.role_id for r in m.roles if r.role_id],
            branch_id=m.branch_id,
            reports_to_id=m.reports_to_id,
            reports_to_name=mgr_names.get(m.reports_to_id) if m.reports_to_id else None,
            direct_reports_count=counts.get(m.id, 0),
        )
        for m in rows
    ]


def create_member(session: Session, ctx: RequestContext, body) -> object:
    from sqlalchemy import func
    from sqlalchemy.orm import selectinload
    from app.modules.branches.models import Branch

    _guard_platform_user_scope(ctx)
    tenant_id = ctx.require_tenant()
    clean_email = body.email.strip().lower()
    validate_reports_to(session, tenant_id, None, body.reports_to_id)

    user = session.scalar(select(User).where(func.lower(User.email) == clean_email))
    if user is None:
        user = User(
            oidc_issuer="local-staff",
            oidc_subject=clean_email,
            email=clean_email,
            email_verified=False,
            display_name=body.display_name or clean_email.split("@")[0].title(),
            phone=body.phone,
            is_active=True,
        )
        session.add(user)
        session.flush()
    else:
        existing = session.scalar(
            select(TenantMembership).where(TenantMembership.tenant_id == tenant_id, TenantMembership.user_id == user.id)
        )
        if existing is not None:
            raise ValidationFailed("User is already a member of this organization")
        if body.display_name:
            user.display_name = body.display_name
        if body.phone:
            user.phone = body.phone

    branch_id = body.branch_id
    if branch_id is not None:
        branch = session.scalar(
            select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id, Branch.is_active.is_(True))
        )
        if branch is None:
            raise NotFound("Branch not found")

    m = TenantMembership(
        tenant_id=tenant_id,
        user_id=user.id,
        is_active=True,
        title=body.title,
        branch_id=branch_id,
        reports_to_id=body.reports_to_id,
        invited_by_id=ctx.user_id,
    )
    session.add(m)
    session.flush()
    role_keys = set_membership_roles(session, m, role_keys=body.role_keys or ["salesperson"])
    session.flush()
    audit.record(session, ctx, "membership.created", "tenant_membership", m.id, metadata={"email": clean_email, "roles": role_keys})
    mgr = (
        session.scalar(select(TenantMembership).where(TenantMembership.id == m.reports_to_id).options(selectinload(TenantMembership.user)))
        if m.reports_to_id
        else None
    )
    mgr_names = {mgr.id: (mgr.user.display_name or mgr.user.email or "Staff")} if mgr else {}
    return _serialize_member(session, m, mgr_names, {})


def update_member(session: Session, ctx: RequestContext, membership_id: uuid.UUID, body) -> object:
    from sqlalchemy import func
    from sqlalchemy.orm import selectinload
    from app.modules.branches.models import Branch

    _guard_platform_user_scope(ctx)
    m = session.scalar(
        select(TenantMembership).where(TenantMembership.id == membership_id).options(selectinload(TenantMembership.user))
    )
    if m is None or m.tenant_id != ctx.tenant_id or m.user.is_system_admin:
        raise NotFound("Member not found")

    before_role_keys = get_membership_role_keys(session, m.id)
    before_role_ids = get_membership_role_ids(session, m.id)
    before = {
        "roles": before_role_keys,
        "role_ids": [str(i) for i in before_role_ids],
        "is_active": m.is_active,
        "title": m.title,
        "reports_to_id": str(m.reports_to_id) if m.reports_to_id else None,
    }

    if "branch_id" in body.model_fields_set:
        branch = (
            session.scalar(
                select(Branch).where(Branch.id == body.branch_id, Branch.tenant_id == ctx.require_tenant(), Branch.is_active.is_(True))
            )
            if body.branch_id
            else None
        )
        if body.branch_id is not None and branch is None:
            raise NotFound("Branch not found")
        m.branch_id = body.branch_id

    if "reports_to_id" in body.model_fields_set:
        validate_reports_to(session, ctx.require_tenant(), m.id, body.reports_to_id)
        m.reports_to_id = body.reports_to_id

    if body.display_name is not None:
        m.user.display_name = body.display_name
    if body.phone is not None:
        m.user.phone = body.phone

    current_role_keys: list[str] = before_role_keys
    if body.role_ids is not None or body.role_keys is not None:
        if m.user_id == ctx.user_id:
            requested_keys = set(body.role_keys or [])
            if body.role_ids is not None and body.role_ids:
                requested_keys |= set(
                    session.scalars(select(Role.key).where(Role.tenant_id == ctx.require_tenant(), Role.id.in_(body.role_ids))).all()
                )
            if requested_keys != set(before_role_keys):
                raise Forbidden("You cannot modify your own roles or permissions")
        current_role_keys = set_membership_roles(session, m, role_keys=body.role_keys, role_ids=body.role_ids)

    if body.is_active is not None:
        if m.user_id == ctx.user_id and not body.is_active:
            raise ValidationFailed("You cannot deactivate yourself")
        m.is_active = body.is_active
    if body.title is not None:
        m.title = body.title

    if set(current_role_keys).intersection({"broker", "salesperson", "accounts"}) and m.branch_id is None:
        raise ValidationFailed("Branch-scoped roles require an assigned branch")

    session.flush()
    after_role_keys = get_membership_role_keys(session, m.id)
    after_role_ids = get_membership_role_ids(session, m.id)
    after = {
        "roles": after_role_keys,
        "role_ids": [str(i) for i in after_role_ids],
        "is_active": m.is_active,
        "title": m.title,
        "branch_id": str(m.branch_id) if m.branch_id else None,
        "reports_to_id": str(m.reports_to_id) if m.reports_to_id else None,
    }
    audit.record(session, ctx, "membership.updated", "tenant_membership", m.id, changes={"from": before, "to": after})
    mgr = (
        session.scalar(select(TenantMembership).where(TenantMembership.id == m.reports_to_id).options(selectinload(TenantMembership.user)))
        if m.reports_to_id
        else None
    )
    mgr_names = {mgr.id: (mgr.user.display_name or mgr.user.email or "Staff")} if mgr else {}
    cnt = int(session.scalar(select(func.count(TenantMembership.id)).where(TenantMembership.reports_to_id == m.id)) or 0)
    return _serialize_member(session, m, mgr_names, {m.id: cnt})


def build_organization_chart(session: Session, ctx: RequestContext):
    """Deep org-chart builder: enforces role/tenant scope, counts reporting lines, partitions branches."""
    from sqlalchemy.orm import selectinload

    from app.modules.branches.models import Branch
    from app.modules.identity.schemas import (
        OrganizationChartBranch,
        OrganizationChartInvitation,
        OrganizationChartMember,
        OrganizationChartOut,
        OrganizationChartTenant,
    )

    if not ctx.is_system_admin and "tenant_admin" not in ctx.role_keys:
        raise Forbidden("Tenant administrator or system administrator access required")

    tenant_stmt = select(Tenant).order_by(Tenant.name)
    if not ctx.is_system_admin:
        tenant_id = ctx.require_tenant()
        active_membership = session.scalar(
            select(TenantMembership.id).where(
                TenantMembership.user_id == ctx.user_id,
                TenantMembership.tenant_id == tenant_id,
                TenantMembership.is_active.is_(True),
            )
        )
        if active_membership is None:
            raise Forbidden("Organization chart is only available to active members of this tenant")
        tenant_stmt = tenant_stmt.where(Tenant.id == tenant_id)

    tenants = session.scalars(tenant_stmt).all()
    tenant_ids = [tenant.id for tenant in tenants]
    if not tenant_ids:
        return OrganizationChartOut(tenants=[])

    branches_by_tenant: dict[uuid.UUID, list[Branch]] = {tenant_id: [] for tenant_id in tenant_ids}
    for branch in session.scalars(select(Branch).where(Branch.tenant_id.in_(tenant_ids)).order_by(Branch.name)):
        branches_by_tenant[branch.tenant_id].append(branch)

    member_rows = session.scalars(
        select(TenantMembership)
        .join(User, User.id == TenantMembership.user_id)
        .where(TenantMembership.tenant_id.in_(tenant_ids), User.is_system_admin.is_(False))
        .options(selectinload(TenantMembership.user), selectinload(TenantMembership.roles).selectinload(MembershipRole.role))
        .order_by(TenantMembership.created_at, User.display_name)
    ).all()
    invitations = session.scalars(
        select(TenantInvitation)
        .where(TenantInvitation.tenant_id.in_(tenant_ids), TenantInvitation.accepted_at.is_(None))
        .order_by(TenantInvitation.created_at, TenantInvitation.email)
    ).all()

    members_by_tenant: dict[uuid.UUID, list[OrganizationChartMember]] = {tenant_id: [] for tenant_id in tenant_ids}
    membership_by_id = {membership.id: membership for membership in member_rows}
    reports_count: dict[uuid.UUID, int] = {}
    for membership in member_rows:
        if membership.reports_to_id:
            reports_count[membership.reports_to_id] = reports_count.get(membership.reports_to_id, 0) + 1
    for membership in member_rows:
        mgr = membership_by_id.get(membership.reports_to_id) if membership.reports_to_id else None
        members_by_tenant[membership.tenant_id].append(
            OrganizationChartMember(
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
                reports_to_id=membership.reports_to_id,
                reports_to_name=(mgr.user.display_name or mgr.user.email) if mgr else None,
                direct_reports_count=reports_count.get(membership.id, 0),
            )
        )

    invites_by_tenant: dict[uuid.UUID, list[OrganizationChartInvitation]] = {tenant_id: [] for tenant_id in tenant_ids}
    for invitation in invitations:
        invites_by_tenant[invitation.tenant_id].append(
            OrganizationChartInvitation(
                id=invitation.id,
                email=invitation.email,
                role_keys=sorted(invitation.role_keys or []),
                created_at=invitation.created_at,
                expires_at=invitation.expires_at,
            )
        )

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
        tenant_charts.append(
            OrganizationChartTenant(
                id=tenant.id,
                name=tenant.name,
                slug=tenant.slug,
                is_active=tenant.is_active,
                leadership=leadership,
                branches=[
                    OrganizationChartBranch(
                        id=branch.id,
                        code=branch.code,
                        name=branch.name,
                        is_active=branch.is_active,
                        members=members_by_branch[branch.id],
                        invitations=invitations_by_branch[branch.id],
                    )
                    for branch in branches
                ],
                unassigned_members=unassigned_members,
                unassigned_invitations=unassigned_invitations,
            )
        )
    return OrganizationChartOut(tenants=tenant_charts)
