"""Service-layer tenant enforcement. All tenant-owned reads must go through these helpers."""

import uuid
from typing import TypeVar

from sqlalchemy import Select, and_, exists, false, or_, select, true
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.errors import NotFound

M = TypeVar("M")


def effective_branch_id(ctx: RequestContext) -> uuid.UUID | None:
    return ctx.active_branch_id or ctx.branch_id


def scoped(model: type[M], ctx: RequestContext) -> Select:
    query = select(model).where(model.tenant_id == ctx.require_tenant())  # type: ignore[attr-defined]
    return query.where(branch_filter(model, ctx))


def branch_filter(model: type[M], ctx: RequestContext):
    branch_column = getattr(model, "branch_id", None)
    if branch_column is None or ctx.is_system_admin or "builder" in ctx.role_keys:
        return true()
    if "tenant_admin" in ctx.role_keys:
        return branch_column == ctx.active_branch_id if ctx.active_branch_id else true()
    if ctx.role_keys.intersection({"broker", "salesperson", "accounts"}):
        if ctx.branch_id is None:
            return false()
        conditions = [branch_column == ctx.branch_id]
        if "salesperson" in ctx.role_keys and getattr(model, "__tablename__", "") == "sales_leads":
            conditions.append(model.assigned_to_id == ctx.user_id)  # type: ignore[attr-defined]
        if "salesperson" in ctx.role_keys and getattr(model, "__tablename__", "") == "deals":
            from app.modules.deals.models import DealAssignment

            conditions.append(model.id.in_(select(DealAssignment.deal_id).where(DealAssignment.user_id == ctx.user_id)))  # type: ignore[attr-defined]
        if "salesperson" in ctx.role_keys and getattr(model, "__tablename__", "") == "sales_units":
            from app.modules.branches.models import SalespersonInventoryAssignment

            assignment = SalespersonInventoryAssignment
            has_any = exists(select(assignment.id).where(
                assignment.tenant_id == ctx.require_tenant(), assignment.branch_id == ctx.branch_id,
                assignment.salesperson_user_id == ctx.user_id,
            ))
            assigned = select(assignment.unit_id).where(
                assignment.tenant_id == ctx.require_tenant(), assignment.branch_id == ctx.branch_id,
                assignment.salesperson_user_id == ctx.user_id,
            )
            conditions.append(or_(~has_any, model.id.in_(assigned)))  # type: ignore[attr-defined]
        return and_(*conditions)
    return true()


def _branch_visible(obj: object, ctx: RequestContext) -> bool:
    if not hasattr(type(obj), "branch_id") or ctx.is_system_admin or "builder" in ctx.role_keys:
        return True
    branch_id = getattr(obj, "branch_id", None)
    if "tenant_admin" in ctx.role_keys:
        return ctx.active_branch_id is None or branch_id == ctx.active_branch_id
    if ctx.role_keys.intersection({"broker", "salesperson", "accounts"}):
        return ctx.branch_id is not None and branch_id == ctx.branch_id
    return True


def get_scoped(session: Session, model: type[M], obj_id: uuid.UUID, ctx: RequestContext, *, label: str | None = None) -> M:
    obj = session.get(model, obj_id)
    if obj is None or getattr(obj, "tenant_id", None) != ctx.require_tenant() or not _branch_visible(obj, ctx):
        raise NotFound(f"{label or model.__name__} not found")
    if "salesperson" in ctx.role_keys and getattr(model, "__tablename__", "") == "sales_units":
        from app.modules.branches.models import SalespersonInventoryAssignment

        has_any = session.scalar(select(exists().where(
            SalespersonInventoryAssignment.tenant_id == ctx.require_tenant(),
            SalespersonInventoryAssignment.branch_id == ctx.branch_id,
            SalespersonInventoryAssignment.salesperson_user_id == ctx.user_id,
        )))
        assigned = session.scalar(select(exists().where(
            SalespersonInventoryAssignment.tenant_id == ctx.require_tenant(),
            SalespersonInventoryAssignment.branch_id == ctx.branch_id,
            SalespersonInventoryAssignment.salesperson_user_id == ctx.user_id,
            SalespersonInventoryAssignment.unit_id == obj_id,
        )))
        if has_any and not assigned:
            raise NotFound(f"{label or model.__name__} not found")
    return obj


def ensure_same_tenant(ctx: RequestContext, *objs: object) -> None:
    tid = ctx.require_tenant()
    for obj in objs:
        if obj is not None and getattr(obj, "tenant_id", None) != tid:
            raise NotFound("Related record not found")
