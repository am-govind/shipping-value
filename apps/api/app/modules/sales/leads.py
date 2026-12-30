"""Deep LeadIntake module: single seam for lead creation, deduplication, attribution, and auditing."""

from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import Conflict, ValidationFailed
from app.modules.audit import service as audit
from app.modules.identity.models import Tenant
from app.modules.sales.models import Lead


def attribution_days(db: Session, tenant_id: uuid.UUID) -> int:
    tenant = db.get(Tenant, tenant_id)
    days = int((tenant.settings or {}).get("lead_attribution_days", 60)) if tenant else 60
    return max(1, min(days, 90))


def find_duplicate_lead(
    db: Session,
    tenant_id: uuid.UUID,
    *,
    email: str | None,
    phone: str | None,
) -> Lead | None:
    conditions = []
    if email:
        conditions.append(Lead.email == email)
    if phone:
        conditions.append(Lead.phone == phone)
    if not conditions:
        return None
    return db.scalar(select(Lead).where(Lead.tenant_id == tenant_id, or_(*conditions)))


def create_or_match_lead(
    db: Session,
    *,
    tenant_id: uuid.UUID,
    name: str,
    email: str | None = None,
    phone: str | None = None,
    alt_phone: str | None = None,
    source: str = "direct",
    primary_source: str = "manual",
    status: str = "new",
    priority: str = "low",
    branch_id: uuid.UUID | None = None,
    broker_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    assigned_to_id: uuid.UUID | None = None,
    secondary_staff_id: uuid.UUID | None = None,
    created_by_id: uuid.UUID | None = None,
    city: str | None = None,
    budget: str | None = None,
    listing_type: str | None = None,
    construction_status: str | None = None,
    property_type: str | None = None,
    bhk_config: str | None = None,
    tags: list[str] | None = None,
    is_walk_in: bool = False,
    notes: str | None = None,
    ctx: RequestContext | None = None,
    on_duplicate: str = "conflict",
    attr_days: int | None = None,
) -> tuple[Lead, bool]:
    """Create a lead with deduplication, broker attribution, and audit; or return existing."""
    clean_email = email.lower().strip() if email else None
    clean_phone = phone.strip() if phone else None
    if not clean_email and not clean_phone:
        raise ValidationFailed("A lead needs an email address or phone number for duplicate detection")

    duplicate = find_duplicate_lead(db, tenant_id, email=clean_email, phone=clean_phone)
    if duplicate is not None:
        if on_duplicate == "return_existing":
            return duplicate, False
        raise Conflict("A lead with this email or phone already exists", details={"lead_id": str(duplicate.id)})

    days = attr_days if attr_days is not None else attribution_days(db, tenant_id)
    lead = Lead(
        tenant_id=tenant_id,
        branch_id=branch_id,
        created_by_id=created_by_id,
        name=name,
        email=clean_email,
        phone=clean_phone,
        alt_phone=alt_phone,
        source=source,
        primary_source=primary_source,
        status=status,
        priority=priority,
        broker_id=broker_id,
        project_id=project_id,
        assigned_to_id=assigned_to_id,
        secondary_staff_id=secondary_staff_id,
        city=city,
        budget=budget,
        listing_type=listing_type,
        construction_status=construction_status,
        property_type=property_type,
        bhk_config=bhk_config,
        tags=tags or [],
        is_walk_in=is_walk_in,
        attribution_expires_at=utcnow() + timedelta(days=days) if broker_id else None,
        notes=notes,
    )
    db.add(lead)
    db.flush()
    audit.record(
        db,
        ctx,
        "lead.created",
        "lead",
        lead.id,
        tenant_id=tenant_id,
        metadata={
            "source": lead.source,
            "broker_id": str(lead.broker_id) if lead.broker_id else None,
            "assigned_to_id": str(lead.assigned_to_id) if lead.assigned_to_id else None,
        },
    )
    return lead, True
