"""Provider catalog and payload normalizers for Meta Lead Ads and Indian real-estate portals."""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass
from typing import Any

import httpx

META_GRAPH_BASE = "https://graph.facebook.com/v21.0"


@dataclass(frozen=True)
class ProviderSpec:
    key: str
    name: str
    category: str
    method: str
    description: str
    credential_fields: tuple[dict[str, str], ...]


PROVIDERS: tuple[ProviderSpec, ...] = (
    ProviderSpec(
        key="meta_ads",
        name="Meta (Facebook & Instagram Lead Ads)",
        category="Paid Ads",
        method="Webhook (leadgen) + Graph API",
        description="Auto-captures instant form leads from Facebook & Instagram Lead Ads into your CRM.",
        credential_fields=(
            {"key": "page_id", "label": "Facebook Page ID", "type": "text", "placeholder": "1029384756"},
            {"key": "form_id", "label": "Lead Form ID (optional)", "type": "text", "placeholder": "All page forms"},
            {"key": "access_token", "label": "Page / System User Token", "type": "password", "placeholder": "EAAG..."},
            {"key": "app_secret", "label": "Meta App Secret", "type": "password", "placeholder": "HMAC verification"},
        ),
    ),
    ProviderSpec(
        key="whatsapp",
        name="WhatsApp Business",
        category="Messaging",
        method="Meta Cloud API v21.0",
        description="1:1 WhatsApp inbox, approved templates, broadcasts, and automated lead-capture chatflows.",
        credential_fields=(),
    ),
    ProviderSpec(
        key="housing",
        name="Housing.com",
        category="Property Portal",
        method="Push Webhook",
        description="Real-time buyer & plot enquiries pushed from Housing.com developer/broker listings.",
        credential_fields=(
            {"key": "account_id", "label": "Housing Profile / Project ID", "type": "text", "placeholder": "HSG-1029"},
            {"key": "api_key", "label": "Housing API Key (optional)", "type": "password", "placeholder": "hsg_live_..."},
        ),
    ),
    ProviderSpec(
        key="99acres",
        name="99acres",
        category="Property Portal",
        method="Push Webhook + Pull API",
        description="Captures 99acres listing enquiries via real-time webhook push or scheduled API sync.",
        credential_fields=(
            {"key": "username", "label": "99acres Username", "type": "text", "placeholder": "builder@company.com"},
            {"key": "api_key", "label": "99acres API Key", "type": "password", "placeholder": "99a_..."},
        ),
    ),
    ProviderSpec(
        key="magicbricks",
        name="MagicBricks",
        category="Property Portal",
        method="Push Webhook + Pull API",
        description="Syncs MagicBricks buyer enquiries and project call-leads directly into the Leads pipeline.",
        credential_fields=(
            {"key": "account_id", "label": "MagicBricks Account ID", "type": "text", "placeholder": "MB-8841"},
            {"key": "api_key", "label": "MagicBricks API Key", "type": "password", "placeholder": "mb_..."},
        ),
    ),
    ProviderSpec(
        key="addressbox",
        name="AddressBox",
        category="Property Portal",
        method="Push Webhook",
        description="Receives verified buyer leads and site-visit requests from AddressBox campaigns.",
        credential_fields=(
            {"key": "account_id", "label": "AddressBox Workspace ID", "type": "text", "placeholder": "ABX-402"},
            {"key": "api_key", "label": "AddressBox API Token", "type": "password", "placeholder": "abx_..."},
        ),
    ),
    ProviderSpec(
        key="olx",
        name="OLX",
        category="Classifieds",
        method="Push Webhook / Partner Feed",
        description="Imports property & land buyer enquiries from OLX India classifieds.",
        credential_fields=(
            {"key": "account_id", "label": "OLX Seller / Dealer ID", "type": "text", "placeholder": "OLX-9921"},
            {"key": "api_key", "label": "OLX Partner Token", "type": "password", "placeholder": "olx_..."},
        ),
    ),
)

PROVIDER_MAP: dict[str, ProviderSpec] = {p.key: p for p in PROVIDERS}


def verify_hmac_sha256(secret: str, raw_body: bytes, signature_header: str | None) -> bool:
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header)


def _pick(data: dict[str, Any], *keys: str) -> str | None:
    for k in keys:
        val = data.get(k)
        if val is not None and str(val).strip():
            return str(val).strip()
    return None


