"""External Channel Partner (Broker Self-Service) Portal API."""

import uuid
from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.deps import DB, requires
from app.core.errors import Conflict, Forbidden, NotFound
from app.core.features import feature_gate
from app.core.permissions import P
from app.modules.audit import service as audit
from app.modules.sales.models import Broker, BrokerCommission, Lead, Project, SalesUnit
from app.modules.sales.service import _serialize_commissions
from app.modules.sales.schemas import (
    BrokerOut,
    CommissionOut,
    LeadOut,
    PartnerLeadIn,
    PartnerLeadUpdateIn,
    ProjectOut,
    UnitOut,
)

router = APIRouter(
    prefix="/partner",
    tags=["partner portal"],
    dependencies=[feature_gate("partner_portal", "Channel Partner Portal is disabled for this organization")],
)


def _require_partner_broker(db: Session, ctx: RequestContext) -> Broker:
    tenant_id = ctx.require_tenant()
    ctx.forbid_system_admin()
    broker = db.scalar(
        select(Broker).where(
            Broker.tenant_id == tenant_id,
            Broker.user_id == ctx.user_id,
        )
    )
    if broker is None and ctx.email:
        broker = db.scalar(
            select(Broker).where(
                Broker.tenant_id == tenant_id,
                func.lower(Broker.email) == ctx.email.lower(),
                Broker.user_id.is_(None),
            )
        )
        if broker is not None:
            broker.user_id = ctx.user_id
            db.flush()
    if broker is None:
        raise Forbidden("Your account is not linked to a channel partner profile")
    if not broker.is_active:
        raise Forbidden("Your channel partner profile is currently inactive")
    return broker


@router.get("/me", response_model=BrokerOut)
def partner_profile(db: DB, ctx=requires(P.PARTNER_PORTAL)):
    return _require_partner_broker(db, ctx)


@router.get("/projects", response_model=list[ProjectOut])
def partner_projects(db: DB, ctx=requires(P.PARTNER_PORTAL)):
    _require_partner_broker(db, ctx)
    return list(
        db.scalars(
            select(Project)
            .where(Project.tenant_id == ctx.tenant_id, Project.status.notin_(["closed", "cancelled", "archived"]))
            .order_by(Project.created_at.desc())
        ).all()
    )


@router.get("/projects/{project_id}/units", response_model=list[UnitOut])
def partner_available_units(project_id: uuid.UUID, db: DB, ctx=requires(P.PARTNER_PORTAL)):
    _require_partner_broker(db, ctx)
    proj = db.get(Project, project_id)
    if proj is None or proj.tenant_id != ctx.tenant_id:
        raise NotFound("Project not found")
    return list(
        db.scalars(
            select(SalesUnit)
            .where(
                SalesUnit.tenant_id == ctx.tenant_id,
                SalesUnit.project_id == project_id,
                SalesUnit.status == "available",
            )
            .order_by(SalesUnit.unit_number)
        ).all()
    )


@router.get("/leads", response_model=list[LeadOut])
def partner_leads(db: DB, ctx=requires(P.PARTNER_PORTAL)):
    broker = _require_partner_broker(db, ctx)
    return list(
        db.scalars(
            select(Lead)
            .where(Lead.tenant_id == ctx.tenant_id, Lead.broker_id == broker.id)
            .order_by(Lead.created_at.desc())
        ).all()
    )


@router.post("/leads", response_model=LeadOut)
def partner_submit_lead(body: PartnerLeadIn, db: DB, ctx=requires(P.PARTNER_PORTAL)):
    broker = _require_partner_broker(db, ctx)

    clauses = []
    if body.phone:
        clauses.append(Lead.phone == body.phone.strip())
    if body.email:
        clauses.append(Lead.email == body.email.strip().lower())
    if clauses:
        dup = db.scalar(
            select(Lead).where(
                Lead.tenant_id == ctx.tenant_id,
                or_(*clauses),
                Lead.status.notin_(["lost", "closed"]),
            )
        )
        if dup is not None:
            raise Conflict("An active lead with this phone or email already exists in the CRM")

    if body.project_id:
        proj = db.get(Project, body.project_id)
        if proj is None or proj.tenant_id != ctx.tenant_id:
            raise NotFound("Project not found")

    lead = Lead(
        tenant_id=ctx.tenant_id,
        branch_id=broker.branch_id,
        name=body.name.strip(),
        email=body.email.strip().lower() if body.email else None,
        phone=body.phone.strip() if body.phone else None,
        source="broker",
        status="new",
        broker_id=broker.id,
        project_id=body.project_id,
        attribution_expires_at=utcnow() + timedelta(days=90),
        notes=body.notes.strip() if body.notes else None,
        created_by_id=ctx.user_id,
    )
    db.add(lead)
    db.flush()
    audit.record(db, ctx, "partner.lead_submitted", "sales_lead", lead.id, metadata={"broker_id": str(broker.id)})
    return lead


@router.patch("/leads/{lead_id}", response_model=LeadOut)
def partner_update_lead(lead_id: uuid.UUID, body: PartnerLeadUpdateIn, db: DB, ctx=requires(P.PARTNER_PORTAL)):
    broker = _require_partner_broker(db, ctx)
    lead = db.get(Lead, lead_id)
    if lead is None or lead.tenant_id != ctx.tenant_id or lead.broker_id != broker.id:
        raise NotFound("Lead not found")

    fields = body.model_fields_set
    new_phone = body.phone.strip() if body.phone else None if "phone" in fields else lead.phone
    new_email = body.email.strip().lower() if body.email else None if "email" in fields else lead.email

    clauses = []
    if "phone" in fields and new_phone:
        clauses.append(Lead.phone == new_phone)
    if "email" in fields and new_email:
        clauses.append(Lead.email == new_email)
    if clauses:
        dup = db.scalar(
            select(Lead).where(
                Lead.tenant_id == ctx.tenant_id,
                Lead.id != lead.id,
                or_(*clauses),
                Lead.status.notin_(["lost", "closed"]),
            )
        )
        if dup is not None:
            raise Conflict("An active lead with this phone or email already exists in the CRM")

    if "project_id" in fields and body.project_id is not None:
        proj = db.get(Project, body.project_id)
        if proj is None or proj.tenant_id != ctx.tenant_id:
            raise NotFound("Project not found")

    if "name" in fields and body.name is not None:
        lead.name = body.name.strip()
    if "phone" in fields:
        lead.phone = new_phone
    if "email" in fields:
        lead.email = new_email
    if "project_id" in fields:
        lead.project_id = body.project_id
    if "notes" in fields:
        lead.notes = body.notes.strip() if body.notes else None
    lead.updated_by_id = ctx.user_id

    db.flush()
    audit.record(db, ctx, "partner.lead_updated", "sales_lead", lead.id, metadata={"broker_id": str(broker.id)})
    return lead


@router.get("/commissions", response_model=list[CommissionOut])
def partner_commissions(db: DB, ctx=requires(P.PARTNER_PORTAL)):
    broker = _require_partner_broker(db, ctx)
    rows = list(
        db.scalars(
            select(BrokerCommission)
            .where(BrokerCommission.tenant_id == ctx.tenant_id, BrokerCommission.broker_id == broker.id)
            .order_by(BrokerCommission.created_at.desc())
        ).all()
    )
    return _serialize_commissions(db, rows)
