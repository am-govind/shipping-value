"""Deep domain module for project sales, leads, reservations, bookings, commissions, and CLP billing."""

import uuid
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal

from fastapi import UploadFile
from app.core.context import RequestContext
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.db import utcnow

from app.core.errors import Conflict, Forbidden, NotFound, ValidationFailed
from app.core.features import feature_gate, require_feature
from app.core.jobs import BackgroundJob, enqueue
from app.core.permissions import P
from app.core.storage import ObjectStorage, build_key, safe_filename
from app.core.tenancy import branch_filter, effective_branch_id, get_scoped, scoped
from app.modules.audit import service as audit
from app.modules.deals.models import Deal
from app.modules.identity.models import Tenant, TenantInvitation, TenantMembership, User
from app.modules.identity.service import set_membership_roles
from app.modules.properties.models import Property
from app.modules.sales.models import (
    Booking, Broker, BrokerCommission, BuyerPaymentReceipt, CallLog, DemandNote, InventoryReservation, Lead, LeadActivity, PaymentMilestone, Project, SalesUnit,
)
from app.modules.sales.schemas import (
    BookingOut, BrokerIn, BrokerInviteIn, BrokerOut, BuyerReceiptDecision, BuyerReceiptIn, BuyerReceiptOut, CallLogIn, CommissionOut, CommissionPayIn, DemandNoteListOut, DemandNoteOut, LeadActivityIn, LeadActivityOut, LeadImportJobOut, LeadIn, LeadOut, LeadUpdateIn, MilestoneIn, MilestoneOut, MilestoneUpdate,
    ProjectFromDealIn, ProjectIn, ProjectOut, ReservationDecision, ReservationIn, ReservationOut,
    UnitIn, UnitOut,
)


def _tenant_record(db: Session, model, record_id: uuid.UUID, tenant_id: uuid.UUID, label: str, ctx=None):
    row = db.get(model, record_id)
    if row is None or row.tenant_id != tenant_id:
        raise NotFound(f"{label} not found")
    if ctx is not None and hasattr(type(row), "branch_id"):
        try:
            get_scoped(db, model, record_id, ctx, label=label)
        except NotFound:
            raise
    return row


def _aware(value):
    if value.tzinfo:
        return value
    from datetime import timezone

    return value.replace(tzinfo=timezone.utc)


def list_projects(db: Session, ctx: RequestContext):
    if not (ctx.has(P.PROJECT_WRITE) or ctx.has(P.SALES_READ)):
        raise Forbidden("Missing permission", details={"missing": [P.PROJECT_WRITE.value, P.SALES_READ.value]})
    return list(db.scalars(scoped(Project, ctx).order_by(Project.name)))


def create_project(db: Session, ctx: RequestContext, body: ProjectIn):
    if db.scalar(select(Project.id).where(Project.tenant_id == ctx.tenant_id, Project.code == body.code)):
        raise Conflict("Project code already exists")
    property_branch = None
    if body.property_id:
        property_branch = _tenant_record(db, Property, body.property_id, ctx.tenant_id, "Property", ctx).branch_id
    project = Project(tenant_id=ctx.tenant_id, created_by_id=ctx.user_id, branch_id=property_branch or effective_branch_id(ctx), **body.model_dump())
    db.add(project)
    db.flush()
    audit.record(db, ctx, "project.created", "project", project.id)
    return project


def convert_deal(db: Session, ctx: RequestContext, deal_id: uuid.UUID, body: ProjectFromDealIn):
    deal = _tenant_record(db, Deal, deal_id, ctx.tenant_id, "Deal", ctx)
    if deal.status != "won":
        raise ValidationFailed("Only a won and closed land deal can be converted to a project")
    existing = db.scalar(select(Project).where(Project.source_deal_id == deal.id))
    if existing:
        raise Conflict("This deal has already been converted", details={"project_id": str(existing.id)})
    project = Project(
        tenant_id=ctx.tenant_id, created_by_id=ctx.user_id, source_deal_id=deal.id,
        property_id=deal.property_id, branch_id=deal.branch_id or effective_branch_id(ctx), status="planning", **body.model_dump(),
    )
    db.add(project)
    db.flush()
    audit.record(db, ctx, "project.seeded_from_deal", "project", project.id, metadata={"deal_id": str(deal.id)})
    return project


def list_units(db: Session, ctx: RequestContext, project_id: uuid.UUID):
    _tenant_record(db, Project, project_id, ctx.tenant_id, "Project", ctx)
    return list(db.scalars(scoped(SalesUnit, ctx).where(SalesUnit.project_id == project_id).order_by(SalesUnit.unit_number)))


def create_unit(db: Session, ctx: RequestContext, project_id: uuid.UUID, body: UnitIn):
    if not (ctx.has(P.SALES_WRITE) or ctx.has(P.INVENTORY_WRITE)):
        raise Forbidden("Missing permission", details={"missing": [P.SALES_WRITE.value, P.INVENTORY_WRITE.value]})
    _tenant_record(db, Project, project_id, ctx.tenant_id, "Project", ctx)
    if db.scalar(select(SalesUnit.id).where(SalesUnit.project_id == project_id, SalesUnit.unit_number == body.unit_number)):
        raise Conflict("Unit number already exists in this project")
    project = _tenant_record(db, Project, project_id, ctx.tenant_id, "Project", ctx)
    unit = SalesUnit(tenant_id=ctx.tenant_id, project_id=project_id, branch_id=project.branch_id, **body.model_dump())
    db.add(unit)
    db.flush()
    audit.record(db, ctx, "sales_unit.created", "sales_unit", unit.id)
    return unit


def list_brokers(db: Session, ctx: RequestContext):
    return list(db.scalars(scoped(Broker, ctx).order_by(Broker.name)))


def create_broker(db: Session, ctx: RequestContext, body: BrokerIn):
    if db.scalar(select(Broker.id).where(Broker.tenant_id == ctx.tenant_id, Broker.referral_code == body.referral_code)):
        raise Conflict("Broker referral code already exists")
    broker = Broker(tenant_id=ctx.tenant_id, branch_id=effective_branch_id(ctx), **body.model_dump())
    db.add(broker)
    db.flush()
    audit.record(db, ctx, "broker.created", "broker", broker.id)
    return broker


def list_leads(db: Session, ctx: RequestContext):
    return list(db.scalars(scoped(Lead, ctx).order_by(Lead.created_at.desc())))


