import uuid
from decimal import Decimal

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import case, or_, select
from sqlalchemy.orm import selectinload

from app.core.db import utcnow
from app.core.deps import DB, requires
from app.core.errors import Conflict, Forbidden, NotFound, ValidationFailed
from app.core.pagination import Page, PageParams, paginate
from app.core.permissions import P
from app.core.sequences import take
from app.core.tenancy import effective_branch_id, get_scoped, scoped
from app.modules.audit import service as audit
from app.modules.geography.models import GeoUnit
from app.modules.identity.models import MembershipRole, Role, TenantMembership, User
from app.modules.notifications.service import notify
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

STATUS_COLORS = {
    "prospect": "#6b7280",
    "in_pipeline": "#2563eb",
    "acquired": "#16a34a",
    "dropped": "#dc2626",
    "on_hold": "#d97706",
}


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
    prop = Property(tenant_id=ctx.tenant_id, branch_id=effective_branch_id(ctx), code=take(db, ctx.tenant_id, "property"), created_by_id=ctx.user_id, **body.model_dump())
    service.validate_geography(db, ctx, prop)
    service.refresh_derived(prop)
    db.add(prop)
    db.flush()
    db.add(PropertyAssignment(property_id=prop.id, user_id=ctx.user_id, role="creator"))
    audit.record(db, ctx, "property.created", "property", prop.id, changes=audit.snapshot(prop))
    return prop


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
    from app.modules.deals.models import Deal
    from app.modules.workflows.models import StageDefinition

    stmt = scoped(Property, ctx).where(
        visible_clause(ctx), Property.latitude.is_not(None), Property.longitude.is_not(None)
    )
    if None not in (min_lat, min_lng, max_lat, max_lng):
        stmt = stmt.where(
            Property.latitude.between(min_lat, max_lat), Property.longitude.between(min_lng, max_lng)
        )
    if status:
        stmt = stmt.where(Property.status.in_(status))
    props = list(db.scalars(stmt.limit(5000)))
    deals = {
        d.property_id: (d, s)
        for d, s in db.execute(
            select(Deal, StageDefinition)
            .join(StageDefinition, StageDefinition.id == Deal.current_stage_id, isouter=True)
            .where(Deal.tenant_id == ctx.tenant_id, Deal.is_active.is_(True), Deal.property_id.in_([p.id for p in props]))
        ).all()
    }
    pins = []
    for p in props:
        deal, stage = deals.get(p.id, (None, None))
        color = (stage.color if stage and stage.color else None) or STATUS_COLORS.get(p.status, "#6b7280")
        pins.append(
            MapPin(
                property_id=p.id, code=p.code, name=p.name, latitude=p.latitude, longitude=p.longitude, status=p.status,
                deal_id=deal.id if deal else None, deal_stage_key=stage.key if stage else None,
                deal_stage_name=stage.name if stage else None,
                asking_price=deal.asking_price if deal else None,
                expected_price=deal.expected_price if deal else None,
                negotiated_price=deal.negotiated_price if deal else None,
                color=color, has_geometry=p.active_geometry_id is not None,
            )
        )
    return pins


@router.get("/{property_id}", response_model=PropertyOut)
def get_property(property_id: uuid.UUID, db: DB, ctx=requires(P.PROPERTY_READ)):
    return get_visible_property(db, property_id, ctx)


@router.patch("/{property_id}", response_model=PropertyOut)
def update_property(property_id: uuid.UUID, body: PropertyUpdate, db: DB, ctx=requires(P.PROPERTY_WRITE)):
    prop = get_visible_property(db, property_id, ctx)
    before = audit.snapshot(prop)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(prop, k, v)
    service.validate_geography(db, ctx, prop)
    service.refresh_derived(prop)
    db.flush()
    audit.record_update(db, ctx, "property", prop, before)
    return prop


