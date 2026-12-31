"""Unit tests for Resend + Brevo transactional email routing and invitation emails."""

import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import uuid

import httpx

from app.core.config import get_settings
from app.modules.notifications import channels, email as email_mod


def _clear_email_env() -> None:
    for key in (
        "RESEND_API_KEY",
        "RESEND_FROM_EMAIL",
        "BREVO_API_KEY",
        "BREVO_FROM_EMAIL",
        "EMAIL_PROVIDER",
    ):
        os.environ.pop(key, None)
    get_settings.cache_clear()


class EmailChannelTests(unittest.TestCase):
    def setUp(self) -> None:
        self._env_snapshot = os.environ.copy()
        _clear_email_env()

    def tearDown(self) -> None:
        os.environ.clear()
        os.environ.update(self._env_snapshot)
        get_settings.cache_clear()

    def test_resend_channel_sends_expected_payload(self) -> None:
        os.environ["RESEND_API_KEY"] = "re_test_123"
        os.environ["RESEND_FROM_EMAIL"] = "LandForge <noreply@landforge.example>"
        get_settings.cache_clear()

        captured: dict = {}

        def fake_post(url: str, *, headers: dict, json: dict, timeout: int) -> httpx.Response:
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            captured["timeout"] = timeout
            return httpx.Response(200, json={"id": "email_123"})

        with patch.object(httpx, "post", side_effect=fake_post):
            channels.ResendEmailChannel().send(
                "user@example.com",
                subject="Welcome",
                body="Plain text",
                html="<p>HTML</p>",
                idempotency_key="job-42",
            )

        self.assertEqual(captured["url"], "https://api.resend.com/emails")
        self.assertEqual(captured["headers"]["Authorization"], "Bearer re_test_123")
        self.assertEqual(captured["headers"]["Idempotency-Key"], "landforge-job-job-42")
        self.assertEqual(
            captured["json"],
            {
                "from": "LandForge <noreply@landforge.example>",
                "to": ["user@example.com"],
                "subject": "Welcome",
                "text": "Plain text",
                "html": "<p>HTML</p>",
            },
        )

    def test_routing_channel_prefers_resend_and_respects_explicit_provider(self) -> None:
        os.environ["RESEND_API_KEY"] = "re_test_123"
        os.environ["RESEND_FROM_EMAIL"] = "LandForge <noreply@landforge.example>"
        os.environ["BREVO_API_KEY"] = "xkeysib-123"
        os.environ["BREVO_FROM_EMAIL"] = "LandForge <noreply@landforge.example>"
        get_settings.cache_clear()

        calls: list[str] = []

        def fake_post(url: str, **_kwargs) -> httpx.Response:
            calls.append(url)
            return httpx.Response(200, json={"ok": True})

        with patch.object(httpx, "post", side_effect=fake_post):
            router = channels.RoutingEmailChannel()
            router.send("a@example.com", subject="Auto", body="hi")
            router.send("b@example.com", subject="Explicit Brevo", body="hi", provider="brevo")
            router.send("c@example.com", subject="Explicit Resend", body="hi", provider="resend")

        self.assertEqual(
            calls,
            [
                "https://api.resend.com/emails",
                "https://api.brevo.com/v3/smtp/email",
                "https://api.resend.com/emails",
            ],
        )

    def test_queue_invitation_email_targets_resend_when_configured(self) -> None:
        os.environ["RESEND_API_KEY"] = "re_test_123"
        os.environ["RESEND_FROM_EMAIL"] = "LandForge <noreply@landforge.example>"
        os.environ["BREVO_API_KEY"] = "xkeysib-123"
        os.environ["BREVO_FROM_EMAIL"] = "LandForge <noreply@landforge.example>"
        get_settings.cache_clear()

        enqueued: list[tuple[str, dict]] = []

        def fake_enqueue(_session, job_type: str, payload: dict, **_kwargs) -> None:
            enqueued.append((job_type, payload))

        inv = SimpleNamespace(
            tenant_id=uuid.uuid4(),
            email="newuser@example.com",
            role_keys=["sales"],
        )
        with patch.object(email_mod, "enqueue", side_effect=fake_enqueue):
            queued = email_mod.queue_invitation_email(None, inv, "Acme Land")  # type: ignore[arg-type]

        self.assertTrue(queued)
        self.assertEqual(len(enqueued), 1)
        self.assertEqual(enqueued[0][0], "notifications.send_email")
        self.assertEqual(enqueued[0][1]["provider"], "resend")
        self.assertEqual(enqueued[0][1]["to"], "newuser@example.com")


if __name__ == "__main__":
    unittest.main()