def create_lead(db: Session, ctx: RequestContext, body: LeadIn):
    from app.modules.sales.leads import create_or_match_lead

    broker = None
    if body.broker_referral_code:
        broker = db.scalar(select(Broker).where(
            Broker.tenant_id == ctx.tenant_id,
            Broker.referral_code == body.broker_referral_code.strip(),
            Broker.is_active.is_(True),
        ))
        if broker is None:
            raise NotFound("Active broker referral code not found")
    if body.broker_id:
        selected = _tenant_record(db, Broker, body.broker_id, ctx.tenant_id, "Broker", ctx)
        if broker and broker.id != selected.id:
            raise ValidationFailed("Broker ID and referral code refer to different partners")
        broker = selected
        if not broker.is_active:
            raise ValidationFailed("Inactive brokers cannot receive lead attribution")
    project_branch = None
    if body.project_id:
        project_branch = _tenant_record(db, Project, body.project_id, ctx.tenant_id, "Project", ctx).branch_id

    assigned_to_id = ctx.user_id if "salesperson" in ctx.role_keys else None
    assignee_branch = None
    if body.assigned_to_id is not None:
        ctx.forbid_system_admin("assign leads")
        if not ctx.has(P.SALES_APPROVE) and body.assigned_to_id != ctx.user_id:
            raise Forbidden("Only brokers, branch managers, or tenant administrators can assign leads")
        assignee_member = db.scalar(select(TenantMembership).where(
            TenantMembership.tenant_id == ctx.tenant_id,
            TenantMembership.user_id == body.assigned_to_id,
            TenantMembership.is_active.is_(True),
        ))
        if assignee_member is None:
            raise NotFound("Assigned user is not an active member of this tenant")
        if effective_branch_id(ctx) and assignee_member.branch_id and assignee_member.branch_id != effective_branch_id(ctx) and "tenant_admin" not in ctx.role_keys:
            raise ValidationFailed("Assignee belongs to a different branch")
        assigned_to_id = body.assigned_to_id
        assignee_branch = assignee_member.branch_id

    lead, _created = create_or_match_lead(
        db,
        tenant_id=ctx.require_tenant(),
        branch_id=project_branch or effective_branch_id(ctx) or assignee_branch,
        created_by_id=ctx.user_id,
        name=body.name,
        email=body.email,
        phone=body.phone,
        alt_phone=body.alt_phone,
        source=body.source,
        primary_source=body.primary_source,
        status=body.status,
        priority=body.priority,
        broker_id=broker.id if broker else None,
        project_id=body.project_id,
        assigned_to_id=assigned_to_id,
        secondary_staff_id=body.secondary_staff_id,
        city=body.city,
        budget=body.budget,
        listing_type=body.listing_type,
        construction_status=body.construction_status,
        property_type=body.property_type,
        bhk_config=body.bhk_config,
        tags=body.tags,
        is_walk_in=body.is_walk_in,
        notes=body.notes,
        ctx=ctx,
        on_duplicate="conflict",
    )
    return lead


def _lead_import_out(job: BackgroundJob) -> LeadImportJobOut:
    payload = job.payload or {}
    return LeadImportJobOut(
        id=job.id,
        status=job.status,
        filename=payload.get("filename"),
        created_at=job.created_at,
        started_at=job.started_at,
        finished_at=job.finished_at,
        last_error=job.last_error,
        result=job.result if job.status == "succeeded" and job.result else None,
    )


