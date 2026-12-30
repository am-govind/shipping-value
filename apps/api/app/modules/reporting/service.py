"""Deep domain module for control-center, pipeline, dashboard, priority-queue, and PDF reporting."""

import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import ValidationFailed
from app.core.features import require_feature
from app.core.permissions import P
from app.core.tenancy import branch_filter
from app.modules.branches.models import Branch
from app.modules.deals import service as deal_service
from app.modules.deals.access import get_visible_deal
from app.modules.deals.access import visible_clause as deal_visible
from app.modules.deals.models import Deal, DealAssignment, DueDiligenceItem
from app.modules.documents import service as document_service
from app.modules.documents.models import Document
from app.modules.geography.models import GeoUnit
from app.modules.identity.models import Tenant, User
from app.modules.inventory.models import SiteRecord
from app.modules.maps.models import GeometryVersion
from app.modules.payments import service as payment_service
from app.modules.payments.models import PaymentMilestone
from app.modules.properties import service as property_service
from app.modules.properties.access import visible_clause as property_visible
from app.modules.properties.models import Property, PropertyOwner
from app.modules.properties.service import STATUS_COLORS
from app.modules.reporting.pdf_exports import build_deal_investment_memo_pdf, build_due_diligence_checklist_pdf
from app.modules.scoring import service as scoring_service
from app.modules.site_visits.models import SiteVisit
from app.modules.tasks.models import Task
from app.modules.workflows.models import StageDefinition
from app.modules.workflows.service import load_version, resolve_activation

OPEN_TASK = ("open", "in_progress", "blocked")


def _s(v: Decimal | None) -> str | None:
    return format(v, "f") if v is not None else None


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def control_center(db: Session, ctx: RequestContext, deal_id: uuid.UUID) -> dict:
    deal = get_visible_deal(db, deal_id, ctx)
    prop = db.get(Property, deal.property_id)
    geo = {u.id: u.name for u in db.scalars(select(GeoUnit).where(GeoUnit.id.in_(
        [i for i in (prop.state_id, prop.district_id, prop.tehsil_id, prop.village_id) if i])))}
    stages = deal_service.stage_views(db, deal)
    current = next((s for s in stages if s.stage_definition_id == deal.current_stage_id), None)
    progress = deal_service.stage_progress(db, deal)

    owners = db.scalars(
        select(PropertyOwner).where(PropertyOwner.property_id == prop.id, PropertyOwner.is_current.is_(True))
        .options(selectinload(PropertyOwner.owner))
    ).all()
    dd = deal_service.due_diligence_summary(db, deal)
    docs = document_service.completeness(db, ctx, deal_id=deal.id) if ctx.has(P.DOCUMENT_READ) else None
    fin = payment_service.financial_summary(db, deal) if ctx.has(P.PAYMENT_READ) else None
    score = scoring_service.latest_score(db, deal)

    tasks = db.scalars(
        select(Task).where(Task.deal_id == deal.id, Task.status.in_(OPEN_TASK))
        .order_by(Task.due_date.is_(None), Task.due_date).limit(10)
    ).all()
    visits = db.scalars(
        select(SiteVisit).where(SiteVisit.deal_id == deal.id, SiteVisit.status.in_(("scheduled", "in_progress")))
        .order_by(SiteVisit.scheduled_start).limit(5)
    ).all()
    assignee = db.get(User, deal.next_action_assignee_id) if deal.next_action_assignee_id else None
    geometry = db.get(GeometryVersion, prop.active_geometry_id) if prop.active_geometry_id else None
    sla_days = current.sla_days if current else None
    days_in_stage = (utcnow() - _aware(deal.stage_entered_at)).days if deal.stage_entered_at else None

    return {
        "deal": {
            "id": str(deal.id), "code": deal.code, "title": deal.title, "status": deal.status, "priority": deal.priority,
            "is_active": deal.is_active, "started_at": deal.started_at.isoformat(), "active_override_reason": deal.active_override_reason,
        },
        "property": {
            "id": str(prop.id), "code": prop.code, "name": prop.name, "land_type": prop.land_type, "status": prop.status,
            "survey_number": prop.survey_number, "khasra_number": prop.khasra_number,
            "location": {k: geo.get(getattr(prop, f"{k}_id")) for k in ("state", "district", "tehsil", "village")},
            "area": {"value": _s(prop.area_value), "unit": prop.area_unit,
                     "sqm_derived": _s(prop.area_sqm_derived)},
            "latitude": _s(prop.latitude), "longitude": _s(prop.longitude),
            "road_access": prop.road_access, "title_status": prop.title_status, "land_use": prop.land_use,
            "geometry": None if geometry is None else {
                "id": str(geometry.id), "version": geometry.version_no, "area_sqm": _s(geometry.area_sqm),
                "perimeter_m": _s(geometry.perimeter_m), "derived": True, "reviewed_at": geometry.reviewed_at.isoformat() if geometry.reviewed_at else None,
            },
        },
        "stage": {
            "current": None if current is None else {"key": current.key, "name": current.name, "category": current.category, "color": current.color},
            "days_in_stage": days_in_stage,
            "sla_days": sla_days,
            "is_overdue": bool(sla_days is not None and days_in_stage is not None and days_in_stage > sla_days),
            "progress": progress,
            "stages": [{"key": s.key, "name": s.name, "status": s.status, "color": s.color} for s in stages],
        },
        "owners": {
            "summary": property_service.ownership_summary(db, prop).model_dump(mode="json"),
            "items": [
                {"owner_id": str(po.owner_id), "name": po.owner.full_name, "share_percent": _s(po.share_percent),
                 "ownership_type": po.ownership_type, "ownership_verification": po.verification_status,
                 "identity_verification": po.owner.verification_status, "readiness": po.owner.readiness}
                for po in owners
            ],
        },
        "documents": docs,
        "due_diligence": {d.category: d.model_dump() for d in dd},
        "financials": fin,
        "next_action": {
            "action": deal.next_action, "due_date": deal.next_action_due.isoformat() if deal.next_action_due else None,
            "assignee": None if assignee is None else {"id": str(assignee.id), "name": assignee.display_name or assignee.email},
            "is_overdue": bool(deal.next_action_due and deal.next_action_due < date.today()),
        },
        "open_tasks": [
            {"id": str(t.id), "title": t.title, "priority": t.priority, "status": t.status,
             "due_date": t.due_date.isoformat() if t.due_date else None, "assignee_id": str(t.assignee_id) if t.assignee_id else None}
            for t in tasks
        ],
        "upcoming_visits": [
            {"id": str(v.id), "title": v.title, "scheduled_start": v.scheduled_start.isoformat(), "status": v.status} for v in visits
        ],
        "score": None if score is None else {"total": score.total, "coverage": score.coverage, "computed_at": score.computed_at.isoformat(), "breakdown": score.breakdown},
    }