def normalize_portal_payload(provider: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Normalize Housing.com, 99acres, MagicBricks, AddressBox, and OLX payloads into LeadIntake fields."""
    row = payload.get("lead") if isinstance(payload.get("lead"), dict) else payload
    name = _pick(row, "name", "full_name", "buyer_name", "customer_name", "sender_name", "userName") or f"{provider.title()} Lead"
    phone = _pick(row, "phone", "mobile", "phone_number", "mobile_number", "contact", "sender_mobile", "userPhone")
    email = _pick(row, "email", "email_id", "buyer_email", "sender_email", "userEmail")
    city = _pick(row, "city", "location", "locality")
    budget = _pick(row, "budget", "price_range", "max_budget")
    project_name = _pick(row, "project_name", "project", "property_name", "listing_title", "ad_title")
    external_id = _pick(row, "lead_id", "id", "enquiry_id", "response_id", "leadgen_id")
    message = _pick(row, "message", "notes", "comments", "query", "description")

    note_parts = [p for p in [f"Project: {project_name}" if project_name else None, message] if p]
    return {
        "name": name[:200],
        "phone": phone[:40] if phone else None,
        "email": email[:320] if email else None,
        "city": city[:120] if city else None,
        "budget": budget[:120] if budget else None,
        "notes": " | ".join(note_parts)[:1000] if note_parts else None,
        "external_id": external_id,
    }


def extract_meta_lead_payload(
    payload: dict[str, Any],
    access_token: str | None,
    graph_fetcher: Any | None = None,
) -> dict[str, Any]:
    """Extract Meta Lead Ads fields either from Graph API (leadgen_id) or inline payload."""
    leadgen_id: str | None = None
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            val = change.get("value") or {}
            if val.get("leadgen_id"):
                leadgen_id = str(val["leadgen_id"])
                break

    if leadgen_id and access_token and not access_token.startswith(("demo:", "test:")):
        data: dict[str, Any] | None = None
        if graph_fetcher is not None:
            data = graph_fetcher(leadgen_id, access_token)
        else:
            try:
                with httpx.Client(timeout=10.0) as client:
                    res = client.get(
                        f"{META_GRAPH_BASE}/{leadgen_id}",
                        params={"fields": "id,created_time,field_data,ad_name,form_id"},
                        headers={"Authorization": f"Bearer {access_token}"},
                    )
                    if res.status_code < 400:
                        data = res.json()
            except httpx.HTTPError:
                data = None
        if data:
            fields: dict[str, str] = {}
            for item in data.get("field_data") or []:
                k = str(item.get("name") or "").lower()
                vals = item.get("values") or []
                if k and vals:
                    fields[k] = str(vals[0])
            return {
                "name": fields.get("full_name") or fields.get("name") or "Meta Ad Lead",
                "phone": fields.get("phone_number") or fields.get("phone"),
                "email": fields.get("email"),
                "city": fields.get("city"),
                "budget": fields.get("budget"),
                "notes": f"Meta Lead Ads (Form {data.get('form_id') or ''}, Ad {data.get('ad_name') or ''})".strip(),
                "external_id": leadgen_id,
            }

    norm = normalize_portal_payload("meta_ads", payload)
    if leadgen_id and not norm.get("external_id"):
        norm["external_id"] = leadgen_id
    return norm


class PortalSourceAdapter:
    """Seam for verifying and normalizing inbound leads from ad/portal sources."""

    def verify_webhook(
        self,
        *,
        conn_secret: str,
        credentials: dict[str, Any],
        raw_body: bytes,
        signature_header: str | None,
        secret_header: str | None,
        is_dev: bool,
    ) -> None:
        raise NotImplementedError

    def extract_lead(self, payload: dict[str, Any], credentials: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError


class MetaLeadAdsAdapter(PortalSourceAdapter):
    def __init__(self, graph_fetcher: Any | None = None) -> None:
        self.graph_fetcher = graph_fetcher

    def verify_webhook(
        self,
        *,
        conn_secret: str,
        credentials: dict[str, Any],
        raw_body: bytes,
        signature_header: str | None,
        secret_header: str | None,
        is_dev: bool,
    ) -> None:
        from app.core.errors import Forbidden

        app_secret = (credentials or {}).get("app_secret")
        if app_secret:
            if not verify_hmac_sha256(str(app_secret), raw_body, signature_header):
                raise Forbidden("Invalid X-Hub-Signature-256")
        elif not is_dev:
            raise Forbidden("Meta App Secret is required in production")

    def extract_lead(self, payload: dict[str, Any], credentials: dict[str, Any]) -> dict[str, Any]:
        return extract_meta_lead_payload(payload, (credentials or {}).get("access_token"), graph_fetcher=self.graph_fetcher)


class PortalWebhookAdapter(PortalSourceAdapter):
    def __init__(self, provider: str) -> None:
        self.provider = provider

    def verify_webhook(
        self,
        *,
        conn_secret: str,
        credentials: dict[str, Any],
        raw_body: bytes,
        signature_header: str | None,
        secret_header: str | None,
        is_dev: bool,
    ) -> None:
        from app.core.errors import Forbidden

        if secret_header != conn_secret:
            if not is_dev or secret_header is not None:
                raise Forbidden("Invalid X-Webhook-Secret")

    def extract_lead(self, payload: dict[str, Any], credentials: dict[str, Any]) -> dict[str, Any]:
        return normalize_portal_payload(self.provider, payload)


def resolve_source_adapter(provider: str, graph_fetcher: Any | None = None) -> PortalSourceAdapter:
    if provider == "meta_ads":
        return MetaLeadAdsAdapter(graph_fetcher=graph_fetcher)
    return PortalWebhookAdapter(provider)
