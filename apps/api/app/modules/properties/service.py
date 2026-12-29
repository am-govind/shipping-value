from datetime import date
from decimal import Decimal

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import Conflict, Forbidden, NotFound, ValidationFailed
from app.core.measure import derive_area_sqm, derived_decimal
from app.core.permissions import P
from app.core.sequences import take
from app.core.tenancy import effective_branch_id, get_scoped, scoped
from app.modules.audit import service as audit
from app.modules.geography.models import GEO_LEVELS, GeoUnit
from app.modules.identity.models import MembershipRole, Role, TenantMembership, User
from app.modules.notifications.service import notify
from app.modules.owners.models import Owner
from app.modules.properties.access import get_visible_property, visible_clause
from app.modules.properties.models import Property, PropertyAssignment, PropertyOwner
from app.modules.properties.schemas import (
    AssignmentIn,
    MapPin,
    OwnershipSummary,
    PropertyCreate,
    PropertyDeletionApproveIn,
    PropertyDeletionRejectIn,
    PropertyOwnerCreate,
    PropertyOwnerVerify,
    PropertyUpdate,
)

STATUS_COLORS = {
    "prospect": "#6b7280",
    "in_pipeline": "#2563eb",
    "acquired": "#16a34a",
    "dropped": "#dc2626",
    "on_hold": "#d97706",
}

HUNDRED = Decimal("100")


def refresh_derived(prop: Property) -> None:
    prop.area_sqm_derived = derived_decimal(derive_area_sqm(prop.area_value, prop.area_unit))


def validate_geography(session: Session, ctx: RequestContext, prop: Property) -> None:
    chain = [prop.state_id, prop.district_id, prop.tehsil_id, prop.village_id]
    previous = None
    for level, unit_id in zip(GEO_LEVELS, chain, strict=True):
        if unit_id is None:
            previous = None
            continue
        unit = session.get(GeoUnit, unit_id)
        if unit is None or unit.tenant_id not in (None, ctx.tenant_id):
            raise NotFound(f"Unknown {level}")
        if unit.level != level:
            raise ValidationFailed(f"{level}_id must reference a {level}")
        if previous is not None and unit.parent_id != previous:
            raise ValidationFailed(f"{level} does not belong to the selected parent")
        previous = unit.id


def current_owners(session: Session, prop: Property) -> list[PropertyOwner]:
    return list(
        session.scalars(select(PropertyOwner).where(PropertyOwner.property_id == prop.id, PropertyOwner.is_current.is_(True)))
    )


def ownership_summary(session: Session, prop: Property) -> OwnershipSummary:
    rows = current_owners(session, prop)
    total = sum((r.share_percent or Decimal("0") for r in rows), Decimal("0"))
    warnings: list[str] = []
    if not rows:
        warnings.append("No current owners recorded")
    sole_without_share = len(rows) == 1 and rows[0].share_percent is None and rows[0].ownership_type == "sole"
    missing_shares = [r for r in rows if r.share_percent is None]
    if missing_shares and not sole_without_share:
        warnings.append(f"{len(missing_shares)} owner(s) have no share recorded")
    if total > HUNDRED:
        warnings.append(f"Shares total {total}% which exceeds 100%")
    elif rows and not sole_without_share and total < HUNDRED:
        warnings.append(f"Shares total {total}%; {HUNDRED - total}% unaccounted for")
    verified = sum(1 for r in rows if r.verification_status == "verified")
    if rows and verified < len(rows):
        warnings.append(f"{len(rows) - verified} ownership record(s) not verified")
    complete = bool(rows) and (sole_without_share or (total == HUNDRED and not missing_shares))
    return OwnershipSummary(
        total_share_percent=total if not sole_without_share else HUNDRED,
        current_owner_count=len(rows),
        verified_owner_count=verified,
        is_complete=complete,
        warnings=warnings,
    )


