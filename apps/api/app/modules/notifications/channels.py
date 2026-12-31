"""Delivery channel adapters. In-app notifications are always stored; other channels are optional."""

import logging
from typing import Protocol

import httpx

from app.core.config import get_settings

log = logging.getLogger("landcrm.notifications")

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


class PushChannel(Protocol):
    def send(self, tokens: list[str], *, title: str, body: str | None, data: dict) -> None: ...


class EmailChannel(Protocol):
    def send(
        self,
        to: str,
        *,
        subject: str,
        body: str,
        html: str | None = None,
        idempotency_key: str | None = None,
        provider: str | None = None,
    ) -> None: ...


class ExpoPushChannel:
    def send(self, tokens: list[str], *, title: str, body: str | None, data: dict) -> None:
        if not tokens:
            return
        messages = [{"to": t, "title": title, "body": body or "", "data": data, "sound": "default"} for t in tokens]
        for i in range(0, len(messages), 100):
            try:
                httpx.post(EXPO_PUSH_URL, json=messages[i : i + 100], timeout=10)
            except httpx.HTTPError:
                log.exception("Expo push delivery failed")


class LogEmailChannel:
    """Optional log-only adapter for local development."""

    def send(
        self,
        to: str,
        *,
        subject: str,
        body: str,
        html: str | None = None,
        idempotency_key: str | None = None,
        provider: str | None = None,
    ) -> None:
        log.info("email to=%s subject=%s", to, subject)


def resend_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.resend_api_key
        and settings.resend_api_key.get_secret_value().strip()
        and settings.resend_from_email
        and settings.resend_from_email.strip()
    )


def brevo_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.brevo_api_key
        and settings.brevo_api_key.get_secret_value().strip()
        and settings.brevo_from_email
        and settings.brevo_from_email.strip()
    )


def email_configured(provider: str | None = None) -> bool:
    if provider == "resend":
        return resend_configured()
    if provider == "brevo":
        return brevo_configured()
    settings = get_settings()
    if settings.email_provider == "resend":
        return resend_configured()
    if settings.email_provider == "brevo":
        return brevo_configured()
    return resend_configured() or brevo_configured()


class ResendEmailChannel:
    """Email delivery through Resend's transactional email API."""

    def send(
        self,
        to: str,
        *,
        subject: str,
        body: str,
        html: str | None = None,
        idempotency_key: str | None = None,
        provider: str | None = None,
    ) -> None:
        settings = get_settings()
        if not resend_configured():
            raise RuntimeError("Resend email is not configured")
        assert settings.resend_api_key is not None and settings.resend_from_email is not None
        payload: dict[str, object] = {
            "from": settings.resend_from_email.strip(),
            "to": [to],
            "subject": subject,
            "text": body,
        }
        if html:
            payload["html"] = html
        headers = {
            "Authorization": f"Bearer {settings.resend_api_key.get_secret_value().strip()}",
            "Content-Type": "application/json",
        }
        if idempotency_key:
            headers["Idempotency-Key"] = f"landforge-job-{idempotency_key}"
        response = httpx.post("https://api.resend.com/emails", headers=headers, json=payload, timeout=20)
        if response.is_error:
            # Avoid putting provider response bodies or credentials in job logs.
            raise RuntimeError(f"Resend rejected email (HTTP {response.status_code})")


class BrevoEmailChannel:
    """Email delivery through Brevo's transactional email API."""

    def send(
        self,
        to: str,
        *,
        subject: str,
        body: str,
        html: str | None = None,
        idempotency_key: str | None = None,
        provider: str | None = None,
    ) -> None:
        settings = get_settings()
        if not brevo_configured():
            raise RuntimeError("Brevo email is not configured")
        assert settings.brevo_api_key is not None and settings.brevo_from_email is not None
        sender = settings.brevo_from_email.strip()
        if "<" in sender and sender.endswith(">"):
            sender_name, sender_email = sender.rsplit("<", 1)
            sender_email = sender_email[:-1].strip()
            sender_name = sender_name.strip().strip('"')
        else:
            sender_name, sender_email = "", sender
        payload = {
            "sender": {"email": sender_email},
            "to": [{"email": to}],
            "subject": subject,
            "textContent": body,
        }
        if sender_name:
            payload["sender"]["name"] = sender_name
        if html:
            payload["htmlContent"] = html
        if idempotency_key:
            payload["headers"] = {"X-Mailin-custom": f"landforge-job-{idempotency_key}"}
        headers = {"api-key": settings.brevo_api_key.get_secret_value(), "accept": "application/json"}
        response = httpx.post("https://api.brevo.com/v3/smtp/email", headers=headers, json=payload, timeout=20)
        if response.is_error:
            # Avoid putting provider response bodies or credentials in job logs.
            raise RuntimeError(f"Brevo rejected email (HTTP {response.status_code})")


class RoutingEmailChannel:
    """Routes outbound email to Resend or Brevo based on explicit provider or configuration."""

    def __init__(self) -> None:
        self._resend = ResendEmailChannel()
        self._brevo = BrevoEmailChannel()

    def send(
        self,
        to: str,
        *,
        subject: str,
        body: str,
        html: str | None = None,
        idempotency_key: str | None = None,
        provider: str | None = None,
    ) -> None:
        selected = provider or get_settings().email_provider
        if selected == "resend":
            self._resend.send(to, subject=subject, body=body, html=html, idempotency_key=idempotency_key)
            return
        if selected == "brevo":
            self._brevo.send(to, subject=subject, body=body, html=html, idempotency_key=idempotency_key)
            return
        if resend_configured():
            self._resend.send(to, subject=subject, body=body, html=html, idempotency_key=idempotency_key)
            return
        self._brevo.send(to, subject=subject, body=body, html=html, idempotency_key=idempotency_key)


push_channel: PushChannel = ExpoPushChannel()
email_channel: EmailChannel = RoutingEmailChannel()
