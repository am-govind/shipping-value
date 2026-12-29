import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.orm import selectinload

from app.core.deps import DB, requires
from app.core.pagination import Page, PageParams, paginate
from app.core.permissions import P
from app.core.tenancy import get_scoped, scoped
from app.modules.owners import service
from app.modules.owners.models import Owner, OwnerContact
from app.modules.owners.schemas import ContactIn, ContactOut, OwnerCreate, OwnerOut, OwnerUpdate, OwnerVerify

router = APIRouter(prefix="/owners", tags=["owners"])


@router.get("", response_model=Page[OwnerOut])
def list_owners(
    db: DB,
    q: str | None = None,
    verification_status: str | None = None,
    readiness: str | None = None,
    page: PageParams = Depends(),
    ctx=requires(P.OWNER_READ),
):
    stmt = scoped(Owner, ctx).options(selectinload(Owner.contacts))
    if q:
        like = f"%{q}%"
        stmt = stmt.where(
            or_(
                Owner.full_name.ilike(like),
                Owner.local_name.ilike(like),
                Owner.code.ilike(like),
                Owner.id.in_(select(OwnerContact.owner_id).where(OwnerContact.value.ilike(like))),
            )
        )
    if verification_status:
        stmt = stmt.where(Owner.verification_status == verification_status)
    if readiness:
        stmt = stmt.where(Owner.readiness == readiness)
    items, total = paginate(db, stmt.order_by(Owner.full_name), page)
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset}


@router.post("", response_model=OwnerOut, status_code=201)
def create_owner(body: OwnerCreate, db: DB, ctx=requires(P.OWNER_WRITE)):
    return service.create_owner(db, ctx, body)


@router.get("/{owner_id}", response_model=OwnerOut)
def get_owner(owner_id: uuid.UUID, db: DB, ctx=requires(P.OWNER_READ)):
    return get_scoped(db, Owner, owner_id, ctx)


@router.patch("/{owner_id}", response_model=OwnerOut)
def update_owner(owner_id: uuid.UUID, body: OwnerUpdate, db: DB, ctx=requires(P.OWNER_WRITE)):
    return service.update_owner(db, ctx, owner_id, body)


@router.post("/{owner_id}/verification", response_model=OwnerOut)
def verify_owner(owner_id: uuid.UUID, body: OwnerVerify, db: DB, ctx=requires(P.OWNER_VERIFY)):
    return service.verify_owner(db, ctx, owner_id, body)


@router.post("/{owner_id}/contacts", response_model=ContactOut, status_code=201)
def add_contact(owner_id: uuid.UUID, body: ContactIn, db: DB, ctx=requires(P.OWNER_WRITE)):
    return service.add_contact(db, ctx, owner_id, body)


@router.delete("/{owner_id}/contacts/{contact_id}", status_code=204)
def remove_contact(owner_id: uuid.UUID, contact_id: uuid.UUID, db: DB, ctx=requires(P.OWNER_WRITE)):
    service.remove_contact(db, ctx, owner_id, contact_id)