def add_owner(session: Session, ctx: RequestContext, prop: Property, body: PropertyOwnerCreate) -> PropertyOwner:
    owner = get_scoped(session, Owner, body.owner_id, ctx, label="Owner")
    current = current_owners(session, prop)

    superseded: PropertyOwner | None = None
    if body.supersedes_id:
        superseded = next((r for r in current if r.id == body.supersedes_id), None)
        if superseded is None:
            raise NotFound("Superseded ownership record not found or not current")

    if any(r.owner_id == owner.id and r is not superseded for r in current):
        raise Conflict("Owner already holds a current ownership record on this property")

    remaining = [r for r in current if r is not superseded]
    total = sum((r.share_percent or Decimal("0") for r in remaining), Decimal("0")) + (body.share_percent or Decimal("0"))
    if total > HUNDRED:
        raise ValidationFailed("Total ownership would exceed 100%", details={"total": str(total)})

    if superseded is not None:
        superseded.is_current = False
        superseded.valid_to = body.valid_from or date.today()
        superseded.ended_reason = "Superseded by new ownership record"

    po = PropertyOwner(
        tenant_id=ctx.tenant_id,
        property_id=prop.id,
        created_by_id=ctx.user_id,
        **body.model_dump(),
    )
    session.add(po)
    session.flush()
    audit.record(
        session, ctx, "property.owner_added", "property", prop.id,
        changes={"ownership": audit.snapshot(po)},
        metadata={"supersedes": str(superseded.id) if superseded else None},
    )
    return po


def update_property(session: Session, ctx: RequestContext, prop: Property, body: PropertyUpdate) -> Property:
    before = audit.snapshot(prop)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(prop, k, v)
    validate_geography(session, ctx, prop)
    refresh_derived(prop)
    session.flush()
    audit.record_update(session, ctx, "property", prop, before)
    return prop


def verify_ownership(
    session: Session, ctx: RequestContext, prop: Property, po: PropertyOwner, body: PropertyOwnerVerify
) -> PropertyOwner:
    before = po.verification_status
    po.verification_status = body.status
    po.verified_by_id = ctx.user_id if body.status != "pending" else None
    po.verified_at = utcnow() if body.status != "pending" else None
    audit.record(
        session,
        ctx,
        "property.ownership_verification_changed",
        "property",
        prop.id,
        changes={"verification_status": {"from": before, "to": body.status}},
        metadata={"property_owner_id": str(po.id), "note": body.note},
    )
    return po


def end_ownership(
    session: Session, ctx: RequestContext, prop: Property, po: PropertyOwner, *, reason: str, valid_to: date | None
) -> PropertyOwner:
    if not po.is_current:
        raise Conflict("Ownership record is already ended")
    po.is_current = False
    po.valid_to = valid_to or date.today()
    po.ended_reason = reason
    audit.record(
        session, ctx, "property.owner_ended", "property", prop.id,
        metadata={"property_owner_id": str(po.id), "reason": reason, "valid_to": po.valid_to},
    )
    return po


def create_property(session: Session, ctx: RequestContext, body: PropertyCreate) -> Property:
    tenant_id = ctx.require_tenant()
    prop = Property(
        tenant_id=tenant_id,
        branch_id=effective_branch_id(ctx),
        code=take(session, tenant_id, "property"),
        created_by_id=ctx.user_id,
        **body.model_dump(),
    )
    validate_geography(session, ctx, prop)
    refresh_derived(prop)
    session.add(prop)
    session.flush()
    session.add(PropertyAssignment(property_id=prop.id, user_id=ctx.user_id, role="creator"))
    audit.record(session, ctx, "property.created", "property", prop.id, changes=audit.snapshot(prop))
    return prop