# ---- Ownership ----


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
    prop = get_visible_property(db, property_id, ctx)
    return service.add_owner(db, ctx, prop, body)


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
    po = _get_po(db, prop, po_id)
    before = po.verification_status
    po.verification_status = body.status
    po.verified_by_id = ctx.user_id if body.status != "pending" else None
    po.verified_at = utcnow() if body.status != "pending" else None
    audit.record(
        db, ctx, "property.ownership_verification_changed", "property", prop.id,
        changes={"verification_status": {"from": before, "to": body.status}},
        metadata={"property_owner_id": str(po.id), "note": body.note},
    )
    return po


# ---- Assignments ----


@router.get("/{property_id}/assignments", response_model=list[AssignmentOut])
def list_assignments(property_id: uuid.UUID, db: DB, ctx=requires(P.PROPERTY_READ)):
    return get_visible_property(db, property_id, ctx).assignments


@router.post("/{property_id}/assignments", response_model=AssignmentOut, status_code=201)
def add_assignment(property_id: uuid.UUID, body: AssignmentIn, db: DB, ctx=requires(P.PROPERTY_ASSIGN)):
    ctx.forbid_system_admin("assign property team members")
    prop = get_scoped(db, Property, property_id, ctx)
    member = db.scalar(
        select(TenantMembership).where(TenantMembership.tenant_id == ctx.tenant_id, TenantMembership.user_id == body.user_id)
    )
    if member is None:
        raise NotFound("User is not a member of this tenant")
    existing = next((a for a in prop.assignments if a.user_id == body.user_id), None)
    if existing:
        existing.role = body.role
        return existing
    a = PropertyAssignment(property_id=prop.id, user_id=body.user_id, role=body.role)
    db.add(a)
    db.flush()
    audit.record(db, ctx, "property.assigned", "property", prop.id, metadata=body.model_dump(mode="json"))
    return a


@router.delete("/{property_id}/assignments/{user_id}", status_code=204)
def remove_assignment(property_id: uuid.UUID, user_id: uuid.UUID, db: DB, ctx=requires(P.PROPERTY_ASSIGN)):
    ctx.forbid_system_admin("remove property team assignments")
    prop = get_scoped(db, Property, property_id, ctx)
    a = next((a for a in prop.assignments if a.user_id == user_id), None)
    if a is None:
        raise NotFound("Assignment not found")
    db.delete(a)
    audit.record(db, ctx, "property.unassigned", "property", prop.id, metadata={"user_id": str(user_id)})


def _ensure_no_active_deals(db: DB, ctx, property_id: uuid.UUID) -> None:
    from app.modules.deals.models import Deal

    active_deal = db.scalar(
        select(Deal.id).where(Deal.tenant_id == ctx.tenant_id, Deal.property_id == property_id, Deal.is_active.is_(True))
    )
    if active_deal is not None:
        raise ValidationFailed("Close or drop active deals on this property before removing it")


@router.post("/{property_id}/request-deletion", response_model=PropertyOut)
def request_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionRequestIn,
    db: DB,
    ctx=requires(P.PROPERTY_DELETE_REQUEST),
):
    prop = get_visible_property(db, property_id, ctx)
    if prop.deletion_status in ("pending_broker", "pending_admin"):
        raise Conflict("A removal request is already pending approval")
    _ensure_no_active_deals(db, ctx, prop.id)

    now = utcnow()
    reason = body.reason.strip()
    # If a Broker / Branch Manager initiates the request, it escalates straight to
    # the Tenant Admin for the final call. Salespeople and other roles go to the
    # Broker / Branch Manager first.
    goes_to_admin = ctx.has(P.PROPERTY_DELETE_REVIEW)
    prop.deletion_status = "pending_admin" if goes_to_admin else "pending_broker"
    prop.deletion_reason = reason
    prop.deletion_requested_by_id = ctx.user_id
    prop.deletion_requested_at = now
    prop.deletion_broker_reviewed_by_id = ctx.user_id if goes_to_admin else None
    prop.deletion_broker_reviewed_at = now if goes_to_admin else None
    prop.deletion_broker_notes = "Requested directly by Broker / Branch Manager" if goes_to_admin else None
    prop.deletion_reviewed_by_id = None
    prop.deletion_reviewed_at = None
    prop.deletion_review_notes = None
    db.flush()
    audit.record(
        db,
        ctx,
        "property.deletion_requested",
        "property",
        prop.id,
        metadata={"reason": reason, "stage": prop.deletion_status},
    )
    return prop