def pipeline(db: Session, ctx: RequestContext, activation_id: uuid.UUID | None = None, assignee_id: uuid.UUID | None = None) -> dict:
    try:
        act = resolve_activation(db, ctx.tenant_id, land_type=None, activation_id=activation_id)
    except ValidationFailed:
        return {"activation_id": None, "stages": [], "totals": {}}
    version = load_version(db, act.template_version_id)
    labels = (act.config or {}).get("stage_labels") or {}
    slas = (act.config or {}).get("sla_days") or {}

    # Salesperson can only see their own deals; never allow querying another user
    if "salesperson" in ctx.role_keys:
        assignee_id = ctx.user_id

    stmt = (
        select(Deal, Property)
        .join(Property, Property.id == Deal.property_id)
        .where(Deal.tenant_id == ctx.tenant_id, Deal.template_version_id == version.id, Deal.is_active.is_(True), deal_visible(ctx), branch_filter(Deal, ctx), branch_filter(Property, ctx))
    )
    if assignee_id:
        stmt = stmt.where(Deal.id.in_(select(DealAssignment.deal_id).where(DealAssignment.user_id == assignee_id)))
        stmt = stmt.where(
            or_(
                Deal.created_by_id == assignee_id,
                Deal.next_action_assignee_id == assignee_id,
                Deal.id.in_(select(DealAssignment.deal_id).where(DealAssignment.user_id == assignee_id)),
            )
        )
    rows = db.execute(stmt).all()
    now = utcnow()

    columns = []
    total_value = Decimal("0")
    for sd in version.stages:
        cards = []
        value = Decimal("0")
        sla = slas.get(sd.key, sd.sla_days)
        for d, p in rows:
            if d.current_stage_id != sd.id:
                continue
            amount = d.negotiated_price or d.expected_price or d.asking_price
            value += amount or 0
            days = (now - _aware(d.stage_entered_at)).days if d.stage_entered_at else None
            cards.append({
                "deal_id": str(d.id), "code": d.code, "title": d.title, "priority": d.priority,
                "property_id": str(p.id), "property_name": p.name, "amount": _s(amount), "currency": d.currency,
                "days_in_stage": days, "is_stuck": bool(sla is not None and days is not None and days > sla),
                "next_action": d.next_action, "next_action_due": d.next_action_due.isoformat() if d.next_action_due else None,
            })
        total_value += value
        columns.append({
            "key": sd.key, "name": labels.get(sd.key, sd.name), "color": sd.color, "category": sd.category,
            "sla_days": sla, "count": len(cards), "value": _s(value), "deals": cards,
        })
    return {
        "activation_id": str(act.id), "template_version_id": str(version.id), "stages": columns,
        "totals": {"deals": len(rows), "value": _s(total_value)},
    }