def import_leads(
    db: Session,
    ctx: RequestContext,
    storage: ObjectStorage,
    file: UploadFile,
    default_source: str = "direct",
    project_id: uuid.UUID | None = None,
    assigned_to_id: uuid.UUID | None = None,
):
    filename = safe_filename(file.filename or "leads.csv")
    lower = filename.lower()
    if not (
        lower.endswith(".csv")
        or lower.endswith(".xlsx")
        or lower.endswith(".xlsm")
        or lower.endswith(".xls")
        or lower.endswith(".xml")
    ):
        raise ValidationFailed("Unsupported file format; upload a .csv, .xlsx, or Excel XML (.xls/.xml) file")
    if lower.endswith(".xls"):
        from app.modules.sales.lead_import import is_spreadsheetml_xml

        head = file.file.read(512)
        file.file.seek(0)
        if not is_spreadsheetml_xml(head):
            raise ValidationFailed("Legacy binary .xls files are not supported; please save as .xlsx, .csv, or Excel XML")

    project_branch = None
    if project_id is not None:
        project_branch = _tenant_record(db, Project, project_id, ctx.tenant_id, "Project", ctx).branch_id

    resolved_assignee = ctx.user_id if "salesperson" in ctx.role_keys else None
    assignee_branch = None
    if assigned_to_id is not None:
        ctx.forbid_system_admin("assign leads")
        if not ctx.has(P.SALES_APPROVE) and assigned_to_id != ctx.user_id:
            raise Forbidden("Only brokers, branch managers, or tenant administrators can assign leads")
        assignee_member = db.scalar(select(TenantMembership).where(
            TenantMembership.tenant_id == ctx.tenant_id,
            TenantMembership.user_id == assigned_to_id,
            TenantMembership.is_active.is_(True),
        ))
        if assignee_member is None:
            raise NotFound("Assigned user is not an active member of this tenant")
        if effective_branch_id(ctx) and assignee_member.branch_id and assignee_member.branch_id != effective_branch_id(ctx) and "tenant_admin" not in ctx.role_keys:
            raise ValidationFailed("Assignee belongs to a different branch")
        resolved_assignee = assigned_to_id
        assignee_branch = assignee_member.branch_id

    content_type = file.content_type or (
        "text/csv" if lower.endswith(".csv") else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    storage_key = build_key(ctx.tenant_id, "lead-imports", ctx.user_id, filename)
    stored = storage.put(storage_key, file.file, content_type)
    if stored.size_bytes == 0:
        raise ValidationFailed("Uploaded file is empty")

    branch_id = project_branch or effective_branch_id(ctx) or assignee_branch
    job = enqueue(
        db,
        "sales.import_leads",
        {
            "tenant_id": str(ctx.tenant_id),
            "user_id": str(ctx.user_id),
            "branch_id": str(branch_id) if branch_id else None,
            "storage_key": stored.key,
            "filename": filename,
            "default_source": (default_source or "direct").strip()[:40] or "direct",
            "default_project_id": str(project_id) if project_id else None,
            "default_assigned_to_id": str(resolved_assignee) if resolved_assignee else None,
        },
        tenant_id=ctx.tenant_id,
        max_attempts=1,
    )
    audit.record(
        db,
        ctx,
        "lead.import_queued",
        "background_job",
        job.id,
        metadata={"filename": filename, "size_bytes": stored.size_bytes},
    )
    return _lead_import_out(job)


def list_lead_imports(db: Session, ctx: RequestContext):
    jobs = db.scalars(
        select(BackgroundJob)
        .where(BackgroundJob.tenant_id == ctx.tenant_id, BackgroundJob.kind == "sales.import_leads")
        .order_by(BackgroundJob.created_at.desc())
        .limit(20)
    )
    return [_lead_import_out(job) for job in jobs]


def get_lead_import(db: Session, ctx: RequestContext, job_id: uuid.UUID):
    job = db.scalar(
        select(BackgroundJob).where(
            BackgroundJob.id == job_id,
            BackgroundJob.tenant_id == ctx.tenant_id,
            BackgroundJob.kind == "sales.import_leads",
        )
    )
    if job is None:
        raise NotFound("Lead import job not found")
    return _lead_import_out(job)


def update_lead(db: Session, ctx: RequestContext, lead_id: uuid.UUID, body: LeadUpdateIn):
    lead = _tenant_record(db, Lead, lead_id, ctx.tenant_id, "Lead", ctx)
    if "salesperson" in ctx.role_keys and lead.assigned_to_id != ctx.user_id:
        raise NotFound("Lead not found")

    changes: dict[str, dict[str, str | None]] = {}
    if "assigned_to_id" in body.model_fields_set:
        ctx.forbid_system_admin("assign or reassign leads")
        if not ctx.has(P.SALES_APPROVE):
            raise Forbidden("Only brokers, branch managers, or tenant administrators can assign leads")
        if body.assigned_to_id is not None:
            assignee_member = db.scalar(select(TenantMembership).where(
                TenantMembership.tenant_id == ctx.tenant_id,
                TenantMembership.user_id == body.assigned_to_id,
                TenantMembership.is_active.is_(True),
            ))
            if assignee_member is None:
                raise NotFound("Assigned user is not an active member of this tenant")
            if lead.branch_id is not None and assignee_member.branch_id is not None and lead.branch_id != assignee_member.branch_id:
                raise ValidationFailed("Assignee belongs to a different branch than this lead")
            if lead.branch_id is None and assignee_member.branch_id is not None:
                lead.branch_id = assignee_member.branch_id
        before_assignee = str(lead.assigned_to_id) if lead.assigned_to_id else None
        after_assignee = str(body.assigned_to_id) if body.assigned_to_id else None
        if before_assignee != after_assignee:
            changes["assigned_to_id"] = {"from": before_assignee, "to": after_assignee}
            lead.assigned_to_id = body.assigned_to_id

    if "status" in body.model_fields_set and body.status is not None:
        if body.status != lead.status:
            changes["status"] = {"from": lead.status, "to": body.status}
            lead.status = body.status

    if "project_id" in body.model_fields_set:
        if body.project_id is not None:
            _tenant_record(db, Project, body.project_id, ctx.tenant_id, "Project", ctx)
        before_proj = str(lead.project_id) if lead.project_id else None
        after_proj = str(body.project_id) if body.project_id else None
        if before_proj != after_proj:
            changes["project_id"] = {"from": before_proj, "to": after_proj}
            lead.project_id = body.project_id

    if "notes" in body.model_fields_set:
        new_notes = (body.notes or "").strip() or None
        if new_notes != lead.notes:
            changes["notes"] = {"from": lead.notes, "to": new_notes}
            lead.notes = new_notes

    for extra_field in (
        "name", "email", "phone", "alt_phone", "priority", "primary_source",
        "secondary_staff_id", "city", "budget", "listing_type",
        "construction_status", "property_type", "bhk_config",
        "tags", "pinned_fields", "is_starred",
    ):
        if extra_field in body.model_fields_set:
            val = getattr(body, extra_field)
            if val is not None or extra_field in ("city", "budget", "listing_type", "construction_status", "property_type", "bhk_config", "alt_phone", "email", "phone", "secondary_staff_id"):
                if getattr(lead, extra_field) != val:
                    changes[extra_field] = {"from": str(getattr(lead, extra_field)), "to": str(val)}
                    setattr(lead, extra_field, val)

    if changes:
        if "status" in changes:
            db.add(
                LeadActivity(
                    tenant_id=ctx.tenant_id,
                    branch_id=lead.branch_id,
                    lead_id=lead.id,
                    activity_type="status_change",
                    occurred_at=utcnow(),
                    summary=f"Status changed from {changes['status']['from']} to {changes['status']['to']}",
                    status_after=lead.status,
                    created_by_id=ctx.user_id,
                )
            )
        db.flush()
        event = "lead.assigned" if list(changes.keys()) == ["assigned_to_id"] else "lead.updated"
        audit.record(db, ctx, event, "lead", lead.id, changes=changes)
    return lead


def _lead_activity_out(row: LeadActivity, user: User | None) -> LeadActivityOut:
    return LeadActivityOut(
        id=row.id,
        lead_id=row.lead_id,
        activity_type=row.activity_type,
        occurred_at=row.occurred_at,
        outcome=row.outcome,
        summary=row.summary,
        next_follow_up_at=row.next_follow_up_at,
        status_after=row.status_after,
        created_by_id=row.created_by_id,
        created_by_name=(user.display_name or user.email) if user else None,
        created_at=row.created_at,
    )


def list_lead_activities(db: Session, ctx: RequestContext, lead_id: uuid.UUID):
    lead = _tenant_record(db, Lead, lead_id, ctx.tenant_id, "Lead", ctx)
    if "salesperson" in ctx.role_keys and lead.assigned_to_id != ctx.user_id:
        raise NotFound("Lead not found")
    rows = db.execute(
        select(LeadActivity, User)
        .outerjoin(User, User.id == LeadActivity.created_by_id)
        .where(LeadActivity.tenant_id == ctx.tenant_id, LeadActivity.lead_id == lead.id)
        .order_by(LeadActivity.occurred_at.desc(), LeadActivity.created_at.desc())
    ).all()
    return [_lead_activity_out(act, user) for act, user in rows]


def create_lead_activity(db: Session, ctx: RequestContext, lead_id: uuid.UUID, body: LeadActivityIn):
    lead = _tenant_record(db, Lead, lead_id, ctx.tenant_id, "Lead", ctx)
    if "salesperson" in ctx.role_keys and lead.assigned_to_id != ctx.user_id:
        raise NotFound("Lead not found")

    now = utcnow()
    occurred_at = _aware(body.occurred_at) if body.occurred_at else now
    occurred_utc = occurred_at.astimezone(timezone.utc)
    if occurred_utc > now + timedelta(minutes=2):
        raise ValidationFailed("Call time cannot be in the future")
    local_tz = occurred_at.tzinfo or timezone.utc
    if occurred_at.date() != now.astimezone(local_tz).date():
        raise ValidationFailed("Backdating to a previous day is not allowed; only same-day call logs are permitted")
    if occurred_utc < _aware(lead.created_at) - timedelta(minutes=1):
        raise ValidationFailed("Call time cannot be earlier than when the lead was created")

    next_follow_up = _aware(body.next_follow_up_at) if body.next_follow_up_at else None
    summary = body.summary.strip()
    if not summary:
        raise ValidationFailed("Call or activity update summary is required")

    status_after = None
    if body.status is not None and body.status != lead.status:
        previous_status = lead.status
        lead.status = body.status
        status_after = body.status
        audit.record(
            db,
            ctx,
            "lead.updated",
            "lead",
            lead.id,
            changes={"status": {"from": previous_status, "to": body.status}},
        )

    activity = LeadActivity(
        tenant_id=ctx.tenant_id,
        branch_id=lead.branch_id,
        lead_id=lead.id,
        activity_type=body.activity_type,
        occurred_at=occurred_at,
        outcome=body.outcome.strip() if body.outcome else None,
        summary=summary,
        next_follow_up_at=next_follow_up,
        status_after=status_after,
        created_by_id=ctx.user_id,
    )
    db.add(activity)
    lead.latest_remark = summary[:400]
    db.flush()
    audit.record(
        db,
        ctx,
        "lead.activity_logged",
        "lead",
        lead.id,
        metadata={
            "activity_id": str(activity.id),
            "activity_type": activity.activity_type,
            "outcome": activity.outcome,
            "occurred_at": activity.occurred_at.isoformat(),
        },
    )
    user = db.get(User, ctx.user_id)
    return _lead_activity_out(activity, user)


def reserve_unit(db: Session, ctx: RequestContext, unit_id: uuid.UUID, body: ReservationIn):
    unit = db.scalar(scoped(SalesUnit, ctx).where(SalesUnit.id == unit_id).with_for_update())
    if unit is None:
        raise NotFound("Sales unit not found")
    lead = _tenant_record(db, Lead, body.lead_id, ctx.tenant_id, "Lead", ctx)
    if unit.status != "available":
        raise Conflict("This unit is not available for reservation", details={"status": unit.status})
    now = utcnow()
    reservation = InventoryReservation(
        tenant_id=ctx.tenant_id, branch_id=unit.branch_id, unit_id=unit.id, lead_id=lead.id, broker_id=lead.broker_id,
        reserved_by_id=ctx.user_id, token_amount=body.token_amount, receipt_reference=body.receipt_reference,
        status="active", expires_at=now + timedelta(hours=48),
    )
    unit.status = "soft_blocked"
    unit.lock_version += 1
    db.add(reservation)
    db.flush()
    audit.record(db, ctx, "inventory.soft_blocked", "sales_unit", unit.id, metadata={"reservation_id": str(reservation.id), "expires_at": reservation.expires_at.isoformat()})
    return reservation


def list_reservations(db: Session, ctx: RequestContext):
    return list(db.scalars(scoped(InventoryReservation, ctx).order_by(InventoryReservation.created_at.desc())))


def list_bookings(db: Session, ctx: RequestContext):
    return list(db.scalars(scoped(Booking, ctx).order_by(Booking.booked_at.desc())))


def decide_reservation(db: Session, ctx: RequestContext, reservation_id: uuid.UUID, body: ReservationDecision):
    reservation = db.scalar(
        scoped(InventoryReservation, ctx).where(
            InventoryReservation.id == reservation_id, InventoryReservation.tenant_id == ctx.tenant_id,
        ).with_for_update()
    )
    if reservation is None:
        raise NotFound("Reservation not found")
    unit = db.scalar(scoped(SalesUnit, ctx).where(SalesUnit.id == reservation.unit_id).with_for_update())
    if reservation.status != "active" or _aware(reservation.expires_at) <= utcnow():
        if reservation.status == "active":
            reservation.status = "expired"
            unit.status = "available"
        raise Conflict("Reservation is no longer active")
    reservation.reviewed_by_id = ctx.user_id
    reservation.reviewed_at = utcnow()
    if body.approve:
        reservation.status = "converted"
        unit.status = "booked"
        booking = Booking(tenant_id=ctx.tenant_id, branch_id=reservation.branch_id, reservation_id=reservation.id, unit_id=unit.id, lead_id=reservation.lead_id)
        db.add(booking)
        db.flush()
        lead = db.get(Lead, reservation.lead_id)
        if lead is not None:
            lead.status = "booked"
        broker_id = reservation.broker_id or (lead.broker_id if lead else None)
        if broker_id is not None:
            broker = db.get(Broker, broker_id)
            if broker is not None and broker.commission_percent > 0:
                base_amount = Decimal(unit.base_price) + Decimal(unit.plc_charges or 0)
                commission_amount = (base_amount * Decimal(broker.commission_percent) / Decimal("100")).quantize(Decimal("0.01"))
                db.add(
                    BrokerCommission(
                        tenant_id=ctx.tenant_id,
                        broker_id=broker.id,
                        booking_id=booking.id,
                        unit_id=unit.id,
                        lead_id=reservation.lead_id,
                        base_amount=base_amount,
                        commission_percent=broker.commission_percent,
                        commission_amount=commission_amount,
                        status="pending",
                    )
                )
        _issue_trigger_notes(db, booking, "booking")
    else:
        reservation.status = "cancelled"
        unit.status = "available"
    unit.lock_version += 1
    audit.record(db, ctx, "reservation.approved" if body.approve else "reservation.rejected", "reservation", reservation.id)
    return reservation


def list_milestones(db: Session, ctx: RequestContext, project_id: uuid.UUID):
    _tenant_record(db, Project, project_id, ctx.tenant_id, "Project", ctx)
    milestones = db.scalars(
        scoped(PaymentMilestone, ctx)
        .where(PaymentMilestone.project_id == project_id)
        .order_by(PaymentMilestone.position)
    )
    return [_milestone_payload(db, milestone) for milestone in milestones]


def create_milestone(db: Session, ctx: RequestContext, project_id: uuid.UUID, body: MilestoneIn):
    project = _tenant_record(db, Project, project_id, ctx.tenant_id, "Project", ctx)
    if body.unit_id and body.lead_id:
        raise ValidationFailed("A milestone can target one unit or one person, not both")
    if body.unit_id:
        unit = _tenant_record(db, SalesUnit, body.unit_id, ctx.tenant_id, "Unit", ctx)
        if unit.project_id != project_id:
            raise ValidationFailed("The selected unit does not belong to this project")
    if body.lead_id:
        lead = _tenant_record(db, Lead, body.lead_id, ctx.tenant_id, "Person", ctx)
        if lead.project_id and lead.project_id != project_id:
            raise ValidationFailed("The selected person is assigned to another project")
    scope_filter = _milestone_scope_filter(body.unit_id, body.lead_id)
    configured = db.scalar(
        select(func.coalesce(func.sum(PaymentMilestone.percentage), 0)).where(
            PaymentMilestone.tenant_id == ctx.tenant_id,
            PaymentMilestone.project_id == project_id,
            scope_filter,
        )
    ) or Decimal("0")
    if configured + body.percentage > Decimal("100"):
        raise ValidationFailed("Milestones for the selected scope cannot total more than 100 percent")
    if db.scalar(
        select(PaymentMilestone.id).where(
            PaymentMilestone.tenant_id == ctx.tenant_id,
            PaymentMilestone.project_id == project_id,
            PaymentMilestone.key == body.key,
        )
    ):
        raise Conflict("Milestone key already exists in this project")
    milestone = PaymentMilestone(tenant_id=ctx.tenant_id, branch_id=project.branch_id, project_id=project_id, **body.model_dump())
    db.add(milestone)
    db.flush()
    if milestone.trigger == "booking":
        bookings = _bookings_for_milestone(db, milestone)
        for booking in bookings:
            _issue_note(db, booking, milestone)
    audit.record(db, ctx, "payment_milestone.created", "payment_milestone", milestone.id)
    return _milestone_payload(db, milestone)


def update_milestone(db: Session, ctx: RequestContext, project_id: uuid.UUID, milestone_id: uuid.UUID, body: MilestoneUpdate):
    _tenant_record(db, Project, project_id, ctx.tenant_id, "Project", ctx)
    milestone = db.scalar(
        scoped(PaymentMilestone, ctx)
        .where(
            PaymentMilestone.id == milestone_id,
            PaymentMilestone.project_id == project_id,
        )
        .with_for_update()
    )
    if milestone is None:
        raise NotFound("Milestone not found")

    changes = body.model_dump(exclude_unset=True)
    null_fields = {
        key
        for key in {"key", "name", "percentage", "position", "trigger"}.intersection(changes)
        if changes[key] is None
    }
    if null_fields:
        raise ValidationFailed(f"Milestone fields cannot be null: {', '.join(sorted(null_fields))}")

    if "unit_id" in changes and changes["unit_id"]:
        unit = _tenant_record(db, SalesUnit, changes["unit_id"], ctx.tenant_id, "Unit", ctx)
        if unit.project_id != project_id:
            raise ValidationFailed("The selected unit does not belong to this project")
    if "lead_id" in changes and changes["lead_id"]:
        lead = _tenant_record(db, Lead, changes["lead_id"], ctx.tenant_id, "Person", ctx)
        if lead.project_id and lead.project_id != project_id:
            raise ValidationFailed("The selected person is assigned to another project")
    target_unit = changes.get("unit_id", milestone.unit_id)
    target_lead = changes.get("lead_id", milestone.lead_id)
    if target_unit and target_lead:
        raise ValidationFailed("A milestone can target one unit or one person, not both")
    has_notes = _milestone_has_demand_notes(db, milestone)
    protected_changes = {
        key
        for key in {"key", "percentage", "trigger"}.intersection(changes)
        if changes[key] != getattr(milestone, key)
    }
    if has_notes and protected_changes:
        fields = ", ".join(sorted(protected_changes))
        raise Conflict(f"Cannot change {fields} after demand notes have been issued")
    if has_notes and ({"unit_id", "lead_id"} & changes.keys()):
        raise Conflict("Cannot change milestone scope after demand notes have been issued")

    if "key" in changes and changes["key"] != milestone.key:
        duplicate = db.scalar(
            select(PaymentMilestone.id).where(
                PaymentMilestone.tenant_id == ctx.tenant_id,
                PaymentMilestone.project_id == project_id,
                PaymentMilestone.key == changes["key"],
                PaymentMilestone.id != milestone.id,
            )
        )
        if duplicate:
            raise Conflict("Milestone key already exists in this project")

    if "percentage" in changes and changes["percentage"] is not None:
        configured = db.scalar(
            select(func.coalesce(func.sum(PaymentMilestone.percentage), 0)).where(
                PaymentMilestone.tenant_id == ctx.tenant_id,
                PaymentMilestone.project_id == project_id,
                _milestone_scope_filter(target_unit, target_lead),
                PaymentMilestone.id != milestone.id,
            )
        ) or Decimal("0")
        if configured + changes["percentage"] > Decimal("100"):
            raise ValidationFailed("Milestones for the selected scope cannot total more than 100 percent")

    before = audit.snapshot(milestone)
    previous_trigger = milestone.trigger
    for key, value in changes.items():
        setattr(milestone, key, value)
    db.flush()

    if previous_trigger != "booking" and milestone.trigger == "booking":
        bookings = _bookings_for_milestone(db, milestone)
        for booking in bookings:
            _issue_note(db, booking, milestone)

    audit.record_update(db, ctx, "payment_milestone", milestone, before)
    return _milestone_payload(db, milestone)


def _milestone_has_demand_notes(db: Session, milestone: PaymentMilestone) -> bool:
    return db.scalar(
        select(DemandNote.id)
        .join(Booking, Booking.id == DemandNote.booking_id)
        .join(SalesUnit, SalesUnit.id == Booking.unit_id)
        .where(
            DemandNote.tenant_id == milestone.tenant_id,
            DemandNote.milestone_key == milestone.key,
            SalesUnit.project_id == milestone.project_id,
            *_milestone_target_conditions(milestone),
        )
        .limit(1)
    ) is not None


def _milestone_payload(db: Session, milestone: PaymentMilestone) -> dict:
    return {
        "id": milestone.id,
        "project_id": milestone.project_id,
        "unit_id": milestone.unit_id,
        "lead_id": milestone.lead_id,
        "key": milestone.key,
        "name": milestone.name,
        "percentage": milestone.percentage,
        "position": milestone.position,
        "trigger": milestone.trigger,
        "due_date": milestone.due_date,
        "completed_at": milestone.completed_at,
        "has_demand_notes": _milestone_has_demand_notes(db, milestone),
    }


def complete_milestone(db: Session, ctx: RequestContext, milestone_id: uuid.UUID):
    milestone = db.get(PaymentMilestone, milestone_id)
    if milestone is None or milestone.tenant_id != ctx.tenant_id:
        raise NotFound("Milestone not found")
    if milestone.trigger != "construction":
        raise ValidationFailed("Only construction milestones can be marked complete")
    if milestone.completed_at:
        return list(db.scalars(select(DemandNote).join(Booking).join(SalesUnit, SalesUnit.id == Booking.unit_id).where(DemandNote.milestone_key == milestone.key, SalesUnit.project_id == milestone.project_id, *_milestone_target_conditions(milestone))))
    milestone.completed_at = utcnow()
    bookings = _bookings_for_milestone(db, milestone)
    notes = [_issue_note(db, booking, milestone) for booking in bookings]
    audit.record(db, ctx, "construction_milestone.completed", "payment_milestone", milestone.id, metadata={"demand_notes_created": len(notes)})
    return notes


def mark_booking_sold(db: Session, ctx: RequestContext, booking_id: uuid.UUID):
    booking = db.scalar(scoped(Booking, ctx).where(Booking.id == booking_id).with_for_update())
    if booking is None:
        raise NotFound("Booking not found")
    unit = db.scalar(scoped(SalesUnit, ctx).where(SalesUnit.id == booking.unit_id).with_for_update())
    if unit is None:
        raise NotFound("Sales unit not found")
    if booking.status != "booked" or unit.status != "booked":
        raise Conflict("Only a booked unit can be marked sold")
    booking.status = "sold"
    unit.status = "sold"
    unit.lock_version += 1
    audit.record(db, ctx, "sales_unit.sold", "sales_unit", unit.id, metadata={"booking_id": str(booking.id)})
    return {"booking_id": booking.id, "unit_id": unit.id, "status": "sold"}


def list_demand_notes(db: Session, ctx: RequestContext):
    rows = db.execute(
        scoped(DemandNote, ctx)
        .join(Booking, Booking.id == DemandNote.booking_id)
        .join(SalesUnit, SalesUnit.id == Booking.unit_id)
        .join(Lead, Lead.id == Booking.lead_id)
        .add_columns(SalesUnit.project_id, SalesUnit.unit_number, Lead.name)
        .order_by(DemandNote.due_at)
    )
    return [
        {
            **audit.snapshot(note),
            "project_id": project_id,
            "unit_number": unit_number,
            "buyer_name": buyer_name,
        }
        for note, project_id, unit_number, buyer_name in rows
    ]


def export_demand_note_pdf(db: Session, ctx: RequestContext, note_id: uuid.UUID) -> tuple[bytes, str]:
    require_feature(db, ctx.require_tenant(), "pdf_exports", "PDF Exports are disabled for this organization")
    from app.modules.reporting.pdf_exports import build_demand_note_pdf

    note = _tenant_record(db, DemandNote, note_id, ctx.tenant_id, "Demand note", ctx)
    booking = db.get(Booking, note.booking_id)
    if booking is None or booking.tenant_id != ctx.tenant_id:
        raise NotFound("Booking not found")
    unit = db.get(SalesUnit, booking.unit_id)
    lead = db.get(Lead, booking.lead_id)
    project = db.get(Project, unit.project_id) if unit else None
    tenant = db.get(Tenant, ctx.tenant_id)
    if unit is None or lead is None or project is None or tenant is None:
        raise NotFound("Demand note context not found")

    approved_paid = db.scalar(
        select(func.coalesce(func.sum(BuyerPaymentReceipt.amount), 0)).where(
            BuyerPaymentReceipt.tenant_id == ctx.tenant_id,
            BuyerPaymentReceipt.demand_note_id == note.id,
            BuyerPaymentReceipt.status == "approved",
        )
    ) or Decimal("0")

    pdf_bytes = build_demand_note_pdf(
        tenant_name=tenant.name,
        tenant_settings=tenant.settings,
        note=note,
        project=project,
        unit=unit,
        lead=lead,
        booking=booking,
        approved_paid=Decimal(str(approved_paid)),
    )
    filename = f"demand-note-{unit.unit_number}-{note.milestone_key}.pdf".replace(" ", "-")
    return pdf_bytes, filename


def list_receipts(db: Session, ctx: RequestContext, note_id: uuid.UUID):
    _tenant_record(db, DemandNote, note_id, ctx.tenant_id, "Demand note", ctx)
    return list(db.scalars(scoped(BuyerPaymentReceipt, ctx).where(BuyerPaymentReceipt.demand_note_id == note_id).order_by(BuyerPaymentReceipt.paid_at)))


def record_receipt(db: Session, ctx: RequestContext, note_id: uuid.UUID, body: BuyerReceiptIn):
    note = _tenant_record(db, DemandNote, note_id, ctx.tenant_id, "Demand note", ctx)
    receipt = BuyerPaymentReceipt(
        tenant_id=ctx.tenant_id, branch_id=note.branch_id, created_by_id=ctx.user_id, demand_note_id=note.id,
        amount=body.amount, mode=body.mode, reference=body.reference,
    )
    db.add(receipt)
    db.flush()
    audit.record(db, ctx, "buyer_receipt.recorded", "buyer_payment_receipt", receipt.id, metadata={"demand_note_id": str(note.id)})
    return receipt


def decide_receipt(db: Session, ctx: RequestContext, receipt_id: uuid.UUID, body: BuyerReceiptDecision):
    receipt = db.scalar(scoped(BuyerPaymentReceipt, ctx).where(BuyerPaymentReceipt.id == receipt_id).with_for_update())
    if receipt is None:
        raise NotFound("Buyer receipt not found")
    if receipt.status != "recorded":
        raise Conflict("Receipt has already been reviewed")
    receipt.status = "approved" if body.approve else "rejected"
    receipt.reviewed_by_id = ctx.user_id
    receipt.reviewed_at = utcnow()
    receipt.review_note = body.note
    if body.approve:
        note = db.scalar(select(DemandNote).where(DemandNote.id == receipt.demand_note_id).with_for_update())
        total_due = note.principal_amount + note.tax_amount
        paid = db.scalar(select(func.coalesce(func.sum(BuyerPaymentReceipt.amount), 0)).where(BuyerPaymentReceipt.demand_note_id == note.id, BuyerPaymentReceipt.status == "approved")) or Decimal("0")
        paid += receipt.amount
        if paid > total_due:
            raise ValidationFailed("Approved receipts cannot exceed the demand note balance")
        note.status = "paid" if paid >= total_due else "partially_paid"
    audit.record(db, ctx, "buyer_receipt.approved" if body.approve else "buyer_receipt.rejected", "buyer_payment_receipt", receipt.id)
    return receipt


def _issue_trigger_notes(db: Session, booking: Booking, trigger: str):
    project_id = db.scalar(select(SalesUnit.project_id).where(SalesUnit.id == booking.unit_id))
    milestone_trigger = PaymentMilestone.trigger == trigger
    if trigger == "booking":
        milestone_trigger = or_(
            milestone_trigger,
            (PaymentMilestone.trigger == "construction") & PaymentMilestone.completed_at.is_not(None),
        )
    milestones = db.scalars(
        select(PaymentMilestone).where(
            PaymentMilestone.tenant_id == booking.tenant_id,
            PaymentMilestone.project_id == project_id,
            milestone_trigger,
            or_(PaymentMilestone.unit_id.is_(None), PaymentMilestone.unit_id == booking.unit_id),
            or_(PaymentMilestone.lead_id.is_(None), PaymentMilestone.lead_id == booking.lead_id),
        )
    )
    return [_issue_note(db, booking, milestone) for milestone in milestones]


def _milestone_scope_filter(unit_id: uuid.UUID | None, lead_id: uuid.UUID | None):
    return (PaymentMilestone.unit_id == unit_id) if unit_id else (
        (PaymentMilestone.lead_id == lead_id) if lead_id else (
            PaymentMilestone.unit_id.is_(None) & PaymentMilestone.lead_id.is_(None)
        )
    )


def _milestone_target_conditions(milestone: PaymentMilestone):
    conditions = []
    if milestone.unit_id:
        conditions.append(Booking.unit_id == milestone.unit_id)
    if milestone.lead_id:
        conditions.append(Booking.lead_id == milestone.lead_id)
    return conditions


def _bookings_for_milestone(db: Session, milestone: PaymentMilestone):
    return db.scalars(
        select(Booking)
        .join(SalesUnit, SalesUnit.id == Booking.unit_id)
        .where(
            Booking.tenant_id == milestone.tenant_id,
            SalesUnit.project_id == milestone.project_id,
            Booking.status.in_(("booked", "sold")),
            *_milestone_target_conditions(milestone),
        )
    )


def _issue_note(db: Session, booking: Booking, milestone: PaymentMilestone):
    existing = db.scalar(select(DemandNote).where(DemandNote.booking_id == booking.id, DemandNote.milestone_key == milestone.key))
    if existing:
        return existing
    unit = db.get(SalesUnit, booking.unit_id)
    tenant = db.get(Tenant, booking.tenant_id)
    base = unit.base_price + unit.plc_charges
    amount = (base * milestone.percentage / Decimal("100")).quantize(Decimal("0.01"))
    tax_pct = Decimal(str((tenant.settings or {}).get("gst_percent", "0"))) if tenant else Decimal("0")
    tax = (amount * tax_pct / Decimal("100")).quantize(Decimal("0.01"))
    due_at = (
        datetime.combine(milestone.due_date, time.min, tzinfo=timezone.utc)
        if milestone.due_date
        else utcnow() + timedelta(days=int((tenant.settings or {}).get("demand_due_days", 14)) if tenant else 14)
    )
    note = DemandNote(
        tenant_id=booking.tenant_id, branch_id=booking.branch_id, booking_id=booking.id, milestone_key=milestone.key,
        description=milestone.name, principal_amount=amount, tax_amount=tax,
        due_at=due_at, status="due",
    )
    db.add(note)
    db.flush()
    return note


def expire_reservations(db: Session) -> int:
    now = utcnow()
    rows = db.scalars(select(InventoryReservation).where(InventoryReservation.status == "active", InventoryReservation.expires_at <= now).with_for_update(skip_locked=True)).all()
    for reservation in rows:
        reservation.status = "expired"
        unit = db.scalar(select(SalesUnit).where(SalesUnit.id == reservation.unit_id).with_for_update())
        if unit and unit.status == "soft_blocked":
            unit.status = "available"
            unit.lock_version += 1
    return len(rows)



def invite_broker_to_portal(db: Session, ctx: RequestContext, broker_id: uuid.UUID, body: BrokerInviteIn):
    ctx.forbid_system_admin()
    broker = _tenant_record(db, Broker, broker_id, ctx.tenant_id, "Channel partner", ctx)
    email = (body.email or broker.email or "").strip().lower()
    if not email or "@" not in email:
        raise ValidationFailed("A valid partner email is required to invite to the portal")
    if broker.email != email:
        broker.email = email

    existing_user = db.scalar(select(User).where(User.email == email))
    if existing_user is not None:
        if existing_user.is_system_admin:
            raise Forbidden("System administrators cannot be linked as channel partners")
        broker.user_id = existing_user.id
        membership = db.scalar(
            select(TenantMembership).where(
                TenantMembership.tenant_id == ctx.tenant_id,
                TenantMembership.user_id == existing_user.id,
            )
        )
        if membership is None:
            membership = TenantMembership(
                tenant_id=ctx.tenant_id,
                user_id=existing_user.id,
                invited_by_id=ctx.user_id,
                branch_id=broker.branch_id,
                title="Channel Partner",
            )
            db.add(membership)
            db.flush()
            set_membership_roles(db, membership, ["channel_partner"])
        audit.record(db, ctx, "broker.portal_linked", "broker", broker.id, metadata={"user_id": str(existing_user.id)})
        return broker

    existing_inv = db.scalar(
        select(TenantInvitation).where(
            TenantInvitation.tenant_id == ctx.tenant_id,
            TenantInvitation.email == email,
            TenantInvitation.accepted_at.is_(None),
        )
    )
    if existing_inv is None:
        db.add(
            TenantInvitation(
                tenant_id=ctx.tenant_id,
                email=email,
                role_keys=["channel_partner"],
                branch_id=broker.branch_id,
                invited_by_id=ctx.user_id,
                expires_at=utcnow() + timedelta(days=14),
            )
        )
    audit.record(db, ctx, "broker.portal_invited", "broker", broker.id, metadata={"email": email})
    return broker


def _serialize_commissions(db: Session, rows: list[BrokerCommission]) -> list[dict]:
    if not rows:
        return []
    brokers = {b.id: b for b in db.scalars(select(Broker).where(Broker.id.in_({r.broker_id for r in rows}))).all()}
    units = {u.id: u for u in db.scalars(select(SalesUnit).where(SalesUnit.id.in_({r.unit_id for r in rows}))).all()}
    proj_ids = {u.project_id for u in units.values()}
    projects = {p.id: p for p in db.scalars(select(Project).where(Project.id.in_(proj_ids))).all()} if proj_ids else {}
    leads = {l.id: l for l in db.scalars(select(Lead).where(Lead.id.in_({r.lead_id for r in rows}))).all()}
    out = []
    for r in rows:
        u = units.get(r.unit_id)
        p = projects.get(u.project_id) if u else None
        out.append(
            {
                "id": r.id,
                "broker_id": r.broker_id,
                "broker_name": brokers[r.broker_id].name if r.broker_id in brokers else None,
                "booking_id": r.booking_id,
                "unit_id": r.unit_id,
                "unit_number": u.unit_number if u else None,
                "project_name": p.name if p else None,
                "lead_id": r.lead_id,
                "lead_name": leads[r.lead_id].name if r.lead_id in leads else None,
                "base_amount": r.base_amount,
                "commission_percent": r.commission_percent,
                "commission_amount": r.commission_amount,
                "status": r.status,
                "payout_reference": r.payout_reference,
                "approved_at": r.approved_at,
                "paid_at": r.paid_at,
                "created_at": r.created_at,
            }
        )
    return out


def list_commissions(db: Session, ctx: RequestContext):
    rows = list(
        db.scalars(
            select(BrokerCommission)
            .where(BrokerCommission.tenant_id == ctx.tenant_id)
            .order_by(BrokerCommission.created_at.desc())
        ).all()
    )
    return _serialize_commissions(db, rows)


def approve_commission(db: Session, ctx: RequestContext, commission_id: uuid.UUID):
    ctx.forbid_system_admin()
    row = _tenant_record(db, BrokerCommission, commission_id, ctx.tenant_id, "Commission")
    if row.status != "pending":
        raise Conflict("Commission is not in pending status")
    row.status = "approved"
    row.approved_by_id = ctx.user_id
    row.approved_at = utcnow()
    db.flush()
    audit.record(db, ctx, "broker_commission.approved", "broker_commission", row.id)
    return _serialize_commissions(db, [row])[0]


def pay_commission(db: Session, ctx: RequestContext, commission_id: uuid.UUID, body: CommissionPayIn):
    ctx.forbid_system_admin()
    row = _tenant_record(db, BrokerCommission, commission_id, ctx.tenant_id, "Commission")
    if row.status != "approved":
        raise Conflict("Commission must be approved before recording payout")
    row.status = "paid"
    row.payout_reference = body.payout_reference.strip()
    row.paid_by_id = ctx.user_id
    row.paid_at = utcnow()
    db.flush()
    audit.record(db, ctx, "broker_commission.paid", "broker_commission", row.id, metadata={"payout_reference": row.payout_reference})
    return _serialize_commissions(db, [row])[0]


def get_lead(db: Session, ctx: RequestContext, lead_id: uuid.UUID) -> Lead:
    lead = _tenant_record(db, Lead, lead_id, ctx.tenant_id, "Lead", ctx)
    if "salesperson" in ctx.role_keys and lead.assigned_to_id != ctx.user_id:
        raise NotFound("Lead not found")
    return lead


def list_staff(db: Session, ctx: RequestContext) -> list[dict]:
    tenant_id = ctx.require_tenant()
    rows = db.execute(
        select(User.id, User.display_name, User.email)
        .join(TenantMembership, TenantMembership.user_id == User.id)
        .where(TenantMembership.tenant_id == tenant_id, TenantMembership.is_active.is_(True))
        .order_by(User.display_name, User.email)
    ).all()
    return [{"id": r.id, "display_name": r.display_name, "email": r.email} for r in rows]


def list_calls(
    db: Session,
    ctx: RequestContext,
    *,
    staff_id: uuid.UUID | None = None,
    days: int | None = None,
    direction: str | None = None,
    status: str | None = None,
    q: str | None = None,
    min_duration_sec: int | None = None,
    unique_only: bool = False,
) -> dict:
    stmt = scoped(CallLog, ctx)
    if "salesperson" in ctx.role_keys:
        stmt = stmt.where(CallLog.staff_id == ctx.user_id)
    elif staff_id is not None:
        stmt = stmt.where(CallLog.staff_id == staff_id)
    if days is not None and days > 0:
        stmt = stmt.where(CallLog.occurred_at >= utcnow() - timedelta(days=days))
    if direction:
        stmt = stmt.where(CallLog.direction == direction)
    if status:
        stmt = stmt.where(CallLog.status == status)
    if min_duration_sec is not None and min_duration_sec > 0:
        stmt = stmt.where(CallLog.duration_sec >= min_duration_sec)
    if q:
        pat = f"%{q.strip()}%"
        stmt = stmt.where(or_(CallLog.lead_name.ilike(pat), CallLog.phone.ilike(pat), CallLog.status.ilike(pat)))

    rows = list(db.scalars(stmt.order_by(CallLog.occurred_at.desc())))
    if unique_only:
        seen_phones: set[str] = set()
        deduped = []
        for r in rows:
            if r.phone not in seen_phones:
                seen_phones.add(r.phone)
                deduped.append(r)
        rows = deduped

    staff_ids = {r.staff_id for r in rows if r.staff_id}
    staff_names = (
        {u.id: (u.display_name or u.email) for u in db.scalars(select(User).where(User.id.in_(staff_ids)))}
        if staff_ids
        else {}
    )

    conv_calls = [r for r in rows if r.status in ("answered", "dialed") and r.duration_sec > 0]
    total_dur = sum(r.duration_sec for r in rows)
    avg_dur = round(sum(r.duration_sec for r in conv_calls) / len(conv_calls)) if conv_calls else 0
    unique_numbers = len({r.phone for r in rows})
    first_call = rows[-1].occurred_at if rows else None
    last_call = rows[0].occurred_at if rows else None

    return {
        "summary": {
            "total_calls": len(rows),
            "unique_numbers": unique_numbers,
            "conversation_calls": len(conv_calls),
            "total_duration_sec": total_dur,
            "avg_duration_sec": avg_dur,
            "first_call_at": first_call,
            "last_call_at": last_call,
        },
        "logs": [
            {
                "id": r.id,
                "lead_id": r.lead_id,
                "staff_id": r.staff_id,
                "staff_name": staff_names.get(r.staff_id) if r.staff_id else None,
                "lead_name": r.lead_name,
                "phone": r.phone,
                "direction": r.direction,
                "status": r.status,
                "duration_sec": r.duration_sec,
                "occurred_at": r.occurred_at,
                "before_stage": r.before_stage,
                "after_stage": r.after_stage,
                "notes": r.notes,
            }
            for r in rows
        ],
    }


def create_call(db: Session, ctx: RequestContext, body: CallLogIn) -> dict:
    tenant_id = ctx.require_tenant()
    lead = None
    before_stage = body.before_stage
    lead_name = body.lead_name
    if body.lead_id is not None:
        lead = _tenant_record(db, Lead, body.lead_id, tenant_id, "Lead", ctx)
        if before_stage is None:
            before_stage = lead.status
        if not lead_name:
            lead_name = lead.name

    occurred = _aware(body.occurred_at) if body.occurred_at else utcnow()
    call = CallLog(
        tenant_id=tenant_id,
        branch_id=lead.branch_id if lead else effective_branch_id(ctx),
        created_by_id=ctx.user_id,
        lead_id=lead.id if lead else None,
        staff_id=ctx.user_id,
        lead_name=lead_name,
        phone=body.phone.strip(),
        direction=body.direction,
        status=body.status,
        duration_sec=body.duration_sec,
        occurred_at=occurred,
        before_stage=before_stage,
        after_stage=body.after_stage or before_stage,
        notes=body.notes,
    )
    db.add(call)

    if lead is not None:
        if body.after_stage and body.after_stage != lead.status:
            prev_stage = lead.status
            lead.status = body.after_stage
            audit.record(
                db,
                ctx,
                "lead.stage_changed",
                "lead",
                lead.id,
                changes={"status": {"from": prev_stage, "to": lead.status}},
            )
        summary = body.notes.strip() if body.notes and body.notes.strip() else f"{body.direction.title()} call ({body.status}, {body.duration_sec}s)"
        db.add(
            LeadActivity(
                tenant_id=tenant_id,
                branch_id=lead.branch_id,
                lead_id=lead.id,
                activity_type="call",
                occurred_at=occurred,
                outcome=body.status,
                summary=summary,
                status_after=body.after_stage,
                created_by_id=ctx.user_id,
            )
        )
        lead.latest_remark = summary[:400]

    db.flush()
    audit.record(db, ctx, "sales.call_logged", "call_log", call.id, metadata={"status": call.status, "duration_sec": call.duration_sec})
    staff = db.get(User, ctx.user_id)
    return {
        "id": call.id,
        "lead_id": call.lead_id,
        "staff_id": call.staff_id,
        "staff_name": (staff.display_name or staff.email) if staff else None,
        "lead_name": call.lead_name,
        "phone": call.phone,
        "direction": call.direction,
        "status": call.status,
        "duration_sec": call.duration_sec,
        "occurred_at": call.occurred_at,
        "before_stage": call.before_stage,
        "after_stage": call.after_stage,
        "notes": call.notes,
    }