@router.post("/{property_id}/escalate-deletion", response_model=PropertyOut)
def escalate_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionApproveIn,
    db: DB,
    ctx=requires(P.PROPERTY_DELETE_REVIEW),
):
    """Broker / Branch Manager approves a removal request and forwards it to the Tenant Admin."""
    prop = get_visible_property(db, property_id, ctx)
    if prop.deletion_status != "pending_broker":
        raise ValidationFailed("Property is not awaiting Broker / Branch Manager review")
    _ensure_no_active_deals(db, ctx, prop.id)

    now = utcnow()
    prop.deletion_status = "pending_admin"
    prop.deletion_broker_reviewed_by_id = ctx.user_id
    prop.deletion_broker_reviewed_at = now
    prop.deletion_broker_notes = (body.notes or "").strip() or None
    db.flush()
    audit.record(
        db,
        ctx,
        "property.deletion_escalated",
        "property",
        prop.id,
        metadata={"notes": prop.deletion_broker_notes},
    )
    return prop


def _deletion_cancel_recipients(
    db: DB,
    ctx,
    prop: Property,
    requester_id: uuid.UUID | None,
    broker_reviewer_id: uuid.UUID | None,
) -> set[uuid.UUID]:
    """Return branch Broker/Branch Managers and the original requester (e.g. salesperson), excluding the actor."""
    broker_stmt = (
        select(TenantMembership.user_id)
        .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
        .join(Role, Role.id == MembershipRole.role_id)
        .where(
            TenantMembership.tenant_id == ctx.tenant_id,
            TenantMembership.is_active.is_(True),
            Role.key == "broker",
        )
    )
    if prop.branch_id is not None:
        broker_stmt = broker_stmt.where(
            or_(TenantMembership.branch_id == prop.branch_id, TenantMembership.branch_id.is_(None))
        )
    recipients: set[uuid.UUID] = set(db.scalars(broker_stmt).all())
    if requester_id is not None:
        recipients.add(requester_id)
    if broker_reviewer_id is not None:
        recipients.add(broker_reviewer_id)
    recipients.discard(ctx.user_id)
    return recipients


