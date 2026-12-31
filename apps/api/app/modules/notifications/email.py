"""Email queue helpers and small transactional email templates."""

import html
import uuid
from urllib.parse import urlencode

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.jobs import enqueue
from app.modules.notifications.channels import email_configured as _channels_email_configured
from app.modules.notifications.channels import resend_configured


def email_configured(provider: str | None = None) -> bool:
    return _channels_email_configured(provider)


def queue_email(
    session: Session,
    *,
    tenant_id: uuid.UUID,
    to: str,
    subject: str,
    text: str,
    html_body: str,
    provider: str | None = None,
) -> bool:
    if not email_configured(provider):
        return False
    payload: dict[str, str] = {
        "to": to, "subject": subject, "text": text, "html": html_body,
    }
    if provider:
        payload["provider"] = provider
    enqueue(session, "notifications.send_email", payload, tenant_id=tenant_id)
    return True


def queue_invitation_email(session: Session, invitation, tenant_name: str) -> bool:
    settings = get_settings()
    sign_in_url = f"{settings.web_app_url.rstrip('/')}/?" + urlencode({"login_hint": invitation.email})
    safe_tenant = html.escape(tenant_name)
    safe_email = html.escape(invitation.email)
    safe_url = html.escape(sign_in_url, quote=True)
    roles = ", ".join(invitation.role_keys)
    subject = f"You’re invited to join {tenant_name} on LandForge"
    text = (
        f"You’ve been invited to join {tenant_name} on LandForge with the role(s): {roles}.\n\n"
        f"Sign in with {invitation.email} to accept: {sign_in_url}"
    )
    body = (
        f"<p>You’ve been invited to join <strong>{safe_tenant}</strong> on LandForge.</p>"
        f"<p>Role(s): {html.escape(roles)}</p><p>Sign in with {safe_email} to accept:</p>"
        f'<p><a href="{safe_url}">Open LandForge</a></p>'
    )
    # Prefer Resend for the initial joining/invitation email whenever configured.
    provider = "resend" if resend_configured() else None
    return queue_email(
        session, tenant_id=invitation.tenant_id, to=invitation.email,
        subject=subject, text=text, html_body=body, provider=provider,
    )