def dashboard(db: Session, ctx: RequestContext) -> dict:
    tid = ctx.tenant_id
    today = date.today()
    month_start = today.replace(day=1)
    in_30 = today + timedelta(days=30)

    status_counts = dict(db.execute(
        select(Deal.status, func.count()).where(Deal.tenant_id == tid, deal_visible(ctx), branch_filter(Deal, ctx)).group_by(Deal.status)
    ).all())
    active = db.scalars(select(Deal).where(Deal.tenant_id == tid, Deal.is_active.is_(True), deal_visible(ctx), branch_filter(Deal, ctx))).all()
    pipeline_value = sum(((d.negotiated_price or d.expected_price or d.asking_price or Decimal("0")) for d in active), Decimal("0"))
    won_this_month = db.scalar(select(func.count()).select_from(Deal).where(
        Deal.tenant_id == tid, Deal.status == "won", Deal.closed_at >= datetime.combine(month_start, datetime.min.time(), tzinfo=timezone.utc), deal_visible(ctx), branch_filter(Deal, ctx)
    )) or 0

    stage_counts = db.execute(
        select(StageDefinition.name, StageDefinition.color, func.count())
        .join(Deal, Deal.current_stage_id == StageDefinition.id)
        .where(Deal.tenant_id == tid, Deal.is_active.is_(True), deal_visible(ctx), branch_filter(Deal, ctx))
        .group_by(StageDefinition.name, StageDefinition.color, StageDefinition.position)
        .order_by(StageDefinition.position)
    ).all()

    due_soon = db.scalars(select(PaymentMilestone).where(
        PaymentMilestone.tenant_id == tid, PaymentMilestone.status.in_(("planned", "partially_paid")),
        PaymentMilestone.due_date.between(today, in_30),
        branch_filter(PaymentMilestone, ctx),
    )).all()
    overdue_payments = db.scalar(select(func.count()).select_from(PaymentMilestone).where(
        PaymentMilestone.tenant_id == tid, PaymentMilestone.status.in_(("planned", "partially_paid", "overdue")), PaymentMilestone.due_date < today, branch_filter(PaymentMilestone, ctx)
    )) or 0

    def count(model, *where) -> int:
        return db.scalar(select(func.count()).select_from(model).where(model.tenant_id == tid, branch_filter(model, ctx), *where)) or 0

    branch_breakdown = None
    if "tenant_admin" in ctx.role_keys and ctx.active_branch_id is None:
        amount = func.coalesce(Deal.negotiated_price, Deal.expected_price, Deal.asking_price, Decimal("0"))
        branch_rows = db.execute(select(Branch.id, Branch.name).where(Branch.tenant_id == tid, Branch.is_active.is_(True))).all()
        deal_metrics = dict((row[0], (row[1], row[2])) for row in db.execute(
            select(Deal.branch_id, func.count(), func.coalesce(func.sum(amount), Decimal("0")))
            .where(Deal.tenant_id == tid, Deal.is_active.is_(True)).group_by(Deal.branch_id)
        ).all())
        property_counts = dict(db.execute(
            select(Property.branch_id, func.count()).where(Property.tenant_id == tid).group_by(Property.branch_id)
        ).all())
        branch_breakdown = [
            {"branch_id": str(branch_id), "branch_name": name,
             "active_deals": deal_metrics.get(branch_id, (0, Decimal("0")))[0],
             "pipeline_value": _s(deal_metrics.get(branch_id, (0, Decimal("0")))[1]),
             "properties": property_counts.get(branch_id, 0)}
            for branch_id, name in branch_rows
        ]
        unassigned_deals = deal_metrics.get(None, (0, Decimal("0")))
        if unassigned_deals[0] or property_counts.get(None, 0):
            branch_breakdown.append({"branch_id": None, "branch_name": "Unassigned", "active_deals": unassigned_deals[0],
                                    "pipeline_value": _s(unassigned_deals[1]), "properties": property_counts.get(None, 0)})

    return {
        "branch_breakdown": branch_breakdown,
        "deals": {
            "by_status": status_counts,
            "active": len(active),
            "pipeline_value": _s(pipeline_value),
            "won_this_month": won_this_month,
            "by_stage": [{"stage": n, "color": c, "count": k} for n, c, k in stage_counts],
        },
        "properties": {
            "total": db.scalar(select(func.count()).select_from(Property).where(Property.tenant_id == tid, property_visible(ctx), branch_filter(Property, ctx))) or 0,
        },
        "payments": {
            "due_next_30_days": len(due_soon),
            "due_next_30_days_amount": _s(sum((m.planned_amount for m in due_soon), Decimal("0"))),
            "overdue_milestones": overdue_payments,
        },
        "tasks": {
            "overdue": count(Task, Task.status.in_(OPEN_TASK), Task.due_date < today),
            "mine_open": count(Task, Task.status.in_(OPEN_TASK), Task.assignee_id == ctx.user_id),
        },
        "documents": {
            "pending_review": count(Document, Document.review_status == "pending_review", Document.is_archived.is_(False)),
            "expiring_30_days": count(Document, Document.expiry_date.between(today, in_30), Document.is_archived.is_(False)),
            "expired": count(Document, Document.expiry_date < today, Document.is_archived.is_(False)),
        },
        "geometry": {"awaiting_review": count(GeometryVersion, GeometryVersion.status == "submitted")},
        "inventory": {
            "approved": count(SiteRecord, SiteRecord.approval_state == "approved"),
            "pending_approval": count(SiteRecord, SiteRecord.pending_revision_id.is_not(None)),
        },
        "site_visits": {
            "upcoming_7_days": count(SiteVisit, SiteVisit.status == "scheduled",
                                     SiteVisit.scheduled_start.between(utcnow(), utcnow() + timedelta(days=7))),
        },
    }


