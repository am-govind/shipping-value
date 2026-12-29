import uuid
from decimal import Decimal

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import case, or_, select
from sqlalchemy.orm import selectinload

from app.core.deps import DB, requires
from app.core.errors import NotFound
from app.core.pagination import Page, PageParams, paginate
from app.core.permissions import P
from app.core.tenancy import get_scoped, scoped
from app.modules.geography.models import GeoUnit
from app.modules.properties import service
from app.modules.properties.access import get_visible_property, visible_clause
from app.modules.properties.models import Property, PropertyAssignment, PropertyOwner
from app.modules.properties.schemas import (
    AssignmentIn,
    AssignmentOut,
    MapPin,
    OwnershipSummary,
    PropertyCreate,
    PropertyDeletionApproveIn,
    PropertyDeletionCancelIn,
    PropertyDeletionRejectIn,
    PropertyDeletionRequestIn,
    PropertyOut,
    PropertyOwnerCreate,
    PropertyOwnerEnd,
    PropertyOwnerOut,
    PropertyOwnerVerify,
    PropertyUpdate,
)

router = APIRouter(prefix="/properties", tags=["properties"])


@router.get("", response_model=Page[PropertyOut])
def list_properties(
    db: DB,
    q: str | None = None,
    status: list[str] | None = Query(None),
    land_type: list[str] | None = Query(None),
    state_id: uuid.UUID | None = None,
    district_id: uuid.UUID | None = None,
    tehsil_id: uuid.UUID | None = None,
    village_id: uuid.UUID | None = None,
    title_status: str | None = None,
    road_access: str | None = None,
    owner_id: uuid.UUID | None = None,
    min_area_sqm: Decimal | None = None,
    max_area_sqm: Decimal | None = None,
    assigned_to_me: bool = False,
    deletion_status: str | None = None,
    page: PageParams = Depends(),
    ctx=requires(P.PROPERTY_READ),
):
    stmt = scoped(Property, ctx).where(visible_clause(ctx))
    if q:
        like = f"%{q}%"
        stmt = stmt.where(
            or_(
                Property.name.ilike(like),
                Property.code.ilike(like),
                Property.survey_number.ilike(like),
                Property.khasra_number.ilike(like),
                Property.khata_number.ilike(like),
                Property.address.ilike(like),
                Property.village_id.in_(select(GeoUnit.id).where(GeoUnit.name.ilike(like))),
            )
        )
    if status:
        stmt = stmt.where(Property.status.in_(status))
    if land_type:
        stmt = stmt.where(Property.land_type.in_(land_type))
    for col, val in (
        (Property.state_id, state_id), (Property.district_id, district_id),
        (Property.tehsil_id, tehsil_id), (Property.village_id, village_id),
        (Property.title_status, title_status), (Property.road_access, road_access),
    ):
        if val is not None:
            stmt = stmt.where(col == val)
    if owner_id:
        stmt = stmt.where(
            Property.id.in_(select(PropertyOwner.property_id).where(PropertyOwner.owner_id == owner_id, PropertyOwner.is_current.is_(True)))
        )
    if min_area_sqm is not None:
        stmt = stmt.where(Property.area_sqm_derived >= min_area_sqm)
    if max_area_sqm is not None:
        stmt = stmt.where(Property.area_sqm_derived <= max_area_sqm)
    if assigned_to_me:
        stmt = stmt.where(Property.id.in_(select(PropertyAssignment.property_id).where(PropertyAssignment.user_id == ctx.user_id)))
    if deletion_status:
        if deletion_status == "pending":
            stmt = stmt.where(Property.deletion_status.in_(["pending_broker", "pending_admin"]))
        else:
            stmt = stmt.where(Property.deletion_status == deletion_status)
    items, total = paginate(
        db,
        stmt.order_by(case((Property.deletion_status.in_(["pending_broker", "pending_admin"]), 0), else_=1), Property.updated_at.desc()),
        page,
    )
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset}


@router.post("", response_model=PropertyOut, status_code=201)
def create_property(body: PropertyCreate, db: DB, ctx=requires(P.PROPERTY_WRITE)):
    return service.create_property(db, ctx, body)


@router.get("/map-pins", response_model=list[MapPin])
def map_pins(
    db: DB,
    min_lat: Decimal | None = None,
    min_lng: Decimal | None = None,
    max_lat: Decimal | None = None,
    max_lng: Decimal | None = None,
    status: list[str] | None = Query(None),
    ctx=requires(P.PROPERTY_READ),
):
    return service.map_pins(db, ctx, min_lat=min_lat, min_lng=min_lng, max_lat=max_lat, max_lng=max_lng, status=status)


@router.get("/{property_id}", response_model=PropertyOut)
def get_property(property_id: uuid.UUID, db: DB, ctx=requires(P.PROPERTY_READ)):
    return get_visible_property(db, property_id, ctx)


@router.patch("/{property_id}", response_model=PropertyOut)
def update_property(property_id: uuid.UUID, body: PropertyUpdate, db: DB, ctx=requires(P.PROPERTY_WRITE)):
    return service.update_property(db, ctx, get_visible_property(db, property_id, ctx), body)


