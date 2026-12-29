import uuid

from fastapi import APIRouter

from app.core.deps import DB, requires
from app.core.permissions import P
from app.modules.branches import service
from app.modules.branches.schemas import (
    AssignmentOut,
    BranchCreate,
    BranchOut,
    BranchUpdate,
    PropertyAssignmentIn,
    SalespersonOut,
)

router = APIRouter(prefix="/branches", tags=["branches"])


@router.get("", response_model=list[BranchOut])
def list_branches(db: DB, ctx=requires(P.BRANCH_READ)):
    return service.list_branches(db, ctx)


@router.post("", response_model=BranchOut, status_code=201)
def create_branch(body: BranchCreate, db: DB, ctx=requires(P.BRANCH_MANAGE)):
    return service.create_branch(db, ctx, body)


@router.patch("/{branch_id}", response_model=BranchOut)
def update_branch(branch_id: uuid.UUID, body: BranchUpdate, db: DB, ctx=requires(P.BRANCH_MANAGE)):
    return service.update_branch(db, ctx, branch_id, body)


@router.post("/{branch_id}/properties")
def assign_properties(branch_id: uuid.UUID, body: PropertyAssignmentIn, db: DB, ctx=requires(P.BRANCH_MANAGE)):
    return {"updated": service.assign_properties(db, ctx, branch_id, body.property_ids)}


@router.get("/{branch_id}/salespeople", response_model=list[SalespersonOut])
def branch_salespeople(branch_id: uuid.UUID, db: DB, ctx=requires(P.BRANCH_READ)):
    return service.list_salespeople(db, ctx, branch_id)


@router.get("/{branch_id}/salespeople/{user_id}/assignments", response_model=list[AssignmentOut])
def list_assignments(branch_id: uuid.UUID, user_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    return service.list_assignments(db, ctx, branch_id, user_id)


@router.get("/{branch_id}/units/{unit_id}/assignments", response_model=list[AssignmentOut])
def unit_assignments(branch_id: uuid.UUID, unit_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    return service.unit_assignments(db, ctx, branch_id, unit_id)


@router.post("/{branch_id}/salespeople/{user_id}/assignments/{unit_id}", response_model=AssignmentOut, status_code=201)
def assign_inventory(branch_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    return service.assign_inventory(db, ctx, branch_id, user_id, unit_id)


@router.delete("/{branch_id}/salespeople/{user_id}/assignments/{unit_id}", status_code=204)
def unassign_inventory(branch_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID, db: DB, ctx=requires(P.INVENTORY_ASSIGN)):
    service.unassign_inventory(db, ctx, branch_id, user_id, unit_id)
    return None
