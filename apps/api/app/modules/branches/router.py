import uuid
from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import or_, select

from app.core.deps import DB, TenantCtx, requires
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.core.permissions import P
from app.core.schemas import ORMModel
from app.modules.audit import service as audit
from app.modules.branches.models import Branch, SalespersonInventoryAssignment
from app.modules.deals.models import Deal
from app.modules.identity.models import MembershipRole, Role, TenantMembership, User
from app.modules.inventory.models import SiteRecord, SiteRecordRevision
from app.modules.payments.models import Payment, PaymentMilestone as AcquisitionMilestone
from app.modules.properties.models import Property
from app.modules.sales.models import Booking, BuyerPaymentReceipt, DemandNote, InventoryReservation, Lead, PaymentMilestone, Project, SalesUnit

router = APIRouter(prefix="/branches", tags=["branches"])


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


@router.get("", response_model=list[BranchOut])
def list_branches(db: DB, ctx=requires(P.BRANCH_READ)):
    stmt = select(Branch).where(Branch.tenant_id == ctx.require_tenant(), Branch.is_active.is_(True))
    if "tenant_admin" not in ctx.role_keys and not ctx.is_system_admin and "builder" not in ctx.role_keys:
        if ctx.branch_id is None:
            return []
        stmt = stmt.where(Branch.id == ctx.branch_id)
    return db.scalars(stmt.order_by(Branch.name)).all()


@router.post("", response_model=BranchOut, status_code=201)
def create_branch(body: BranchCreate, db: DB, ctx=requires(P.BRANCH_MANAGE)):
    if db.scalar(select(Branch.id).where(Branch.tenant_id == ctx.require_tenant(), Branch.code == body.code)):
        raise Conflict("Branch code already exists")
    branch = Branch(tenant_id=ctx.require_tenant(), **body.model_dump())
    db.add(branch)
    db.flush()
    audit.record(db, ctx, "branch.created", "branch", branch.id, metadata={"code": branch.code})
    return branch


@router.patch("/{branch_id}", response_model=BranchOut)
def update_branch(branch_id: uuid.UUID, body: BranchUpdate, db: DB, ctx=requires(P.BRANCH_MANAGE)):
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == ctx.require_tenant(), Branch.is_active.is_(True)))
    if branch is None:
        raise NotFound("Branch not found")
    before = audit.snapshot(branch)
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(branch, key, value)
    db.flush()
    audit.record_update(db, ctx, "branch", branch, before)
    return branch


