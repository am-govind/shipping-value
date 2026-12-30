"""WhatsAppGateway seam with MetaCloudAdapter (prod) and SimulatedWhatsAppAdapter (local/test)."""

from __future__ import annotations

import hashlib
import hmac
import uuid
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.modules.whatsapp.models import WhatsAppAccount

META_GRAPH_BASE = "https://graph.facebook.com/v21.0"


@dataclass
class GatewaySendResult:
    ok: bool
    meta_message_id: str | None = None
    error: str | None = None
    simulated: bool = False


class WhatsAppGateway(Protocol):
    """Port for outbound WhatsApp Cloud API operations."""

    def send_text(self, *, to_phone: str, body: str) -> GatewaySendResult: ...

    def send_template(
        self,
        *,
        to_phone: str,
        template_name: str,
        language: str,
        variables: list[str] | None = None,
    ) -> GatewaySendResult: ...

    def fetch_templates(self) -> list[dict]: ...

    def submit_template(self, *, payload: dict) -> tuple[bool, str | None, str | None]: ...


class SimulatedWhatsAppAdapter:
    """In-memory/local adapter used in development and tests without Meta HTTP calls."""

    def send_text(self, *, to_phone: str, body: str) -> GatewaySendResult:
        return GatewaySendResult(ok=True, meta_message_id=f"wamid.sim.{uuid.uuid4().hex[:16]}", simulated=True)

    def send_template(
        self,
        *,
        to_phone: str,
        template_name: str,
        language: str,
        variables: list[str] | None = None,
    ) -> GatewaySendResult:
        return GatewaySendResult(ok=True, meta_message_id=f"wamid.sim.{uuid.uuid4().hex[:16]}", simulated=True)

    def fetch_templates(self) -> list[dict]:
        return []

    def submit_template(self, *, payload: dict) -> tuple[bool, str | None, str | None]:
        return True, f"meta_tpl_{uuid.uuid4().hex[:12]}", None


class MetaCloudAdapter:
    """Production adapter targeting Meta WhatsApp Cloud API v21.0."""

    def __init__(self, *, phone_number_id: str | None, waba_id: str | None, access_token: str) -> None:
        self.phone_number_id = phone_number_id
        self.waba_id = waba_id
        self.access_token = access_token

    def send_text(self, *, to_phone: str, body: str) -> GatewaySendResult:
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to_phone.lstrip("+"),
            "type": "text",
            "text": {"preview_url": False, "body": body},
        }
        return self._post_message(payload)

    def send_template(
        self,
        *,
        to_phone: str,
        template_name: str,
        language: str,
        variables: list[str] | None = None,
    ) -> GatewaySendResult:
        components = []
        if variables:
            components.append({
                "type": "body",
                "parameters": [{"type": "text", "text": str(v)} for v in variables],
            })
        payload = {
            "messaging_product": "whatsapp",
            "to": to_phone.lstrip("+"),
            "type": "template",
            "template": {
                "name": template_name,
                "language": {"code": language},
                **({"components": components} if components else {}),
            },
        }
        return self._post_message(payload)

    def fetch_templates(self) -> list[dict]:
        if not self.waba_id:
            return []
        url = f"{META_GRAPH_BASE}/{self.waba_id}/message_templates"
        try:
            with httpx.Client(timeout=10.0) as client:
                res = client.get(url, params={"limit": 100}, headers={"Authorization": f"Bearer {self.access_token}"})
                if res.status_code >= 400:
                    return []
                return list(res.json().get("data") or [])
        except httpx.HTTPError:
            return []

    def submit_template(self, *, payload: dict) -> tuple[bool, str | None, str | None]:
        if not self.waba_id:
            return False, None, "Meta WABA ID is not configured"
        url = f"{META_GRAPH_BASE}/{self.waba_id}/message_templates"
        try:
            with httpx.Client(timeout=10.0) as client:
                res = client.post(url, json=payload, headers={"Authorization": f"Bearer {self.access_token}"})
                data = res.json()
                if res.status_code >= 400:
                    err = (data.get("error") or {}).get("message") or res.text
                    return False, None, str(err)[:500]
                return True, str(data.get("id") or ""), None
        except httpx.HTTPError as exc:
            return False, None, str(exc)[:500]

    def _post_message(self, payload: dict) -> GatewaySendResult:
        if not self.phone_number_id:
            return GatewaySendResult(ok=False, error="Phone Number ID is not configured")
        url = f"{META_GRAPH_BASE}/{self.phone_number_id}/messages"
        try:
            with httpx.Client(timeout=10.0) as client:
                res = client.post(url, json=payload, headers={"Authorization": f"Bearer {self.access_token}"})
                data = res.json()
                if res.status_code >= 400:
                    err = (data.get("error") or {}).get("message") or res.text
                    return GatewaySendResult(ok=False, error=str(err)[:500])
                messages = data.get("messages") or []
                msg_id = messages[0].get("id") if messages else None
                return GatewaySendResult(ok=True, meta_message_id=msg_id)
        except httpx.HTTPError as exc:
            return GatewaySendResult(ok=False, error=str(exc)[:500])


def resolve_gateway(acc: WhatsAppAccount) -> WhatsAppGateway:
    """Select MetaCloudAdapter when live credentials are configured, else SimulatedWhatsAppAdapter."""
    token = acc.access_token
    if not token or token.startswith(("demo:", "test:")) or token == "local" or (not acc.phone_number_id and not acc.waba_id):
        return SimulatedWhatsAppAdapter()
    return MetaCloudAdapter(phone_number_id=acc.phone_number_id, waba_id=acc.waba_id, access_token=token)


def verify_webhook_signature(app_secret: str | None, raw_body: bytes, signature_header: str | None) -> bool:
    """Validate X-Hub-Signature-256 against the configured Meta App Secret."""
    if not app_secret:
        return True
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(app_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header)
