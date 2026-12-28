import uuid

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.core.jobs import BackgroundJob, job_handler
from app.core.db import utcnow
from app.core.permissions import P
from app.core.storage import get_storage
from app.modules.audit import service as audit
from app.modules.identity.models import MembershipRole, Role, RolePermission, TenantMembership, User
from app.modules.notifications.service import notify
from app.modules.sales.lead_import import import_leads_from_bytes
from app.modules.sales.models import Booking, DemandNote, Lead, SalesUnit
from app.modules.sales.router import expire_reservations


@job_handler("sales.expire_reservations")
def expire_reservation_job(session, _job: BackgroundJob) -> dict:
    return {"expired": expire_reservations(session)}


@job_handler("sales.billing_reminders")
def billing_reminders(session: Session, _job: BackgroundJob) -> dict:
    today = utcnow().date()
    notes = session.execute(
        select(DemandNote, Lead.name, SalesUnit.unit_number)
        .join(Booking, Booking.id == DemandNote.booking_id)
        .join(SalesUnit, SalesUnit.id == Booking.unit_id)
        .join(Lead, Lead.id == Booking.lead_id)
        .where(DemandNote.status.in_(("due", "partially_paid", "overdue")))
    ).all()
    sent = 0

    for note, buyer_name, unit_number in notes:
        due_date = note.due_at.date()
        days_until_due = (due_date - today).days
        if days_until_due == 7:
            reminder = "upcoming"
            title = f"Payment due in 7 days: {note.description}"
            dedupe_period = "7-days"
        elif days_until_due == 0:
            reminder = "due"
            title = f"Payment due today: {note.description}"
            dedupe_period = "due"
        elif days_until_due < 0:
            reminder = "overdue"
            title = f"Payment overdue: {note.description}"
            dedupe_period = today.isoformat()
            if note.status != "overdue":
                previous_status = note.status
                note.status = "overdue"
                audit.record(
                    session,
                    None,
                    "buyer_demand_note.overdue",
                    "buyer_demand_note",
                    note.id,
                    changes={"status": {"from": previous_status, "to": "overdue"}},
                    tenant_id=note.tenant_id,
                )
        else:
            continue

        recipients = session.scalars(
            select(TenantMembership.user_id)
            .join(User, User.id == TenantMembership.user_id)
            .join(MembershipRole, MembershipRole.membership_id == TenantMembership.id)
            .join(Role, Role.id == MembershipRole.role_id)
            .outerjoin(RolePermission, RolePermission.role_id == Role.id)
            .where(
                TenantMembership.tenant_id == note.tenant_id,
                TenantMembership.is_active.is_(True),
                User.is_active.is_(True),
                or_(
                    Role.key == "tenant_admin",
                    and_(
                        TenantMembership.branch_id == note.branch_id,
                        RolePermission.permission == P.BILLING_WRITE.value,
                    ),
                ),
            )
            .distinct()
        )
        notifications = notify(
            session,
            tenant_id=note.tenant_id,
            user_ids=recipients,
            kind=f"sales.billing_{reminder}",
            title=title,
            body=(
                f"{note.description} for {buyer_name}, unit {unit_number}, is due "
                f"{due_date.isoformat()}."
            ),
            link="/sales?tab=billing",
            entity_type="buyer_demand_note",
            entity_id=str(note.id),
            dedupe_key=f"clp-demand:{note.id}:{dedupe_period}",
            email=True,
        )
        sent += len(notifications)

    return {"checked": len(notes), "notifications": sent}


@job_handler("sales.import_leads")
def import_leads_job(session: Session, job: BackgroundJob) -> dict:
    payload = job.payload or {}
    tenant_id = job.tenant_id or uuid.UUID(payload["tenant_id"])
    user_id = uuid.UUID(payload["user_id"])
    branch_id = uuid.UUID(payload["branch_id"]) if payload.get("branch_id") else None
    default_project_id = uuid.UUID(payload["default_project_id"]) if payload.get("default_project_id") else None
    default_assigned_to_id = (
        uuid.UUID(payload["default_assigned_to_id"]) if payload.get("default_assigned_to_id") else None
    )
    filename = str(payload.get("filename") or "leads.csv")
    storage_key = str(payload["storage_key"])

    raw = get_storage().read_bytes(storage_key)
    result = import_leads_from_bytes(
        session,
        tenant_id=tenant_id,
        user_id=user_id,
        branch_id=branch_id,
        filename=filename,
        raw=raw,
        default_source=str(payload.get("default_source") or "direct"),
        default_project_id=default_project_id,
        default_assigned_to_id=default_assigned_to_id,
        job_id=job.id,
    )

    notify(
        session,
        tenant_id=tenant_id,
        user_ids=[user_id],
        kind="sales.lead_import_completed",
        title=f"Lead import finished: {result['created']} created",
        body=(
            f"{filename}: {result['created']} created, "
            f"{result['skipped']} skipped, {result['failed']} failed."
        ),
        link="/leads",
        entity_type="background_job",
        entity_id=str(job.id),
        dedupe_key=f"lead-import:{job.id}",
    )
    return result