@router.post("/{branch_id}/properties")
def assign_properties(branch_id: uuid.UUID, body: PropertyAssignmentIn, db: DB, ctx=requires(P.BRANCH_MANAGE)):
    ctx.forbid_system_admin("assign properties to branches")
    branch = _branch(db, ctx, branch_id)
    properties = db.scalars(select(Property).where(
        Property.tenant_id == ctx.require_tenant(), Property.id.in_(set(body.property_ids)),
    )).all()
    if len(properties) != len(set(body.property_ids)):
        raise NotFound("One or more properties were not found")
    changed = 0
    for prop in properties:
        changed += _move_to_branch(db, ctx, prop, branch_id, "property")
        deals = db.scalars(select(Deal).where(Deal.tenant_id == ctx.require_tenant(), Deal.property_id == prop.id)).all()
        for deal in deals:
            changed += _move_to_branch(db, ctx, deal, branch_id, "deal")
        deal_ids = [deal.id for deal in deals]
        projects = db.scalars(select(Project).where(
            Project.tenant_id == ctx.require_tenant(),
            (Project.property_id == prop.id) | (Project.source_deal_id.in_(deal_ids) if deal_ids else False),
        )).all()
        for project in projects:
            changed += _move_to_branch(db, ctx, project, branch_id, "project")
        project_ids = [project.id for project in projects]
        units = db.scalars(select(SalesUnit).where(SalesUnit.tenant_id == ctx.require_tenant(), SalesUnit.project_id.in_(project_ids))).all() if project_ids else []
        for unit in units:
            changed += _move_to_branch(db, ctx, unit, branch_id, "sales_unit")
        unit_ids = [unit.id for unit in units]
        leads = db.scalars(select(Lead).where(Lead.tenant_id == ctx.require_tenant(), Lead.project_id.in_(project_ids))).all() if project_ids else []
        for lead in leads:
            changed += _move_to_branch(db, ctx, lead, branch_id, "lead")
        reservations = db.scalars(select(InventoryReservation).where(InventoryReservation.tenant_id == ctx.require_tenant(), InventoryReservation.unit_id.in_(unit_ids))).all() if unit_ids else []
        for row in reservations:
            changed += _move_to_branch(db, ctx, row, branch_id, "reservation")
        bookings = db.scalars(select(Booking).where(Booking.tenant_id == ctx.require_tenant(), Booking.unit_id.in_(unit_ids))).all() if unit_ids else []
        for row in bookings:
            changed += _move_to_branch(db, ctx, row, branch_id, "booking")
        for model, ids, label in ((PaymentMilestone, project_ids, "project_payment_milestone"), (AcquisitionMilestone, deal_ids, "payment_milestone"), (Payment, deal_ids, "payment")):
            if not ids:
                continue
            foreign_key = model.project_id if model is PaymentMilestone else model.deal_id
            for row in db.scalars(select(model).where(model.tenant_id == ctx.require_tenant(), foreign_key.in_(ids))).all():
                changed += _move_to_branch(db, ctx, row, branch_id, label)
        demand_notes = db.scalars(select(DemandNote).where(DemandNote.tenant_id == ctx.require_tenant(), DemandNote.booking_id.in_([b.id for b in bookings]))).all() if bookings else []
        for row in demand_notes:
            changed += _move_to_branch(db, ctx, row, branch_id, "demand_note")
        for receipt in db.scalars(select(BuyerPaymentReceipt).where(BuyerPaymentReceipt.tenant_id == ctx.require_tenant(), BuyerPaymentReceipt.demand_note_id.in_([n.id for n in demand_notes]))).all() if demand_notes else []:
            changed += _move_to_branch(db, ctx, receipt, branch_id, "buyer_payment_receipt")
        site_records = db.scalars(select(SiteRecord).where(SiteRecord.tenant_id == ctx.require_tenant(), SiteRecord.property_id == prop.id)).all()
        for record in site_records:
            changed += _move_to_branch(db, ctx, record, branch_id, "site_record")
            revisions = db.scalars(select(SiteRecordRevision).where(SiteRecordRevision.site_record_id == record.id)).all()
            for revision in revisions:
                changed += _move_to_branch(db, ctx, revision, branch_id, "site_record_revision")
    return {"updated": changed}


@router.get("/{branch_id}/salespeople")
def branch_salespeople(branch_id: uuid.UUID, db: DB, ctx=requires(P.BRANCH_READ)):
    _branch(db, ctx, branch_id)
    rows = db.execute(
        select(TenantMembership.id, User.id, User.email, User.display_name)
        .join(User, User.id == TenantMembership.user_id)
        .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
        .join(Role, Role.id == MembershipRole.role_id)
        .where(TenantMembership.tenant_id == ctx.require_tenant(), TenantMembership.branch_id == branch_id,
               TenantMembership.is_active.is_(True), Role.key == "salesperson")
        .order_by(User.display_name, User.email)
    ).all()
    return [{"membership_id": row[0], "id": row[1], "email": row[2], "display_name": row[3]} for row in rows]


