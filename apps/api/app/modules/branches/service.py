"""Deep domain module for branches, branch property reassignment, and salesperson inventory."""

import uuid

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.modules.audit import service as audit
from app.modules.branches.cascade import BranchCascadeContext, move_to_branch, run_branch_cascades
from app.modules.branches.models import Branch, SalespersonInventoryAssignment
from app.modules.branches.schemas import BranchCreate, BranchUpdate, SalespersonOut
from app.modules.identity.models import MembershipRole, Role, TenantMembership, User
from app.modules.properties.models import Property
from app.modules.sales.models import SalesUnit


def _can_access_all_branches(ctx: RequestContext) -> bool:
    return ctx.is_system_admin or "tenant_admin" in ctx.role_keys or "builder" in ctx.role_keys


def _active_branch(session: Session, tenant_id: uuid.UUID, branch_id: uuid.UUID) -> Branch:
    branch = session.scalar(
        select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id, Branch.is_active.is_(True))
    )
    if branch is None:
        raise NotFound("Branch not found")
    return branch


def get_branch(session: Session, ctx: RequestContext, branch_id: uuid.UUID) -> Branch:
    branch = _active_branch(session, ctx.require_tenant(), branch_id)
    if not _can_access_all_branches(ctx) and branch.id != ctx.branch_id:
        raise NotFound("Branch not found")
    return branch


def list_branches(session: Session, ctx: RequestContext) -> list[Branch]:
    stmt = select(Branch).where(Branch.tenant_id == ctx.require_tenant(), Branch.is_active.is_(True))
    if not _can_access_all_branches(ctx):
        if ctx.branch_id is None:
            return []
        stmt = stmt.where(Branch.id == ctx.branch_id)
    return list(session.scalars(stmt.order_by(Branch.name)).all())


def create_branch(session: Session, ctx: RequestContext, body: BranchCreate) -> Branch:
    tenant_id = ctx.require_tenant()
    if session.scalar(select(Branch.id).where(Branch.tenant_id == tenant_id, Branch.code == body.code)):
        raise Conflict("Branch code already exists")
    branch = Branch(tenant_id=tenant_id, **body.model_dump())
    session.add(branch)
    session.flush()
    audit.record(session, ctx, "branch.created", "branch", branch.id, metadata={"code": branch.code})
    return branch


def update_branch(session: Session, ctx: RequestContext, branch_id: uuid.UUID, body: BranchUpdate) -> Branch:
    branch = _active_branch(session, ctx.require_tenant(), branch_id)
    before = audit.snapshot(branch)
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(branch, key, value)
    session.flush()
    audit.record_update(session, ctx, "branch", branch, before)
    return branch


def assign_properties(session: Session, ctx: RequestContext, branch_id: uuid.UUID, property_ids: list[uuid.UUID]) -> int:
    ctx.forbid_system_admin("assign properties to branches")
    tenant_id = ctx.require_tenant()
    get_branch(session, ctx, branch_id)
    unique_ids = set(property_ids)
    properties = session.scalars(
        select(Property).where(Property.tenant_id == tenant_id, Property.id.in_(unique_ids))
    ).all()
    if len(properties) != len(unique_ids):
        raise NotFound("One or more properties were not found")
    changed = 0
    for prop in properties:
        changed += move_to_branch(session, ctx, prop, branch_id, "property")
        changed += run_branch_cascades(
            BranchCascadeContext(
                session=session,
                ctx=ctx,
                tenant_id=tenant_id,
                branch_id=branch_id,
                property_id=prop.id,
            )
        )
    return changed


def list_salespeople(session: Session, ctx: RequestContext, branch_id: uuid.UUID) -> list[SalespersonOut]:
    get_branch(session, ctx, branch_id)
    rows = session.execute(
        select(TenantMembership.id, User.id, User.email, User.display_name)
        .join(User, User.id == TenantMembership.user_id)
        .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
        .join(Role, Role.id == MembershipRole.role_id)
        .where(
            TenantMembership.tenant_id == ctx.require_tenant(),
            TenantMembership.branch_id == branch_id,
            TenantMembership.is_active.is_(True),
            Role.key == "salesperson",
        )
        .order_by(User.display_name, User.email)
    ).all()
    return [SalespersonOut(membership_id=row[0], id=row[1], email=row[2], display_name=row[3]) for row in rows]


