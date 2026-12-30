"""Domain service for Integrations Hub & Lead Portal Webhook Ingestion."""

from __future__ import annotations

import json
import secrets
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.context import RequestContext
from app.core.db import utcnow
from app.core.errors import Forbidden, NotFound, ValidationFailed
from app.modules.audit import service as audit
from app.modules.integrations.adapters import (
    PROVIDER_MAP,
    PROVIDERS,
    PortalSourceAdapter,
    resolve_source_adapter,
)
from app.modules.integrations.models import IntegrationConnection, IntegrationLog
from app.modules.integrations.schemas import IntegrationOut, IntegrationUpdateIn
from app.modules.sales.leads import create_or_match_lead
from app.modules.whatsapp.models import WhatsAppAccount


def _get_or_create_connection(db: Session, tenant_id: uuid.UUID, provider: str) -> IntegrationConnection:
    if provider not in PROVIDER_MAP:
        raise NotFound(f"Unknown integration provider '{provider}'")
    conn = db.scalar(
        select(IntegrationConnection).where(
            IntegrationConnection.tenant_id == tenant_id,
            IntegrationConnection.provider == provider,
        )
    )
    if conn is None:
        conn = IntegrationConnection(
            tenant_id=tenant_id,
            provider=provider,
            status="disconnected",
            is_active=True,
            credentials={},
            webhook_secret=f"lf_wh_{secrets.token_hex(12)}",
        )
        db.add(conn)
        db.flush()
    return conn


def _webhook_url(provider: str, tenant_id: uuid.UUID) -> str:
    base = get_settings().public_api_url.rstrip("/")
    if provider == "whatsapp":
        return f"{base}/api/v1/whatsapp/webhook"
    return f"{base}/api/v1/integrations/webhooks/{provider}/{tenant_id}"


def _serialize(spec_key: str, conn: IntegrationConnection, wa_acc: WhatsAppAccount | None = None) -> IntegrationOut:
    spec = PROVIDER_MAP[spec_key]
    status = conn.status
    has_creds = bool(conn.credentials and any(v for v in conn.credentials.values()))
    if spec_key == "whatsapp" and wa_acc is not None:
        status = "connected" if wa_acc.status == "connected" else "disconnected"
        has_creds = bool(wa_acc.access_token or wa_acc.phone_number_id)
    return IntegrationOut(
        provider=spec.key,
        name=spec.name,
        category=spec.category,
        method=spec.method,
        description=spec.description,
        status=status,
        is_active=conn.is_active,
        webhook_url=_webhook_url(spec.key, conn.tenant_id),
        webhook_secret=wa_acc.webhook_verify_token if (spec_key == "whatsapp" and wa_acc) else conn.webhook_secret,
        has_credentials=has_creds,
        credential_fields=list(spec.credential_fields),
        default_branch_id=conn.default_branch_id,
        default_project_id=conn.default_project_id,
        default_assignee_id=conn.default_assignee_id,
        last_synced_at=conn.last_synced_at,
        leads_captured=conn.leads_captured,
        last_error=conn.last_error,
    )


def list_integrations(db: Session, ctx: RequestContext) -> list[IntegrationOut]:
    tenant_id = ctx.require_tenant()
    existing = {
        c.provider: c
        for c in db.scalars(select(IntegrationConnection).where(IntegrationConnection.tenant_id == tenant_id)).all()
    }
    wa_acc = db.scalar(select(WhatsAppAccount).where(WhatsAppAccount.tenant_id == tenant_id))
    out: list[IntegrationOut] = []
    for spec in PROVIDERS:
        conn = existing.get(spec.key) or _get_or_create_connection(db, tenant_id, spec.key)
        out.append(_serialize(spec.key, conn, wa_acc=wa_acc if spec.key == "whatsapp" else None))
    return out


def update_integration(db: Session, ctx: RequestContext, provider: str, body: IntegrationUpdateIn) -> IntegrationOut:
    tenant_id = ctx.require_tenant()
    conn = _get_or_create_connection(db, tenant_id, provider)
    if body.is_active is not None:
        conn.is_active = body.is_active
    if body.credentials is not None:
        merged = dict(conn.credentials or {})
        for k, v in body.credentials.items():
            if v:
                merged[k] = v.strip()
        conn.credentials = merged
        if any(merged.values()):
            conn.status = "connected"
    if "default_branch_id" in body.model_fields_set:
        conn.default_branch_id = body.default_branch_id
    if "default_project_id" in body.model_fields_set:
        conn.default_project_id = body.default_project_id
    if "default_assignee_id" in body.model_fields_set:
        conn.default_assignee_id = body.default_assignee_id
    if body.regenerate_secret:
        conn.webhook_secret = f"lf_wh_{secrets.token_hex(12)}"
    conn.last_error = None
    db.flush()
    audit.record(db, ctx, "integration.updated", "integration_connection", conn.id, metadata={"provider": provider})
    wa_acc = db.scalar(select(WhatsAppAccount).where(WhatsAppAccount.tenant_id == tenant_id)) if provider == "whatsapp" else None
    return _serialize(provider, conn, wa_acc=wa_acc)