@router.get("/{branch_id}/salespeople/{user_id}/assignments", response_model=list[AssignmentOut])
def list_assignments(branch_id: uuid.UUID, user_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    _branch(db, ctx, branch_id)
    return db.scalars(select(SalespersonInventoryAssignment).where(
        SalespersonInventoryAssignment.tenant_id == ctx.require_tenant(),
        SalespersonInventoryAssignment.branch_id == branch_id,
        SalespersonInventoryAssignment.salesperson_user_id == user_id,
    ).order_by(SalespersonInventoryAssignment.assigned_at.desc())).all()


@router.get("/{branch_id}/units/{unit_id}/assignments", response_model=list[AssignmentOut])
def unit_assignments(branch_id: uuid.UUID, unit_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    _branch(db, ctx, branch_id)
    unit = db.scalar(select(SalesUnit.id).where(
        SalesUnit.id == unit_id,
        SalesUnit.tenant_id == ctx.require_tenant(),
        or_(SalesUnit.branch_id == branch_id, SalesUnit.branch_id.is_(None)),
    ))
    if unit is None:
        raise NotFound("Sales unit not found")
    return db.scalars(select(SalespersonInventoryAssignment).where(
        SalespersonInventoryAssignment.tenant_id == ctx.require_tenant(),
        SalespersonInventoryAssignment.branch_id == branch_id,
        SalespersonInventoryAssignment.unit_id == unit_id,
    )).all()


@router.post("/{branch_id}/salespeople/{user_id}/assignments/{unit_id}", response_model=AssignmentOut, status_code=201)
def assign_inventory(branch_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    ctx.forbid_system_admin("assign or reassign inventory")
    branch = _branch(db, ctx, branch_id)
    membership = db.scalar(select(TenantMembership).where(
        TenantMembership.tenant_id == ctx.require_tenant(), TenantMembership.user_id == user_id,
        TenantMembership.branch_id == branch_id, TenantMembership.is_active.is_(True),
    ))
    unit = db.scalar(select(SalesUnit).where(
        SalesUnit.id == unit_id,
        SalesUnit.tenant_id == branch.tenant_id,
        or_(SalesUnit.branch_id == branch_id, SalesUnit.branch_id.is_(None)),
    ))
    if membership is None or unit is None:
        raise NotFound("Salesperson or unit not found in this branch")
    role_exists = db.scalar(select(MembershipRole.membership_id).join(Role).where(
        MembershipRole.membership_id == membership.id, Role.key == "salesperson"))
    if role_exists is None:
        raise ValidationFailed("Inventory can only be assigned to a salesperson")
    if unit.branch_id is None:
        unit.branch_id = branch_id
    assignment = db.scalar(select(SalespersonInventoryAssignment).where(
        SalespersonInventoryAssignment.salesperson_user_id == user_id,
        SalespersonInventoryAssignment.unit_id == unit_id,
    ))
    if assignment is None:
        assignment = SalespersonInventoryAssignment(
            tenant_id=branch.tenant_id, branch_id=branch_id, salesperson_user_id=user_id,
            unit_id=unit_id, assigned_by_id=ctx.user_id,
        )
        db.add(assignment)
        db.flush()
        audit.record(db, ctx, "inventory.assigned", "sales_unit", unit_id, metadata={"salesperson_user_id": str(user_id), "branch_id": str(branch_id)})
    return assignment


@router.delete("/{branch_id}/salespeople/{user_id}/assignments/{unit_id}", status_code=204)
def unassign_inventory(branch_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    ctx.forbid_system_admin("unassign inventory")
    _branch(db, ctx, branch_id)
    assignment = db.scalar(select(SalespersonInventoryAssignment).where(
        SalespersonInventoryAssignment.tenant_id == ctx.require_tenant(),
        SalespersonInventoryAssignment.branch_id == branch_id,
        SalespersonInventoryAssignment.salesperson_user_id == user_id,
        SalespersonInventoryAssignment.unit_id == unit_id,
    ))
    if assignment is None:
        raise NotFound("Inventory assignment not found")
    db.delete(assignment)
    audit.record(db, ctx, "inventory.unassigned", "sales_unit", unit_id, metadata={"salesperson_user_id": str(user_id), "branch_id": str(branch_id)})
    return None


def _branch(db: DB, ctx: TenantCtx, branch_id: uuid.UUID) -> Branch:
    branch = db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == ctx.require_tenant(), Branch.is_active.is_(True)))
    if branch is None:
        raise NotFound("Branch not found")
    if not (ctx.is_system_admin or "tenant_admin" in ctx.role_keys or "builder" in ctx.role_keys) and branch.id != ctx.branch_id:
        raise NotFound("Branch not found")
    return branch


def _move_to_branch(db: DB, ctx: TenantCtx, record, branch_id: uuid.UUID, entity: str) -> int:
    if record.branch_id == branch_id:
        return 0
    before = record.branch_id
    record.branch_id = branch_id
    audit.record(db, ctx, f"{entity}.branch_assigned", entity, record.id, changes={
        "branch_id": {"from": str(before) if before else None, "to": str(branch_id)},
    })
    return 1