def list_assignments(
    session: Session, ctx: RequestContext, branch_id: uuid.UUID, user_id: uuid.UUID
) -> list[SalespersonInventoryAssignment]:
    get_branch(session, ctx, branch_id)
    return list(
        session.scalars(
            select(SalespersonInventoryAssignment)
            .where(
                SalespersonInventoryAssignment.tenant_id == ctx.require_tenant(),
                SalespersonInventoryAssignment.branch_id == branch_id,
                SalespersonInventoryAssignment.salesperson_user_id == user_id,
            )
            .order_by(SalespersonInventoryAssignment.assigned_at.desc())
        ).all()
    )


def unit_assignments(
    session: Session, ctx: RequestContext, branch_id: uuid.UUID, unit_id: uuid.UUID
) -> list[SalespersonInventoryAssignment]:
    get_branch(session, ctx, branch_id)
    tenant_id = ctx.require_tenant()
    unit = session.scalar(
        select(SalesUnit.id).where(
            SalesUnit.id == unit_id,
            SalesUnit.tenant_id == tenant_id,
            or_(SalesUnit.branch_id == branch_id, SalesUnit.branch_id.is_(None)),
        )
    )
    if unit is None:
        raise NotFound("Sales unit not found")
    return list(
        session.scalars(
            select(SalespersonInventoryAssignment).where(
                SalespersonInventoryAssignment.tenant_id == tenant_id,
                SalespersonInventoryAssignment.branch_id == branch_id,
                SalespersonInventoryAssignment.unit_id == unit_id,
            )
        ).all()
    )


def assign_inventory(
    session: Session, ctx: RequestContext, branch_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID
) -> SalespersonInventoryAssignment:
    ctx.forbid_system_admin("assign or reassign inventory")
    branch = get_branch(session, ctx, branch_id)
    tenant_id = ctx.require_tenant()
    membership = session.scalar(
        select(TenantMembership).where(
            TenantMembership.tenant_id == tenant_id,
            TenantMembership.user_id == user_id,
            TenantMembership.branch_id == branch_id,
            TenantMembership.is_active.is_(True),
        )
    )
    unit = session.scalar(
        select(SalesUnit).where(
            SalesUnit.id == unit_id,
            SalesUnit.tenant_id == branch.tenant_id,
            or_(SalesUnit.branch_id == branch_id, SalesUnit.branch_id.is_(None)),
        )
    )
    if membership is None or unit is None:
        raise NotFound("Salesperson or unit not found in this branch")
    role_exists = session.scalar(
        select(MembershipRole.membership_id).join(Role).where(MembershipRole.membership_id == membership.id, Role.key == "salesperson")
    )
    if role_exists is None:
        raise ValidationFailed("Inventory can only be assigned to a salesperson")
    if unit.branch_id is None:
        unit.branch_id = branch_id
    assignment = session.scalar(
        select(SalespersonInventoryAssignment).where(
            SalespersonInventoryAssignment.tenant_id == tenant_id,
            SalespersonInventoryAssignment.branch_id == branch_id,
            SalespersonInventoryAssignment.salesperson_user_id == user_id,
            SalespersonInventoryAssignment.unit_id == unit_id,
        )
    )
    if assignment is None:
        assignment = SalespersonInventoryAssignment(
            tenant_id=branch.tenant_id,
            branch_id=branch_id,
            salesperson_user_id=user_id,
            unit_id=unit_id,
            assigned_by_id=ctx.user_id,
        )
        session.add(assignment)
        session.flush()
        audit.record(
            session,
            ctx,
            "inventory.assigned",
            "sales_unit",
            unit_id,
            metadata={"salesperson_user_id": str(user_id), "branch_id": str(branch_id)},
        )
    return assignment


def unassign_inventory(
    session: Session, ctx: RequestContext, branch_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID
) -> None:
    ctx.forbid_system_admin("unassign inventory")
    get_branch(session, ctx, branch_id)
    assignment = session.scalar(
        select(SalespersonInventoryAssignment).where(
            SalespersonInventoryAssignment.tenant_id == ctx.require_tenant(),
            SalespersonInventoryAssignment.branch_id == branch_id,
            SalespersonInventoryAssignment.salesperson_user_id == user_id,
            SalespersonInventoryAssignment.unit_id == unit_id,
        )
    )
    if assignment is None:
        raise NotFound("Inventory assignment not found")
    session.delete(assignment)
    audit.record(
        session,
        ctx,
        "inventory.unassigned",
        "sales_unit",
        unit_id,
        metadata={"salesperson_user_id": str(user_id), "branch_id": str(branch_id)},
    )
