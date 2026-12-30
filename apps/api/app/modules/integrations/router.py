"""FastAPI router for Integrations Hub & Lead Portal Webhooks."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Query, Request, Response

from app.core.deps import DB, requires
from app.core.errors import Forbidden
from app.core.permissions import P
from app.modules.integrations import service
from app.modules.integrations.schemas import (
    IntegrationLogOut,
    IntegrationOut,
    IntegrationTestOut,
    IntegrationUpdateIn,
)

router = APIRouter(prefix="/integrations", tags=["integrations"])


@router.get("", response_model=list[IntegrationOut])
def list_integrations(db: DB, ctx=requires(P.SALES_READ)):
    return service.list_integrations(db, ctx)


@router.put("/{provider}", response_model=IntegrationOut)
def update_integration(provider: str, body: IntegrationUpdateIn, db: DB, ctx=requires(P.SALES_APPROVE)):
    return service.update_integration(db, ctx, provider, body)


@router.post("/{provider}/test", response_model=IntegrationTestOut)
def test_integration(provider: str, db: DB, ctx=requires(P.SALES_WRITE)):
    return service.test_integration(db, ctx, provider)


@router.get("/{provider}/logs", response_model=list[IntegrationLogOut])
def list_logs(provider: str, db: DB, ctx=requires(P.SALES_READ)):
    return service.list_logs(db, ctx, provider)


@router.get("/webhooks/meta_ads/{tenant_id}", include_in_schema=False)
def verify_meta_lead_webhook(
    tenant_id: uuid.UUID,
    db: DB,
    hub_mode: str = Query(default="", alias="hub.mode"),
    hub_verify_token: str = Query(default="", alias="hub.verify_token"),
    hub_challenge: str = Query(default="", alias="hub.challenge"),
):
    challenge = service.verify_webhook_challenge(
        db,
        tenant_id=tenant_id,
        provider="meta_ads",
        mode=hub_mode,
        verify_token=hub_verify_token,
        challenge=hub_challenge,
    )
    return Response(content=challenge, media_type="text/plain")


@router.post("/webhooks/{provider}/{tenant_id}", include_in_schema=False)
async def receive_portal_webhook(provider: str, tenant_id: uuid.UUID, request: Request, db: DB) -> dict:
    raw = await request.body()
    return service.receive_webhook(
        db,
        provider=provider,
        tenant_id=tenant_id,
        raw_body=raw,
        signature_header=request.headers.get("X-Hub-Signature-256"),
        secret_header=request.headers.get("X-Webhook-Secret"),
    )
