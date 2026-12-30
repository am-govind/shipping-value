"""Integration tests for Meta WhatsApp Business, Templates, Broadcasts, Flow Builder, and Billing."""

import hashlib
import hmac
import json
import unittest

from support import TestHarness


class WhatsAppAutomationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = TestHarness()

    def tearDown(self) -> None:
        self.h.close()

    def test_profile_templates_broadcast_billing_and_transactions(self) -> None:
        admin_h = self.h.headers("admin@acme.test")
        sales_h = self.h.headers("sales1@acme.test")
        beta_h = self.h.headers("admin@beta.test")

        # 1. Non-admin cannot configure WABA profile; admin connects Meta WABA
        denied = self.h.client.put(
            "/api/v1/whatsapp/profile",
            headers=sales_h,
            json={"waba_id": "111", "phone_number_id": "222", "access_token": "test:tok"},
        )
        self.assertEqual(denied.status_code, 403, denied.text)

        prof = self.h.client.put(
            "/api/v1/whatsapp/profile",
            headers=admin_h,
            json={
                "business_name": "Acme Realty",
                "waba_id": "100020003000",
                "phone_number_id": "900080007000",
                "display_phone_number": "+91 70481 36875",
                "access_token": "test:meta_token",
                "app_secret": "supersecret",
                "webhook_verify_token": "acme-verify-123",
            },
        )
        self.assertEqual(prof.status_code, 200, prof.text)
        self.assertEqual(prof.json()["status"], "connected")
        self.assertTrue(prof.json()["has_access_token"])

        # 2. Create template & estimate broadcast cost
        tpl_r = self.h.client.post(
            "/api/v1/whatsapp/templates",
            headers=admin_h,
            json={
                "name": "diwali_offer_5",
                "category": "MARKETING",
                "language": "en",
                "header_type": "TEXT",
                "header_text": "Best Deal of the Year!",
                "body_text": "Hi {{1}}, only 5 days left to grab our Diwali offer!",
                "submit_to_meta": True,
            },
        )
        self.assertEqual(tpl_r.status_code, 201, tpl_r.text)
        tpl = tpl_r.json()
        self.assertEqual(tpl["variable_count"], 1)

        est = self.h.client.post(
            "/api/v1/whatsapp/broadcasts/estimate",
            headers=sales_h,
            json={"template_id": tpl["id"], "recipient_count": 2},
        )
        self.assertEqual(est.status_code, 200, est.text)
        self.assertEqual(est.json()["estimated_cost"], "1.80")

        # 3. Send broadcast -> debits credits & populates billing + transactions + overview
        bc_r = self.h.client.post(
            "/api/v1/whatsapp/broadcasts",
            headers=sales_h,
            json={
                "name": "Diwali Launch",
                "broadcast_type": "individual",
                "template_id": tpl["id"],
                "recipients": [
                    {"phone": "+919876543210", "name": "Ramesh", "variables": ["Ramesh"]},
                    {"phone": "+919876543211", "name": "Suresh", "variables": ["Suresh"]},
                ],
                "send_now": True,
            },
        )
        self.assertEqual(bc_r.status_code, 201, bc_r.text)
        bc = bc_r.json()
        self.assertEqual(bc["status"], "sent")
        self.assertEqual(bc["sent_count"], 2)
        self.assertEqual(bc["actual_cost"], "1.80")

        # Add credits & check billing + transactions
        topup = self.h.client.post(
            "/api/v1/whatsapp/billing/credits",
            headers=admin_h,
            json={"amount": "250.00", "reference": "PAY-001"},
        )
        self.assertEqual(topup.status_code, 200, topup.text)
        self.assertEqual(topup.json()["account"]["credit_balance"], "748.20")

        billing = self.h.client.get("/api/v1/whatsapp/billing", headers=admin_h).json()
        self.assertEqual(billing["breakdown"]["MARKETING"]["count"], 2)
        self.assertEqual(len(billing["usage"]), 2)

        txs = self.h.client.get("/api/v1/whatsapp/transactions", headers=admin_h).json()
        self.assertGreaterEqual(len(txs), 3)

        ov = self.h.client.get("/api/v1/whatsapp/overview", headers=admin_h).json()
        self.assertEqual(ov["today"]["sent"], 2)
        self.assertEqual(ov["today"]["broadcasts"], 1)

        # Cross-tenant isolation: Beta cannot see Acme's templates or broadcasts
        self.assertEqual(self.h.client.get("/api/v1/whatsapp/templates", headers=beta_h).json(), [])
        self.assertEqual(self.h.client.get("/api/v1/whatsapp/broadcasts", headers=beta_h).json(), [])

    def test_flow_builder_text_generation_simulation_and_meta_webhook(self) -> None:
        admin_h = self.h.headers("admin@acme.test")

        # Connect WABA with app_secret
        self.h.client.put(
            "/api/v1/whatsapp/profile",
            headers=admin_h,
            json={
                "waba_id": "100020003000",
                "phone_number_id": "900080007000",
                "access_token": "test:meta_token",
                "app_secret": "webhook-secret",
                "webhook_verify_token": "verify-me",
            },
        )

        # 1. Generate flow from text & save
        gen = self.h.client.post(
            "/api/v1/whatsapp/flows/generate-from-text",
            headers=admin_h,
            json={
                "description": (
                    "1. Greet the customer warmly.\n"
                    "2. Ask what they are looking for with buttons: Buy, Rent, Site visit.\n"
                    "3. Save everything to CRM as a lead."
                )
            },
        )
        self.assertEqual(gen.status_code, 200, gen.text)
        g = gen.json()
        self.assertEqual(len(g["nodes"]), 3)
        self.assertEqual(len(g["edges"]), 2)

        flow_r = self.h.client.post(
            "/api/v1/whatsapp/flows",
            headers=admin_h,
            json={
                "name": g["name"],
                "category": "incoming",
                "is_active": True,
                "nodes": g["nodes"],
                "edges": g["edges"],
            },
        )
        self.assertEqual(flow_r.status_code, 201, flow_r.text)
        flow = flow_r.json()

        # 2. Simulate flow interactively
        sim1 = self.h.client.post(
            f"/api/v1/whatsapp/flows/{flow['id']}/simulate",
            headers=admin_h,
            json={"message": "", "session_state": {}},
        ).json()
        self.assertTrue(sim1["waiting_for_reply"])
        self.assertEqual(len(sim1["replies"]), 2)

        sim2 = self.h.client.post(
            f"/api/v1/whatsapp/flows/{flow['id']}/simulate",
            headers=admin_h,
            json={"message": "Buy", "session_state": sim1["session_state"]},
        ).json()
        self.assertTrue(sim2["completed"])
        self.assertEqual(len(sim2["crm_actions"]), 1)

        # 3. Meta Webhook verification (GET)
        ver = self.h.client.get(
            "/api/v1/whatsapp/webhook",
            params={"hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "12345"},
        )
        self.assertEqual(ver.status_code, 200)
        self.assertEqual(ver.text, "12345")

        # 4. Meta Webhook inbound message (POST) with HMAC signature -> triggers flow & creates lead
        webhook_body = json.dumps(
            {
                "object": "whatsapp_business_account",
                "entry": [
                    {
                        "changes": [
                            {
                                "value": {
                                    "metadata": {"phone_number_id": "900080007000"},
                                    "contacts": [{"wa_id": "919900112233", "profile": {"name": "Keval"}}],
                                    "messages": [{"from": "919900112233", "id": "wamid.in.1", "type": "text", "text": {"body": "Hi"}}],
                                }
                            }
                        ]
                    }
                ],
            }
        ).encode("utf-8")
        sig = "sha256=" + hmac.new(b"webhook-secret", webhook_body, hashlib.sha256).hexdigest()

        bad_wh = self.h.client.post(
            "/api/v1/whatsapp/webhook",
            content=webhook_body,
            headers={"Content-Type": "application/json", "X-Hub-Signature-256": "sha256=bad"},
        )
        self.assertEqual(bad_wh.status_code, 403)

        wh = self.h.client.post(
            "/api/v1/whatsapp/webhook",
            content=webhook_body,
            headers={"Content-Type": "application/json", "X-Hub-Signature-256": sig},
        )
        self.assertEqual(wh.status_code, 200, wh.text)
        self.assertEqual(wh.json()["messages"], 1)

        convs = self.h.client.get("/api/v1/whatsapp/conversations", headers=admin_h).json()
        self.assertEqual(len(convs), 1)
        self.assertEqual(convs[0]["contact_phone"], "919900112233")