def priority_queue(db: Session, ctx: RequestContext) -> dict:
    """Automatically surface the highest-priority work items across the CRM for the current user's role & permissions."""
    tid = ctx.require_tenant()
    now = utcnow()
    today = date.today()
    items: list[dict] = []

    user_names: dict[uuid.UUID, str] = {
        uid: (name or email or "Team member")
        for uid, name, email in db.execute(select(User.id, User.display_name, User.email)).all()
    }
    deal_assignees: dict[uuid.UUID, list[str]] = {}
    for did, uid in db.execute(
        select(DealAssignment.deal_id, DealAssignment.user_id)
        .join(Deal, Deal.id == DealAssignment.deal_id)
        .where(Deal.tenant_id == tid, Deal.is_active.is_(True))
    ).all():
        uname = user_names.get(uid)
        if uname:
            deal_assignees.setdefault(did, []).append(uname)

    def _deal_assignee_label(d: Deal) -> str:
        if d.next_action_assignee_id and d.next_action_assignee_id in user_names:
            return user_names[d.next_action_assignee_id]
        names = deal_assignees.get(d.id) or []
        if names:
            return ", ".join(names[:2]) + (f" +{len(names) - 2}" if len(names) > 2 else "")
        return user_names.get(d.created_by_id, "Unassigned") if d.created_by_id else "Unassigned"

    # 1. Personal open tasks (always relevant for the signed-in user)
    my_tasks = db.scalars(
        select(Task)
        .where(
            Task.tenant_id == tid,
            Task.assignee_id == ctx.user_id,
            Task.status.in_(OPEN_TASK),
            branch_filter(Task, ctx),
        )
        .limit(20)
    ).all()
    for t in my_tasks:
        is_overdue = bool(t.due_date and t.due_date < today)
        score = 100 if is_overdue else (82 if t.priority in ("urgent", "high") else 55)
        urgency = "critical" if is_overdue else ("high" if t.priority in ("urgent", "high") else "normal")
        link = f"/deals/{t.deal_id}?tab=tasks" if t.deal_id else (f"/properties/{t.property_id}?tab=tasks" if t.property_id else "/tasks")
        items.append({
            "id": f"task:{t.id}",
            "kind": "Task",
            "title": t.title,
            "subtitle": f"Overdue task · due {t.due_date.isoformat()}" if is_overdue and t.due_date else (f"Due {t.due_date.isoformat()}" if t.due_date else f"Status: {t.status.replace('_', ' ')}"),
            "urgency": urgency,
            "badge": "Overdue" if is_overdue else t.priority.title(),
            "assignee": user_names.get(t.assignee_id, "You") if t.assignee_id else "Unassigned",
            "link": link,
            "due_at": t.due_date.isoformat() if t.due_date else None,
            "score": score,
        })

    # 2. SLA-breached & high-priority active deals (for users who can view deals)
    if ctx.has(P.DEAL_READ):
        slas: dict[str, int] = {}
        try:
            act = resolve_activation(db, tid, land_type=None, activation_id=None)
            slas = (act.config or {}).get("sla_days") or {}
        except ValidationFailed:
            pass

        deal_rows = db.execute(
            select(Deal, StageDefinition.key, StageDefinition.name, StageDefinition.sla_days)
            .outerjoin(StageDefinition, StageDefinition.id == Deal.current_stage_id)
            .where(Deal.tenant_id == tid, Deal.is_active.is_(True), deal_visible(ctx), branch_filter(Deal, ctx))
            .limit(50)
        ).all()
        for d, stage_key, stage_name, base_sla in deal_rows:
            sla_days = slas.get(stage_key, base_sla) if stage_key else base_sla
            days_in = (now - _aware(d.stage_entered_at)).days if d.stage_entered_at else None
            is_stuck = bool(sla_days is not None and days_in is not None and days_in > sla_days)
            if is_stuck:
                items.append({
                    "id": f"deal-sla:{d.id}",
                    "kind": "Deal SLA",
                    "title": f"{d.code} · {d.title}",
                    "subtitle": f"{stage_name or 'Current stage'} · {days_in}d in stage (SLA {sla_days}d)",
                    "urgency": "critical",
                    "badge": "SLA breached",
                    "assignee": _deal_assignee_label(d),
                    "link": f"/deals/{d.id}",
                    "due_at": None,
                    "score": 94,
                })
            elif d.priority == "high":
                items.append({
                    "id": f"deal-high:{d.id}",
                    "kind": "Deal",
                    "title": f"{d.code} · {d.title}",
                    "subtitle": f"{stage_name or 'Active deal'} · High priority{f' · Next: {d.next_action}' if d.next_action else ''}",
                    "urgency": "high",
                    "badge": "High priority",
                    "assignee": _deal_assignee_label(d),
                    "link": f"/deals/{d.id}",
                    "due_at": d.next_action_due.isoformat() if d.next_action_due else None,
                    "score": 78,
                })

    # 3. Overdue or unapproved payment milestones (for finance / approvers)
    if ctx.has(P.PAYMENT_APPROVE):
        milestones = db.scalars(
            select(PaymentMilestone)
            .where(
                PaymentMilestone.tenant_id == tid,
                PaymentMilestone.status != "cancelled",
                or_(
                    PaymentMilestone.due_date < today,
                    PaymentMilestone.approval_status == "pending",
                ),
                branch_filter(PaymentMilestone, ctx),
            )
            .limit(15)
        ).all()
        for m in milestones:
            if m.status == "paid" and m.approval_status == "approved":
                continue
            is_overdue = bool(m.due_date and m.due_date < today and m.status != "paid")
            items.append({
                "id": f"milestone:{m.id}",
                "kind": "Payment",
                "title": m.label,
                "subtitle": f"Overdue milestone · due {m.due_date.isoformat()}" if is_overdue and m.due_date else "Milestone awaiting approval",
                "urgency": "critical" if is_overdue else "high",
                "badge": "Overdue" if is_overdue else "Needs approval",
                "assignee": ", ".join((deal_assignees.get(m.deal_id) or [])[:2]) or (user_names.get(m.created_by_id, "Accounts") if m.created_by_id else "Accounts"),
                "link": f"/deals/{m.deal_id}?tab=finance",
                "due_at": m.due_date.isoformat() if m.due_date else None,
                "score": 95 if is_overdue else 76,
            })

    # 4. Documents pending review (for legal / technical reviewers)
    if ctx.has(P.DOCUMENT_REVIEW):
        pending_docs = db.scalars(
            select(Document)
            .where(
                Document.tenant_id == tid,
                Document.review_status == "pending_review",
                Document.is_archived.is_(False),
                branch_filter(Document, ctx),
            )
            .limit(10)
        ).all()
        for doc in pending_docs:
            items.append({
                "id": f"doc:{doc.id}",
                "kind": "Document",
                "title": doc.title or doc.class_key.replace("_", " ").title(),
                "subtitle": "Pending legal/technical document review",
                "urgency": "high",
                "badge": "Pending review",
                "link": f"/documents/{doc.id}",
                "due_at": None,
                "score": 74,
            })

    # 5. GIS boundaries awaiting approval
    if ctx.has(P.GEOMETRY_APPROVE):
        pending_geo = db.scalars(
            select(GeometryVersion)
            .where(
                GeometryVersion.tenant_id == tid,
                GeometryVersion.status == "submitted",
                branch_filter(GeometryVersion, ctx),
            )
            .limit(10)
        ).all()
        for g in pending_geo:
            items.append({
                "id": f"geo:{g.id}",
                "kind": "GIS Boundary",
                "title": f"Boundary v{g.version} awaiting approval",
                "subtitle": "Submitted parcel geometry ready for review",
                "urgency": "high",
                "badge": "Needs approval",
                "link": f"/properties/{g.property_id}?tab=boundary",
                "due_at": None,
                "score": 71,
            })

    # 6. Site inventory awaiting approval
    if ctx.has(P.INVENTORY_APPROVE):
        pending_sites = db.scalars(
            select(SiteRecord)
            .where(
                SiteRecord.tenant_id == tid,
                or_(SiteRecord.approval_state == "pending", SiteRecord.pending_revision_id.is_not(None)),
                branch_filter(SiteRecord, ctx),
            )
            .limit(10)
        ).all()
        for s in pending_sites:
            items.append({
                "id": f"site:{s.id}",
                "kind": "Site Inventory",
                "title": f"{s.site_code} · {s.plot_label or s.unit_number or s.property_type.replace('_', ' ')}",
                "subtitle": "Site record or revision awaiting administrator approval",
                "urgency": "high",
                "badge": "Pending approval",
                "link": f"/inventory/{s.id}",
                "due_at": None,
                "score": 69,
            })

    # 7. Property removal requests (Level 1: Broker review -> Level 2: Tenant Admin final call)
    if ctx.has(P.PROPERTY_DELETE_REVIEW) and not ctx.has(P.PROPERTY_DELETE_APPROVE):
        pending_broker_removals = db.scalars(
            select(Property)
            .where(
                Property.tenant_id == tid,
                Property.deletion_status == "pending_broker",
                Property.deleted_at.is_(None),
                branch_filter(Property, ctx),
            )
            .order_by(Property.deletion_requested_at.desc())
            .limit(10)
        ).all()
        for prop in pending_broker_removals:
            requester = user_names.get(prop.deletion_requested_by_id, "Salesperson") if prop.deletion_requested_by_id else "Salesperson"
            items.append({
                "id": f"prop-del-broker:{prop.id}",
                "kind": "Property Removal",
                "title": f"{prop.code} · {prop.name}",
                "subtitle": f"Requested by {requester}{f' — {prop.deletion_reason}' if prop.deletion_reason else ''}",
                "urgency": "high",
                "badge": "Branch review",
                "assignee": "Broker / Manager",
                "link": f"/properties/{prop.id}",
                "due_at": None,
                "score": 74,
            })

    if ctx.has(P.PROPERTY_DELETE_APPROVE):
        pending_admin_removals = db.scalars(
            select(Property)
            .where(
                Property.tenant_id == tid,
                Property.deletion_status == "pending_admin",
                Property.deleted_at.is_(None),
                branch_filter(Property, ctx),
            )
            .order_by(Property.deletion_requested_at.desc())
            .limit(10)
        ).all()
        for prop in pending_admin_removals:
            broker_name = user_names.get(prop.deletion_broker_reviewed_by_id, "Broker") if prop.deletion_broker_reviewed_by_id else "Broker"
            items.append({
                "id": f"prop-del-admin:{prop.id}",
                "kind": "Property Removal",
                "title": f"{prop.code} · {prop.name}",
                "subtitle": f"Escalated by {broker_name}{f' — {prop.deletion_reason}' if prop.deletion_reason else ''}",
                "urgency": "high",
                "badge": "Final decision",
                "assignee": "Tenant Admin",
                "link": f"/properties/{prop.id}",
                "due_at": None,
                "score": 78,
            })

    # 8. Upcoming site visits in the next 48 hours
    if ctx.has(P.SITE_VISIT_READ):
        upcoming_visits = db.scalars(
            select(SiteVisit)
            .where(
                SiteVisit.tenant_id == tid,
                SiteVisit.status == "scheduled",
                SiteVisit.scheduled_start.between(now, now + timedelta(hours=48)),
                branch_filter(SiteVisit, ctx),
            )
            .order_by(SiteVisit.scheduled_start)
            .limit(8)
        ).all()
        for v in upcoming_visits:
            items.append({
                "id": f"visit:{v.id}",
                "kind": "Site Visit",
                "title": v.title,
                "subtitle": f"Scheduled {v.scheduled_start.strftime('%d %b, %H:%M')}",
                "urgency": "normal",
                "badge": "Upcoming",
                "link": "/site-visits",
                "due_at": v.scheduled_start.isoformat(),
                "score": 60,
            })

    items.sort(key=lambda x: x["score"], reverse=True)
    top = items[:12]
    return {
        "items": top,
        "counts": {
            "total": len(items),
            "critical": sum(1 for i in items if i["urgency"] == "critical"),
            "high": sum(1 for i in items if i["urgency"] == "high"),
        },
    }


