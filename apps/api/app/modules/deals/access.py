"""Deal-level assignment rules layered on top of tenant RBAC."""

import uuid

from sqlalchemy import ColumnElement, and_, false, or_, select, true
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.permissions import P
from app.core.tenancy import get_scoped, register_visibility_policy
from app.modules.deals.models import Deal, DealAssignment
from app.modules.properties.models import PropertyAssignment


def visible_clause(ctx: RequestContext) -> ColumnElement[bool]:
    """Return a SQLAlchemy WHERE clause that restricts Deal rows to those the caller may see.

    Hierarchy:
    - system_admin / builder / DEAL_READ_ALL  -> all deals in tenant
    - broker / accounts                       -> branch-scoped all deals
    - salesperson                             -> branch-scoped, own or assigned deals only
    - other roles                             -> own or assignment-based deals (legacy)
    """
    if ctx.has(P.DEAL_READ_ALL):
        return true()

    # Salesperson: branch-locked + only their own / explicitly assigned deals
    if "salesperson" in ctx.role_keys:
        if ctx.branch_id is None:
            return false()
        own_or_assigned = or_(
            Deal.created_by_id == ctx.user_id,
            Deal.next_action_assignee_id == ctx.user_id,
            Deal.id.in_(select(DealAssignment.deal_id).where(DealAssignment.user_id == ctx.user_id)),
        )
        return and_(Deal.branch_id == ctx.branch_id, own_or_assigned)

    # Broker / accounts: branch-locked, full visibility within branch
    if ctx.role_keys.intersection({"broker", "accounts"}):
        if ctx.branch_id is None:
            return false()
        return Deal.branch_id == ctx.branch_id

    # Other roles (acquisition, legal_reviewer, etc.) without DEAL_READ_ALL
    return or_(
        Deal.created_by_id == ctx.user_id,
        Deal.next_action_assignee_id == ctx.user_id,
        Deal.id.in_(select(DealAssignment.deal_id).where(DealAssignment.user_id == ctx.user_id)),
        Deal.property_id.in_(select(PropertyAssignment.property_id).where(PropertyAssignment.user_id == ctx.user_id)),
    )


def _deals_list_predicate(_model: type, ctx: RequestContext) -> ColumnElement[bool]:
    return visible_clause(ctx)


def _deals_item_predicate(session: Session, obj: object, ctx: RequestContext) -> bool:
    if ctx.has(P.DEAL_READ_ALL):
        return True
    return session.scalar(select(Deal.id).where(Deal.id == getattr(obj, "id"), visible_clause(ctx))) is not None


register_visibility_policy(
    "deals",
    list_predicate=_deals_list_predicate,
    item_predicate=_deals_item_predicate,
)


def get_visible_deal(session: Session, deal_id: uuid.UUID, ctx: RequestContext) -> Deal:
    return get_scoped(session, Deal, deal_id, ctx, label="Deal")