def list_logs(db: Session, ctx: RequestContext, provider: str) -> list[IntegrationLog]:
    tenant_id = ctx.require_tenant()
    if provider not in PROVIDER_MAP:
        raise NotFound(f"Unknown integration provider '{provider}'")
    return list(
        db.scalars(
            select(IntegrationLog)
            .where(IntegrationLog.tenant_id == tenant_id, IntegrationLog.provider == provider)
            .order_by(IntegrationLog.created_at.desc())
            .limit(50)
        ).all()
    )


def test_integration(db: Session, ctx: RequestContext, provider: str) -> dict:
    tenant_id = ctx.require_tenant()
    conn = _get_or_create_connection(db, tenant_id, provider)
    suffix = secrets.token_hex(2).upper()
    phone = f"+9198{secrets.randbelow(90000000) + 10000000}"
    lead, created = create_or_match_lead(
        db,
        tenant_id=tenant_id,
        branch_id=conn.default_branch_id,
        project_id=conn.default_project_id,
        assigned_to_id=conn.default_assignee_id,
        created_by_id=ctx.user_id,
        name=f"Sample {PROVIDER_MAP[provider].name.split(' ')[0]} Lead {suffix}",
        phone=phone,
        source=provider,
        primary_source=provider,
        status="new",
        notes=f"Test lead generated from Integrations Hub ({provider})",
        ctx=ctx,
        on_duplicate="return_existing",
    )
    conn.status = "connected"
    conn.last_synced_at = utcnow()
    conn.last_error = None
    if created:
        conn.leads_captured += 1
    db.add(
        IntegrationLog(
            tenant_id=tenant_id,
            provider=provider,
            direction="test",
            status="success" if created else "duplicate",
            lead_id=lead.id,
            external_id=f"test-{suffix}",
            payload_preview=json.dumps({"name": lead.name, "phone": phone, "source": provider}),
        )
    )
    db.flush()
    return {
        "ok": True,
        "lead_id": lead.id,
        "message": f"Created test lead '{lead.name}' in Leads pipeline.",
    }


def verify_webhook_challenge(
    db: Session,
    *,
    tenant_id: uuid.UUID,
    provider: str,
    mode: str,
    verify_token: str,
    challenge: str,
) -> str:
    conn = _get_or_create_connection(db, tenant_id, provider)
    if mode == "subscribe" and verify_token and verify_token == conn.webhook_secret:
        return challenge
    raise Forbidden("Webhook verification failed")


def receive_webhook(
    db: Session,
    *,
    provider: str,
    tenant_id: uuid.UUID,
    raw_body: bytes,
    signature_header: str | None = None,
    secret_header: str | None = None,
    adapter: PortalSourceAdapter | None = None,
) -> dict:
    if provider not in PROVIDER_MAP:
        raise NotFound(f"Unknown integration provider '{provider}'")
    conn = _get_or_create_connection(db, tenant_id, provider)
    if not conn.is_active:
        raise Forbidden(f"Integration '{provider}' is disabled")

    src_adapter = adapter or resolve_source_adapter(provider)
    src_adapter.verify_webhook(
        conn_secret=conn.webhook_secret,
        credentials=conn.credentials or {},
        raw_body=raw_body,
        signature_header=signature_header,
        secret_header=secret_header,
        is_dev=(get_settings().env == "development"),
    )

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except ValueError:
        raise ValidationFailed("Invalid JSON webhook payload")

    try:
        norm = src_adapter.extract_lead(payload, conn.credentials or {})

        lead, created = create_or_match_lead(
            db,
            tenant_id=tenant_id,
            branch_id=conn.default_branch_id,
            project_id=conn.default_project_id,
            assigned_to_id=conn.default_assignee_id,
            name=norm["name"],
            phone=norm.get("phone"),
            email=norm.get("email"),
            city=norm.get("city"),
            budget=norm.get("budget"),
            source=provider,
            primary_source=provider,
            status="new",
            notes=norm.get("notes"),
            on_duplicate="return_existing",
        )
        conn.status = "connected"
        conn.last_synced_at = utcnow()
        conn.last_error = None
        if created:
            conn.leads_captured += 1
        db.add(
            IntegrationLog(
                tenant_id=tenant_id,
                provider=provider,
                direction="inbound",
                status="success" if created else "duplicate",
                lead_id=lead.id,
                external_id=norm.get("external_id"),
                payload_preview=raw_body.decode("utf-8", errors="ignore")[:500],
            )
        )
        db.flush()
        return {"ok": True, "lead_id": str(lead.id), "created": created}
    except Exception as exc:
        conn.status = "error"
        conn.last_error = str(exc)[:400]
        db.add(
            IntegrationLog(
                tenant_id=tenant_id,
                provider=provider,
                direction="inbound",
                status="failed",
                payload_preview=raw_body.decode("utf-8", errors="ignore")[:500],
                error=str(exc)[:400],
            )
        )
        db.flush()
        raise