def map_layers(db: Session, ctx: RequestContext) -> dict:
    """Active approved parcel boundaries as a GeoJSON FeatureCollection coloured by status."""
    from app.core.features import require_feature

    require_feature(db, ctx.require_tenant(), "gis_maps", "GIS Maps & Geometry is disabled for this organization")
    rows = db.execute(
        select(Property, GeometryVersion)
        .join(GeometryVersion, GeometryVersion.id == Property.active_geometry_id)
        .where(Property.tenant_id == ctx.tenant_id, property_visible(ctx))
        .limit(5000)
    ).all()
    stage_by_property = dict(db.execute(
        select(Deal.property_id, StageDefinition.color)
        .join(StageDefinition, StageDefinition.id == Deal.current_stage_id)
        .where(Deal.tenant_id == ctx.tenant_id, Deal.is_active.is_(True))
    ).all())
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": g.geojson,
                "properties": {
                    "property_id": str(p.id), "code": p.code, "name": p.name, "status": p.status,
                    "color": stage_by_property.get(p.id) or STATUS_COLORS.get(p.status, "#6b7280"),
                    "area_sqm": _s(g.area_sqm), "derived": True,
                },
            }
            for p, g in rows
        ],
    }




def investment_memo_pdf(db: Session, ctx: RequestContext, deal_id: uuid.UUID) -> tuple[bytes, str]:
    require_feature(db, ctx.require_tenant(), "pdf_exports", "PDF Exports are disabled for this organization")
    cc = control_center(db, ctx, deal_id)
    tenant = db.get(Tenant, ctx.require_tenant())
    tenant_name = tenant.name if tenant else "LandForge CRM"
    pdf_bytes = build_deal_investment_memo_pdf(tenant_name=tenant_name, cc=cc)
    filename = f"investment-memo-{cc['deal']['code']}.pdf".replace(" ", "-")
    return pdf_bytes, filename


