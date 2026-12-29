"""Service-layer tenant and visibility enforcement.

All tenant-owned reads must go through these helpers. Domain modules register
resource-specific visibility predicates via ``register_visibility_policy`` so
``core`` stays decoupled from domain models.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, TypeVar

from sqlalchemy import ColumnElement, Select, and_, false, select, true
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.errors import NotFound

M = TypeVar("M")

ListPredicate = Callable[[type[Any], RequestContext], ColumnElement[bool]]
ItemPredicate = Callable[[Session, Any, RequestContext], bool]


@dataclass(frozen=True)
class VisibilityPolicy:
    list_predicate: ListPredicate | None = None
    item_predicate: ItemPredicate | None = None


_VISIBILITY_POLICIES: dict[str, VisibilityPolicy] = {}
_REQUIRED_POLICY_TABLES = frozenset({"deals", "sales_units", "sales_leads"})


def _policy_for(tablename: str) -> VisibilityPolicy | None:
    policy = _VISIBILITY_POLICIES.get(tablename)
    if policy is None and tablename in _REQUIRED_POLICY_TABLES:
        raise RuntimeError(f"Visibility policy for {tablename!r} is not registered; import app.models")
    return policy


def register_visibility_policy(
    tablename: str,
    *,
    list_predicate: ListPredicate | None = None,
    item_predicate: ItemPredicate | None = None,
) -> None:
    """Register domain-specific row visibility predicates for a table."""
    _VISIBILITY_POLICIES[tablename] = VisibilityPolicy(
        list_predicate=list_predicate,
        item_predicate=item_predicate,
    )


def is_salesperson_scoped(ctx: RequestContext) -> bool:
    return "salesperson" in ctx.role_keys and not ctx.is_system_admin and "builder" not in ctx.role_keys


def effective_branch_id(ctx: RequestContext) -> uuid.UUID | None:
    return ctx.active_branch_id or ctx.branch_id


def scoped(model: type[M], ctx: RequestContext) -> Select:
    query = select(model).where(model.tenant_id == ctx.require_tenant())  # type: ignore[attr-defined]
    return query.where(branch_filter(model, ctx))


def branch_filter(model: type[M], ctx: RequestContext) -> ColumnElement[bool]:
    branch_column = getattr(model, "branch_id", None)
    tablename = getattr(model, "__tablename__", "")
    conditions: list[ColumnElement[bool]] = []

    if branch_column is not None and not (ctx.is_system_admin or "builder" in ctx.role_keys):
        if "tenant_admin" in ctx.role_keys:
            if ctx.active_branch_id:
                conditions.append(branch_column == ctx.active_branch_id)
        elif ctx.role_keys.intersection({"broker", "salesperson", "accounts"}):
            if ctx.branch_id is None:
                return false()
            conditions.append(branch_column == ctx.branch_id)

    policy = _policy_for(tablename)
    if policy and policy.list_predicate is not None:
        conditions.append(policy.list_predicate(model, ctx))

    return and_(*conditions) if conditions else true()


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
    tablename = getattr(model, "__tablename__", "")
    policy = _policy_for(tablename)
    if policy and policy.item_predicate is not None and not policy.item_predicate(session, obj, ctx):
        raise NotFound(f"{label or model.__name__} not found")
    return obj


def ensure_same_tenant(ctx: RequestContext, *objs: object) -> None:
    tid = ctx.require_tenant()
    for obj in objs:
        if obj is not None and getattr(obj, "tenant_id", None) != tid:
            raise NotFound("Related record not found")
