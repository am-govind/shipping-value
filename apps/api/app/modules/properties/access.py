"""Property-level assignment rules layered on top of tenant RBAC."""

import uuid

from sqlalchemy import ColumnElement, and_, or_, select, true
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.errors import NotFound
from app.core.permissions import P
from app.core.tenancy import get_scoped
from app.modules.properties.models import Property, PropertyAssignment


def visible_clause(ctx: RequestContext) -> ColumnElement[bool]:
    """Return a clause restricting Property rows to those the caller may see.

    - PROPERTY_READ_ALL / builder → all tenant properties
    - broker / accounts           → properties in their branch only
    - salesperson                 → properties they own/created or whose deals they're on, branch-scoped
    - other roles                 → own or assignment-based
    """
    if ctx.has(P.PROPERTY_READ_ALL):
        return Property.deleted_at.is_(None)

    # Salesperson: branch-scoped, only properties linked to their deals
    if "salesperson" in ctx.role_keys:
        if ctx.branch_id is None:
            from sqlalchemy import false
            return false()
        from app.modules.deals.models import Deal, DealAssignment
        return and_(
            Property.deleted_at.is_(None),
            Property.branch_id == ctx.branch_id,
            or_(
                Property.created_by_id == ctx.user_id,
                Property.id.in_(select(PropertyAssignment.property_id).where(PropertyAssignment.user_id == ctx.user_id)),
                Property.id.in_(
                    select(Deal.property_id)
                    .join(DealAssignment, DealAssignment.deal_id == Deal.id)
                    .where(DealAssignment.user_id == ctx.user_id)
                ),
            ),
        )

    # Broker / accounts: all properties in their branch
    if ctx.role_keys.intersection({"broker", "accounts"}):
        if ctx.branch_id is None:
            from sqlalchemy import false
            return false()
        return and_(Property.deleted_at.is_(None), Property.branch_id == ctx.branch_id)

    # Other roles without PROPERTY_READ_ALL
    from app.modules.deals.models import Deal, DealAssignment
    return and_(
        Property.deleted_at.is_(None),
        or_(
            Property.created_by_id == ctx.user_id,
            Property.id.in_(select(PropertyAssignment.property_id).where(PropertyAssignment.user_id == ctx.user_id)),
            Property.id.in_(
                select(Deal.property_id)
                .join(DealAssignment, DealAssignment.deal_id == Deal.id)
                .where(DealAssignment.user_id == ctx.user_id)
            ),
        ),
    )


def get_visible_property(session: Session, property_id: uuid.UUID, ctx: RequestContext) -> Property:
    prop = get_scoped(session, Property, property_id, ctx, label="Property")
    if prop.deleted_at is not None:
        raise NotFound("Property not found")
    if ctx.has(P.PROPERTY_READ_ALL):
        return prop
    visible = session.scalar(select(Property.id).where(Property.id == prop.id, visible_clause(ctx)))
    if visible is None:
        raise NotFound("Property not found")
    return prop