def map_pins(
    session: Session,
    ctx: RequestContext,
    *,
    min_lat: Decimal | None = None,
    min_lng: Decimal | None = None,
    max_lat: Decimal | None = None,
    max_lng: Decimal | None = None,
    status: list[str] | None = None,
) -> list[MapPin]:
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
    props = list(session.scalars(stmt.limit(5000)))
    deals = {
        d.property_id: (d, s)
        for d, s in session.execute(
            select(Deal, StageDefinition)
            .join(StageDefinition, StageDefinition.id == Deal.current_stage_id, isouter=True)
            .where(
                Deal.tenant_id == ctx.require_tenant(),
                Deal.is_active.is_(True),
                Deal.property_id.in_([p.id for p in props]),
            )
        ).all()
    }
    pins = []
    for p in props:
        deal, stage = deals.get(p.id, (None, None))
        color = (stage.color if stage and stage.color else None) or STATUS_COLORS.get(p.status, "#6b7280")
        pins.append(
            MapPin(
                property_id=p.id,
                code=p.code,
                name=p.name,
                latitude=p.latitude,
                longitude=p.longitude,
                status=p.status,
                deal_id=deal.id if deal else None,
                deal_stage_key=stage.key if stage else None,
                deal_stage_name=stage.name if stage else None,
                asking_price=deal.asking_price if deal else None,
                expected_price=deal.expected_price if deal else None,
                negotiated_price=deal.negotiated_price if deal else None,
                color=color,
                has_geometry=p.active_geometry_id is not None,
            )
        )
    return pins


def add_assignment(session: Session, ctx: RequestContext, prop: Property, body: AssignmentIn) -> PropertyAssignment:
    ctx.forbid_system_admin("assign property team members")
    tenant_id = ctx.require_tenant()
    if (
        session.scalar(
            select(TenantMembership.id).where(TenantMembership.tenant_id == tenant_id, TenantMembership.user_id == body.user_id)
        )
        is None
    ):
        raise NotFound("User is not a member of this tenant")
    existing = next((a for a in prop.assignments if a.user_id == body.user_id), None)
    if existing:
        existing.role = body.role
        return existing
    a = PropertyAssignment(property_id=prop.id, user_id=body.user_id, role=body.role)
    session.add(a)
    session.flush()
    audit.record(session, ctx, "property.assigned", "property", prop.id, metadata=body.model_dump(mode="json"))
    return a


def remove_assignment(session: Session, ctx: RequestContext, prop: Property, user_id) -> None:
    ctx.forbid_system_admin("remove property team assignments")
    a = next((a for a in prop.assignments if a.user_id == user_id), None)
    if a is None:
        raise NotFound("Assignment not found")
    session.delete(a)
    audit.record(session, ctx, "property.unassigned", "property", prop.id, metadata={"user_id": str(user_id)})


def _ensure_no_active_deals(session: Session, ctx: RequestContext, property_id) -> None:
    from app.modules.deals.models import Deal

    active_deal = session.scalar(
        select(Deal.id).where(Deal.tenant_id == ctx.require_tenant(), Deal.property_id == property_id, Deal.is_active.is_(True))
    )
    if active_deal is not None:
        raise ValidationFailed("Close or drop active deals on this property before removing it")


def request_deletion(session: Session, ctx: RequestContext, prop: Property, reason: str) -> Property:
    if prop.deletion_status in ("pending_broker", "pending_admin"):
        raise Conflict("A removal request is already pending approval")
    _ensure_no_active_deals(session, ctx, prop.id)
    now = utcnow()
    cleaned_reason = reason.strip()
    goes_to_admin = ctx.has(P.PROPERTY_DELETE_REVIEW)
    prop.deletion_status = "pending_admin" if goes_to_admin else "pending_broker"
    prop.deletion_reason = cleaned_reason
    prop.deletion_requested_by_id = ctx.user_id
    prop.deletion_requested_at = now
    prop.deletion_broker_reviewed_by_id = ctx.user_id if goes_to_admin else None
    prop.deletion_broker_reviewed_at = now if goes_to_admin else None
    prop.deletion_broker_notes = "Requested directly by Broker / Branch Manager" if goes_to_admin else None
    prop.deletion_reviewed_by_id = None
    prop.deletion_reviewed_at = None
    prop.deletion_review_notes = None
    session.flush()
    audit.record(
        session,
        ctx,
        "property.deletion_requested",
        "property",
        prop.id,
        metadata={"reason": cleaned_reason, "stage": prop.deletion_status},
    )
    return prop


