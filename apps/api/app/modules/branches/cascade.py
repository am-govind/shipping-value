"""Branch reassignment cascade seam.

Owning domain modules register handlers to move their branch-scoped records
without ``branches`` importing every downstream model.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.modules.audit import service as audit


@dataclass
class BranchCascadeContext:
    session: Session
    ctx: RequestContext
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    property_id: uuid.UUID
    deal_ids: list[uuid.UUID] = field(default_factory=list)


BranchCascadeHandler = Callable[[BranchCascadeContext], int]
_CASCADE_HANDLERS: list[tuple[int, BranchCascadeHandler]] = []


def register_branch_cascade(handler: BranchCascadeHandler, *, order: int = 50) -> None:
    """Register a branch-reassignment cascade handler (lower ``order`` runs earlier)."""
    if any(existing is handler for _, existing in _CASCADE_HANDLERS):
        return
    _CASCADE_HANDLERS.append((order, handler))
    _CASCADE_HANDLERS.sort(key=lambda item: item[0])


def move_to_branch(session: Session, ctx: RequestContext, record, branch_id: uuid.UUID, entity: str) -> int:
    if record.branch_id == branch_id:
        return 0
    before = record.branch_id
    record.branch_id = branch_id
    audit.record(
        session,
        ctx,
        f"{entity}.branch_assigned",
        entity,
        record.id,
        changes={"branch_id": {"from": str(before) if before else None, "to": str(branch_id)}},
    )
    return 1


def run_branch_cascades(cascade: BranchCascadeContext) -> int:
    changed = 0
    for _, handler in _CASCADE_HANDLERS:
        changed += handler(cascade)
    return changed
