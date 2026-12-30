"""Tenant-level feature flags stored in Tenant.settings['features']."""

from __future__ import annotations

import uuid

from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.context import RequestContext
from app.core.deps import get_db, get_tenant_ctx
from app.core.errors import Forbidden
from app.modules.identity.models import Tenant

DEFAULT_FEATURES: dict[str, bool] = {
    "messaging": True,
    "custom_workflows": True,
    "partner_portal": True,
    "project_sales": True,
    "pdf_exports": True,
    "deal_scoring": True,
    "gis_maps": True,
    "field_operations": True,
    "whatsapp_automation": True,
}

ALLOWED_FEATURE_KEYS = frozenset(DEFAULT_FEATURES.keys())


def resolve_features(settings: dict | None) -> dict[str, bool]:
    features = dict(DEFAULT_FEATURES)
    raw = (settings or {}).get("features")
    if isinstance(raw, dict):
        for key in ALLOWED_FEATURE_KEYS:
            if key in raw:
                features[key] = bool(raw[key])
    return features


def is_feature_enabled(db: Session, tenant_id: uuid.UUID, key: str) -> bool:
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        return False
    return resolve_features(tenant.settings).get(key, False)


def require_feature(db: Session, tenant_id: uuid.UUID, key: str, message: str | None = None) -> None:
    if not is_feature_enabled(db, tenant_id, key):
        raise Forbidden(message or f"Feature '{key}' is disabled for this organization")


def feature_gate(key: str, message: str | None = None):
    """FastAPI router/endpoint dependency enforcing a tenant feature flag."""

    def _dep(
        db: Session = Depends(get_db),
        ctx: RequestContext = Depends(get_tenant_ctx),
    ) -> None:
        require_feature(db, ctx.require_tenant(), key, message)

    return Depends(_dep)