def escalate_deletion(session: Session, ctx: RequestContext, prop: Property, body: PropertyDeletionApproveIn) -> Property:
    if prop.deletion_status != "pending_broker":
        raise ValidationFailed("Property is not awaiting Broker / Branch Manager review")
    _ensure_no_active_deals(session, ctx, prop.id)
    now = utcnow()
    prop.deletion_status = "pending_admin"
    prop.deletion_broker_reviewed_by_id = ctx.user_id
    prop.deletion_broker_reviewed_at = now
    prop.deletion_broker_notes = (body.notes or "").strip() or None
    session.flush()
    audit.record(
        session,
        ctx,
        "property.deletion_escalated",
        "property",
        prop.id,
        metadata={"notes": prop.deletion_broker_notes},
    )
    return prop


def _deletion_cancel_recipients(session: Session, ctx: RequestContext, prop: Property, requester_id, broker_reviewer_id) -> set:
    broker_stmt = (
        select(TenantMembership.user_id)
        .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
        .join(Role, Role.id == MembershipRole.role_id)
        .where(
            TenantMembership.tenant_id == ctx.require_tenant(),
            TenantMembership.is_active.is_(True),
            Role.key == "broker",
        )
    )
    if prop.branch_id is not None:
        broker_stmt = broker_stmt.where(
            or_(TenantMembership.branch_id == prop.branch_id, TenantMembership.branch_id.is_(None))
        )
    recipients = set(session.scalars(broker_stmt).all())
    if requester_id is not None:
        recipients.add(requester_id)
    if broker_reviewer_id is not None:
        recipients.add(broker_reviewer_id)
    recipients.discard(ctx.user_id)
    return recipients


def cancel_deletion(session: Session, ctx: RequestContext, prop: Property, reason: str | None) -> Property:
    if prop.deletion_status not in ("pending_broker", "pending_admin"):
        raise ValidationFailed("No pending removal request to cancel")
    if prop.deletion_requested_by_id != ctx.user_id and not (
        ctx.has(P.PROPERTY_DELETE_REVIEW) or ctx.has(P.PROPERTY_DELETE_APPROVE)
    ):
        raise Forbidden("Only the requester or an approver can cancel this removal request")
    cancel_reason = (reason or "").strip() or None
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
    session.flush()
    audit.record(
        session,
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
        recipients = _deletion_cancel_recipients(session, ctx, prop, requester_id, broker_reviewer_id)
        if recipients:
            actor = session.get(User, ctx.user_id)
            actor_label = (actor.display_name or actor.email) if actor else "Tenant Administrator"
            reason_display = cancel_reason or previous_reason or "No reason provided"
            notify(
                session,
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


def approve_deletion(session: Session, ctx: RequestContext, prop: Property, body: PropertyDeletionApproveIn) -> Property:
    if prop.deletion_status != "pending_admin":
        raise ValidationFailed("Property must be escalated by a Broker / Branch Manager before final Tenant Admin approval")
    _ensure_no_active_deals(session, ctx, prop.id)
    now = utcnow()
    prop.deletion_status = "approved"
    prop.deleted_at = now
    prop.deletion_reviewed_by_id = ctx.user_id
    prop.deletion_reviewed_at = now
    prop.deletion_review_notes = (body.notes or "").strip() or None
    session.flush()
    audit.record(
        session,
        ctx,
        "property.deletion_approved",
        "property",
        prop.id,
        metadata={"reason": prop.deletion_reason, "broker_notes": prop.deletion_broker_notes, "notes": prop.deletion_review_notes},
    )
    return prop


def reject_deletion(session: Session, ctx: RequestContext, prop: Property, body: PropertyDeletionRejectIn) -> Property:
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
    session.flush()
    audit.record(
        session,
        ctx,
        "property.deletion_rejected",
        "property",
        prop.id,
        metadata={"reason": prop.deletion_review_notes},
    )
    return prop