@router.post("/{property_id}/cancel-deletion", response_model=PropertyOut)
def cancel_property_deletion(
    property_id: uuid.UUID,
    db: DB,
    body: PropertyDeletionCancelIn | None = Body(default=None),
    ctx=requires(P.PROPERTY_DELETE_REQUEST),
):
    prop = get_visible_property(db, property_id, ctx)
    if prop.deletion_status not in ("pending_broker", "pending_admin"):
        raise ValidationFailed("No pending removal request to cancel")
    if prop.deletion_requested_by_id != ctx.user_id and not (ctx.has(P.PROPERTY_DELETE_REVIEW) or ctx.has(P.PROPERTY_DELETE_APPROVE)):
        raise Forbidden("Only the requester or an approver can cancel this removal request")
    cancel_reason = (body.reason or "").strip() or None if body else None
    if ctx.has(P.PROPERTY_DELETE_APPROVE) and (not cancel_reason or len(cancel_reason) < 3):
        raise ValidationFailed("Please provide a cancellation reason (at least 3 characters)")

    requester_id = prop.deletion_requested_by_id
    broker_reviewer_id = prop.deletion_broker_reviewed_by_id
    previous_stage = prop.deletion_status
    previous_reason = prop.deletion_reason

    prop.deletion_status = "none"
    prop.deletion_reason = None
    prop.deletion_requested_by_id = None
    prop.deletion_requested_at = None
    prop.deletion_broker_reviewed_by_id = None
    prop.deletion_broker_reviewed_at = None
    prop.deletion_broker_notes = None
    db.flush()
    audit.record(
        db,
        ctx,
        "property.deletion_cancelled",
        "property",
        prop.id,
        metadata={
            "previous_stage": previous_stage,
            "requester_id": str(requester_id) if requester_id else None,
            "reason": cancel_reason,
        },
    )
    if ctx.has(P.PROPERTY_DELETE_APPROVE):
        recipients = _deletion_cancel_recipients(db, ctx, prop, requester_id, broker_reviewer_id)
        if recipients:
            actor = db.get(User, ctx.user_id)
            actor_label = (actor.display_name or actor.email) if actor else "Tenant Administrator"
            reason_display = cancel_reason or previous_reason or "No reason provided"
            notify(
                db,
                tenant_id=ctx.require_tenant(),
                user_ids=recipients,
                kind="property.deletion_cancelled",
                title=f"Removal request cancelled: {prop.code} · {prop.name}",
                body=f"Cancelled by {actor_label} (Admin) — Reason: {reason_display}",
                link=f"/properties/{prop.id}",
                entity_type="property",
                entity_id=str(prop.id),
            )
    return prop


@router.post("/{property_id}/approve-deletion", response_model=PropertyOut)
def approve_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionApproveIn,
    db: DB,
    ctx=requires(P.PROPERTY_DELETE_APPROVE),
):
    """Tenant Admin makes the final call to remove the property."""
    prop = get_visible_property(db, property_id, ctx)
    if prop.deletion_status != "pending_admin":
        raise ValidationFailed("Property must be escalated by a Broker / Branch Manager before final Tenant Admin approval")
    _ensure_no_active_deals(db, ctx, prop.id)

    now = utcnow()
    prop.deletion_status = "approved"
    prop.deleted_at = now
    prop.deletion_reviewed_by_id = ctx.user_id
    prop.deletion_reviewed_at = now
    prop.deletion_review_notes = (body.notes or "").strip() or None
    db.flush()
    audit.record(
        db,
        ctx,
        "property.deletion_approved",
        "property",
        prop.id,
        metadata={"reason": prop.deletion_reason, "broker_notes": prop.deletion_broker_notes, "notes": prop.deletion_review_notes},
    )
    return prop


@router.post("/{property_id}/reject-deletion", response_model=PropertyOut)
def reject_property_deletion(
    property_id: uuid.UUID,
    body: PropertyDeletionRejectIn,
    db: DB,
    ctx=requires(P.PROPERTY_READ),
):
    prop = get_visible_property(db, property_id, ctx)
    if prop.deletion_status == "pending_broker":
        if not ctx.has(P.PROPERTY_DELETE_REVIEW):
            raise Forbidden("Broker / Branch Manager review permission required")
        prop.deletion_broker_reviewed_by_id = ctx.user_id
        prop.deletion_broker_reviewed_at = utcnow()
        prop.deletion_broker_notes = body.reason.strip()
    elif prop.deletion_status == "pending_admin":
        if not ctx.has(P.PROPERTY_DELETE_APPROVE):
            raise Forbidden("Tenant Administrator approval permission required")
    else:
        raise ValidationFailed("Property does not have a pending removal request")

    prop.deletion_status = "rejected"
    prop.deletion_reviewed_by_id = ctx.user_id
    prop.deletion_reviewed_at = utcnow()
    prop.deletion_review_notes = body.reason.strip()
    db.flush()
    audit.record(
        db,
        ctx,
        "property.deletion_rejected",
        "property",
        prop.id,
        metadata={"reason": prop.deletion_review_notes},
    )
    return prop
