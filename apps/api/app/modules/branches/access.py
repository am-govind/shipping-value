"""Branch-scoped inventory visibility policy registered into core.tenancy."""

import uuid
from dataclasses import dataclass

from sqlalchemy import ColumnElement, exists, false, or_, select, true
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.tenancy import is_salesperson_scoped, register_visibility_policy
from app.modules.branches.models import SalespersonInventoryAssignment


@dataclass(frozen=True)
class _SalespersonScope:
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    user_id: uuid.UUID


def _salesperson_scope(ctx: RequestContext) -> tuple[bool, _SalespersonScope | None]:
    if not is_salesperson_scoped(ctx):
        return False, None
    if ctx.branch_id is None:
        return True, None
    return True, _SalespersonScope(
        tenant_id=ctx.require_tenant(),
        branch_id=ctx.branch_id,
        user_id=ctx.user_id,
    )


def _has_any_assignment_clause(scope: _SalespersonScope):
    return exists(
        select(SalespersonInventoryAssignment.id).where(
            SalespersonInventoryAssignment.tenant_id == scope.tenant_id,
            SalespersonInventoryAssignment.branch_id == scope.branch_id,
            SalespersonInventoryAssignment.salesperson_user_id == scope.user_id,
        )
    )


def _assigned_unit_ids(scope: _SalespersonScope):
    return select(SalespersonInventoryAssignment.unit_id).where(
        SalespersonInventoryAssignment.tenant_id == scope.tenant_id,
        SalespersonInventoryAssignment.branch_id == scope.branch_id,
        SalespersonInventoryAssignment.salesperson_user_id == scope.user_id,
    )


def _sales_unit_list_predicate(model: type, ctx: RequestContext) -> ColumnElement[bool]:
    scoped, scope = _salesperson_scope(ctx)
    if not scoped:
        return true()
    if scope is None:
        return false()
    has_any = _has_any_assignment_clause(scope)
    assigned = _assigned_unit_ids(scope)
    return or_(~has_any, model.id.in_(assigned))  # type: ignore[attr-defined]


def _sales_unit_item_predicate(session: Session, obj: object, ctx: RequestContext) -> bool:
    scoped, scope = _salesperson_scope(ctx)
    if not scoped:
        return True
    if scope is None:
        return False
    if not session.scalar(select(_has_any_assignment_clause(scope))):
        return True
    unit_id = getattr(obj, "id")
    return bool(session.scalar(select(exists(_assigned_unit_ids(scope).where(SalespersonInventoryAssignment.unit_id == unit_id)))))


register_visibility_policy(
    "sales_units",
    list_predicate=_sales_unit_list_predicate,
    item_predicate=_sales_unit_item_predicate,
)
