"""Deep domain module for owner records, verification, and contacts."""

import uuid

from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import NotFound
from app.core.sequences import take
from app.core.tenancy import get_scoped
from app.modules.audit import service as audit
from app.modules.owners.models import Owner, OwnerContact
from app.modules.owners.schemas import ContactIn, OwnerCreate, OwnerUpdate, OwnerVerify


def create_owner(session: Session, ctx: RequestContext, body: OwnerCreate) -> Owner:
    tenant_id = ctx.require_tenant()
    data = body.model_dump(exclude={"contacts"})
    owner = Owner(tenant_id=tenant_id, code=take(session, tenant_id, "owner"), created_by_id=ctx.user_id, **data)
    owner.contacts = [OwnerContact(**c.model_dump()) for c in body.contacts]
    session.add(owner)
    session.flush()
    audit.record(session, ctx, "owner.created", "owner", owner.id, changes=audit.snapshot(owner))
    return owner


def update_owner(session: Session, ctx: RequestContext, owner_id: uuid.UUID, body: OwnerUpdate) -> Owner:
    owner = get_scoped(session, Owner, owner_id, ctx)
    before = audit.snapshot(owner)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(owner, k, v)
    session.flush()
    audit.record_update(session, ctx, "owner", owner, before)
    return owner


def verify_owner(session: Session, ctx: RequestContext, owner_id: uuid.UUID, body: OwnerVerify) -> Owner:
    owner = get_scoped(session, Owner, owner_id, ctx)
    before = owner.verification_status
    owner.verification_status = body.status
    owner.verification_note = body.note
    owner.verified_by_id = ctx.user_id if body.status in ("verified", "rejected") else None
    owner.verified_at = utcnow() if body.status in ("verified", "rejected") else None
    audit.record(
        session,
        ctx,
        "owner.verification_changed",
        "owner",
        owner.id,
        changes={"verification_status": {"from": before, "to": body.status}},
        metadata={"note": body.note},
    )
    return owner


def add_contact(session: Session, ctx: RequestContext, owner_id: uuid.UUID, body: ContactIn) -> OwnerContact:
    owner = get_scoped(session, Owner, owner_id, ctx)
    if body.is_primary:
        for c in owner.contacts:
            if c.kind == body.kind:
                c.is_primary = False
    contact = OwnerContact(owner_id=owner.id, **body.model_dump())
    session.add(contact)
    session.flush()
    audit.record(session, ctx, "owner.contact_added", "owner", owner.id, metadata=body.model_dump())
    return contact


def remove_contact(session: Session, ctx: RequestContext, owner_id: uuid.UUID, contact_id: uuid.UUID) -> None:
    owner = get_scoped(session, Owner, owner_id, ctx)
    contact = next((c for c in owner.contacts if c.id == contact_id), None)
    if contact is None:
        raise NotFound("Contact not found")
    audit.record(
        session,
        ctx,
        "owner.contact_removed",
        "owner",
        owner.id,
        metadata={"kind": contact.kind, "value": contact.value},
    )
    session.delete(contact)