def due_diligence_checklist_pdf(db: Session, ctx: RequestContext, deal_id: uuid.UUID) -> tuple[bytes, str]:
    require_feature(db, ctx.require_tenant(), "pdf_exports", "PDF Exports are disabled for this organization")
    deal = get_visible_deal(db, deal_id, ctx)
    prop = db.get(Property, deal.property_id)
    items = list(
        db.scalars(
            select(DueDiligenceItem)
            .where(DueDiligenceItem.tenant_id == ctx.require_tenant(), DueDiligenceItem.deal_id == deal.id)
            .order_by(DueDiligenceItem.category, DueDiligenceItem.due_date.is_(None), DueDiligenceItem.due_date)
        ).all()
    )
    user_ids = {i.assignee_id for i in items if i.assignee_id}
    user_names = (
        {str(u.id): (u.display_name or u.email) for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}
        if user_ids
        else {}
    )
    tenant = db.get(Tenant, ctx.require_tenant())
    tenant_name = tenant.name if tenant else "LandForge CRM"
    pdf_bytes = build_due_diligence_checklist_pdf(
        tenant_name=tenant_name,
        deal=deal,
        prop=prop,
        items=items,
        user_names=user_names,
    )
    filename = f"due-diligence-{deal.code}.pdf".replace(" ", "-")
    return pdf_bytes, filename