@router.get("/{property_id}/owners", response_model=list[PropertyOwnerOut])
def list_property_owners(property_id: uuid.UUID, db: DB, include_history: bool = False, ctx=requires(P.PROPERTY_READ)):
    prop = get_visible_property(db, property_id, ctx)
    stmt = (
        select(PropertyOwner)
        .where(PropertyOwner.property_id == prop.id)
        .options(selectinload(PropertyOwner.owner))
        .order_by(PropertyOwner.created_at)
    )
    if not include_history:
        stmt = stmt.where(PropertyOwner.is_current.is_(True))
    return list(db.scalars(stmt))


@router.get("/{property_id}/ownership-summary", response_model=OwnershipSummary)
def get_ownership_summary(property_id: uuid.UUID, db: DB, ctx=requires(P.PROPERTY_READ)):
    return service.ownership_summary(db, get_visible_property(db, property_id, ctx))


@router.post("/{property_id}/owners", response_model=PropertyOwnerOut, status_code=201)
def add_property_owner(property_id: uuid.UUID, body: PropertyOwnerCreate, db: DB, ctx=requires(P.PROPERTY_WRITE)):
    return service.add_owner(db, ctx, get_visible_property(db, property_id, ctx), body)


def _get_po(db, prop: Property, po_id: uuid.UUID) -> PropertyOwner:
    po = db.get(PropertyOwner, po_id)
    if po is None or po.property_id != prop.id:
        raise NotFound("Ownership record not found")
    return po


@router.post("/{property_id}/owners/{po_id}/end", response_model=PropertyOwnerOut)
def end_property_owner(property_id: uuid.UUID, po_id: uuid.UUID, body: PropertyOwnerEnd, db: DB, ctx=requires(P.PROPERTY_WRITE)):
    prop = get_visible_property(db, property_id, ctx)
    return service.end_ownership(db, ctx, prop, _get_po(db, prop, po_id), reason=body.reason, valid_to=body.valid_to)


@router.post("/{property_id}/owners/{po_id}/verification", response_model=PropertyOwnerOut)
def verify_property_owner(
    property_id: uuid.UUID, po_id: uuid.UUID, body: PropertyOwnerVerify, db: DB, ctx=requires(P.OWNER_VERIFY)
):
    prop = get_visible_property(db, property_id, ctx)
    return service.verify_ownership(db, ctx, prop, _get_po(db, prop, po_id), body)


@router.get("/{property_id}/assignments", response_model=list[AssignmentOut])
def list_assignments(property_id: uuid.UUID, db: DB, ctx=requires(P.PROPERTY_READ)):
    return get_visible_property(db, property_id, ctx).assignments


@router.post("/{property_id}/assignments", response_model=AssignmentOut, status_code=201)
def add_assignment(property_id: uuid.UUID, body: AssignmentIn, db: DB, ctx=requires(P.PROPERTY_ASSIGN)):
    return service.add_assignment(db, ctx, get_scoped(db, Property, property_id, ctx), body)


@router.delete("/{property_id}/assignments/{user_id}", status_code=204)
def remove_assignment(property_id: uuid.UUID, user_id: uuid.UUID, db: DB, ctx=requires(P.PROPERTY_ASSIGN)):
    service.remove_assignment(db, ctx, get_scoped(db, Property, property_id, ctx), user_id)


@router.post("/{property_id}/request-deletion", response_model=PropertyOut)
def request_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionRequestIn,
    db: DB,
    ctx=requires(P.PROPERTY_DELETE_REQUEST),
):
    return service.request_deletion(db, ctx, get_visible_property(db, property_id, ctx), body.reason)


@router.post("/{property_id}/escalate-deletion", response_model=PropertyOut)
def escalate_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionApproveIn,
    db: DB,
    ctx=requires(P.PROPERTY_DELETE_REVIEW),
):
    return service.escalate_deletion(db, ctx, get_visible_property(db, property_id, ctx), body)


@router.post("/{property_id}/cancel-deletion", response_model=PropertyOut)
def cancel_property_deletion(
    property_id: uuid.UUID,
    db: DB,
    body: PropertyDeletionCancelIn | None = Body(default=None),
    ctx=requires(P.PROPERTY_DELETE_REQUEST),
):
    return service.cancel_deletion(db, ctx, get_visible_property(db, property_id, ctx), body.reason if body else None)


@router.post("/{property_id}/approve-deletion", response_model=PropertyOut)
def approve_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionApproveIn,
    db: DB,
    ctx=requires(P.PROPERTY_DELETE_APPROVE),
):
    return service.approve_deletion(db, ctx, get_visible_property(db, property_id, ctx), body)


@router.post("/{property_id}/reject-deletion", response_model=PropertyOut)
def reject_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionRejectIn,
    db: DB,
    ctx=requires(P.PROPERTY_READ),
):
    return service.reject_deletion(db, ctx, get_visible_property(db, property_id, ctx), body)