def _time_range_cutoff(time_range: str) -> datetime | None:
    now = utcnow()
    if time_range == "7d":
        return now - timedelta(days=7)
    if time_range == "30d":
        return now - timedelta(days=30)
    if time_range == "90d":
        return now - timedelta(days=90)
    if time_range == "this_month":
        return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return None


def company_summary(
    db: Session,
    ctx: RequestContext,
    *,
    time_range: str = "this_month",
    staff_id: uuid.UUID | None = None,
    source: str | None = None,
    primary_source: str | None = None,
) -> dict:
    from app.modules.identity.models import TenantMembership
    from app.modules.owners.models import Owner
    from app.modules.sales.metrics import get_lead_and_call_metrics
    from app.modules.whatsapp import service as whatsapp_service

    tenant_id = ctx.require_tenant()
    cutoff = _time_range_cutoff(time_range)

    # Filter options (tenant-scoped)
    staff_rows = list(
        db.scalars(
            select(User)
            .join(TenantMembership, TenantMembership.user_id == User.id)
            .where(TenantMembership.tenant_id == tenant_id, User.is_system_admin.is_(False))
            .order_by(User.display_name, User.email)
        ).all()
    )
    staff_map = {u.id: (u.display_name or u.email or "Staff") for u in staff_rows}

    sales_metrics = get_lead_and_call_metrics(
        db,
        ctx,
        cutoff=cutoff,
        staff_id=staff_id,
        source=source,
        primary_source=primary_source,
    )
    leads = sales_metrics["leads"]
    calls = sales_metrics["calls"]

    deals = list(db.scalars(select(Deal).where(Deal.tenant_id == tenant_id, branch_filter(Deal, ctx))).all())
    deals_filtered = [d for d in deals if _aware(d.created_at) >= cutoff] if cutoff else deals

    properties_count = int(db.scalar(select(func.count(Property.id)).where(Property.tenant_id == tenant_id)) or 0)
    owners_count = int(db.scalar(select(func.count(Owner.id)).where(Owner.tenant_id == tenant_id)) or 0)
    visits = list(db.scalars(select(SiteVisit).where(SiteVisit.tenant_id == tenant_id, branch_filter(SiteVisit, ctx))).all())
    visits_filtered = [v for v in visits if _aware(v.created_at) >= cutoff] if cutoff else visits

    wa_metrics = whatsapp_service.get_messaging_metrics(db, tenant_id)

    # Team performance leaderboard
    team_performance = []
    for u in staff_rows:
        if staff_id and u.id != staff_id:
            continue
        u_leads = [l for l in leads if l.assigned_to_id == u.id or l.secondary_staff_id == u.id]
        u_calls = [c for c in calls if c.staff_id == u.id]
        u_visits = [v for v in visits_filtered if v.created_by_id == u.id]
        u_deals = [d for d in deals_filtered if d.created_by_id == u.id]
        u_booked = sum(1 for l in u_leads if l.status == "booked")
        team_performance.append({
            "user_id": str(u.id),
            "name": u.display_name or u.email or "Staff",
            "email": u.email,
            "leads_assigned": len(u_leads),
            "calls_logged": len(u_calls),
            "calls_connected": sum(1 for c in u_calls if c.status in ("answered", "connected")),
            "site_visits": len(u_visits),
            "deals_owned": len(u_deals),
            "booked": u_booked,
            "conversion_rate": round((u_booked / len(u_leads)) * 100, 1) if u_leads else 0.0,
        })
    team_performance.sort(key=lambda r: (-r["booked"], -r["leads_assigned"], -r["calls_logged"]))

    return {
        "filters": {
            "time_range": time_range,
            "staff_id": str(staff_id) if staff_id else None,
            "source": source,
            "primary_source": primary_source,
            "staff_options": [{"id": str(u.id), "name": staff_map[u.id]} for u in staff_rows],
            "source_options": sales_metrics["source_options"],
            "primary_source_options": sales_metrics["primary_source_options"],
        },
        "kpis": {
            "total_leads": sales_metrics["total_leads"],
            "unassigned_leads": sales_metrics["unassigned_leads"],
            "pipeline_stages": sales_metrics["pipeline_stages"],
            "lead_sources": sales_metrics["lead_sources"],
            "active_deals": sum(1 for d in deals_filtered if d.status == "active"),
            "closed_won_deals": sum(1 for d in deals_filtered if d.status == "closed_won"),
            "properties": properties_count,
            "owners": owners_count,
            "calls_logged": sales_metrics["calls_logged"],
            "calls_connected": sales_metrics["calls_connected"],
            "site_visits": len(visits_filtered),
            **wa_metrics,
        },
        "stage_distribution": sales_metrics["stage_distribution"],
        "source_distribution": sales_metrics["source_distribution"],
        "source_quality": sales_metrics["source_quality"],
        "funnel": sales_metrics["funnel"],
        "team_performance": team_performance,
    }


def company_summary_csv(
    db: Session,
    ctx: RequestContext,
    *,
    time_range: str = "this_month",
    staff_id: uuid.UUID | None = None,
    source: str | None = None,
    primary_source: str | None = None,
) -> tuple[bytes, str]:
    import csv
    import io

    data = company_summary(
        db,
        ctx,
        time_range=time_range,
        staff_id=staff_id,
        source=source,
        primary_source=primary_source,
    )
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Section", "Metric / Name", "Count / Value", "Extra"])
    for k, v in data["kpis"].items():
        w.writerow(["KPI", k, v, ""])
    w.writerow([])
    w.writerow(["Stage Distribution", "Stage", "Count", "Percentage"])
    for s in data["stage_distribution"]:
        w.writerow(["Stage", s["stage"], s["count"], f"{s['percentage']}%"])
    w.writerow([])
    w.writerow(["Source Quality", "Source", "Total", "Qualified / Booked / Conv%"])
    for sq in data["source_quality"]:
        w.writerow(["Source", sq["source"], sq["total"], f"{sq['qualified']} qual / {sq['booked']} booked / {sq['conversion_rate']}%"])
    w.writerow([])
    w.writerow(["Team Performance", "Staff", "Leads", "Calls / Visits / Deals / Booked"])
    for t in data["team_performance"]:
        w.writerow(["Team", t["name"], t["leads_assigned"], f"{t['calls_logged']} calls / {t['site_visits']} visits / {t['deals_owned']} deals / {t['booked']} booked"])
    return buf.getvalue().encode("utf-8"), f"company-summary-{time_range}.csv"
