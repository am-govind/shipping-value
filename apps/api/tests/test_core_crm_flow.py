"""Integration tests for the core LandForge acquisition CRM lifecycle."""

import unittest

from support import TestHarness


class CoreCrmFlowTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = TestHarness()

    def tearDown(self) -> None:
        self.h.close()

    def test_owner_property_deal_workflow_dd_payments_and_close_reopen(self) -> None:
        acq_h = self.h.headers("acq@acme.test")
        fin_h = self.h.headers("finance@acme.test")
        admin_h = self.h.headers("admin@acme.test")

        # 1. Owner CRUD + verification + contact
        r = self.h.client.post(
            "/api/v1/owners",
            headers=acq_h,
            json={
                "owner_type": "individual",
                "full_name": "Ramesh Gowda",
                "readiness": "ready_to_sell",
                "contacts": [{"kind": "phone", "value": "+91-9876543210", "is_primary": True}],
            },
        )
        self.assertEqual(r.status_code, 201, r.text)
        owner1 = r.json()

        r = self.h.client.patch(
            f"/api/v1/owners/{owner1['id']}",
            headers=acq_h,
            json={"notes": "Primary parcel holder"},
        )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["notes"], "Primary parcel holder")

        r = self.h.client.post(
            f"/api/v1/owners/{owner1['id']}/verification",
            headers=admin_h,
            json={"status": "verified", "note": "KYC checked"},
        )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["verification_status"], "verified")

        owner2 = self.h.client.post(
            "/api/v1/owners",
            headers=acq_h,
            json={"owner_type": "individual", "full_name": "Suresh Gowda"},
        ).json()
        owner3 = self.h.client.post(
            "/api/v1/owners",
            headers=acq_h,
            json={"owner_type": "individual", "full_name": "Mahesh Gowda"},
        ).json()

        # 2. Property creation + ownership share > 100% rejection
        r = self.h.client.post(
            "/api/v1/properties",
            headers=acq_h,
            json={
                "name": "Devanahalli Survey 42",
                "land_type": "agricultural",
                "survey_number": "42/1A",
                "area_value": "5.50",
                "area_unit": "acre",
            },
        )
        self.assertEqual(r.status_code, 201, r.text)
        prop = r.json()

        r = self.h.client.post(
            f"/api/v1/properties/{prop['id']}/owners",
            headers=acq_h,
            json={"owner_id": owner1["id"], "ownership_type": "co_owner", "share_percent": "60"},
        )
        self.assertEqual(r.status_code, 201, r.text)

        r = self.h.client.post(
            f"/api/v1/properties/{prop['id']}/owners",
            headers=acq_h,
            json={"owner_id": owner2["id"], "ownership_type": "co_owner", "share_percent": "40"},
        )
        self.assertEqual(r.status_code, 201, r.text)

        # Exceeding 100% must fail
        r = self.h.client.post(
            f"/api/v1/properties/{prop['id']}/owners",
            headers=acq_h,
            json={"owner_id": owner3["id"], "ownership_type": "co_owner", "share_percent": "10"},
        )
        self.assertIn(r.status_code, (400, 409, 422), r.text)

        summary = self.h.client.get(
            f"/api/v1/properties/{prop['id']}/ownership-summary",
            headers=acq_h,
        )
        self.assertEqual(summary.status_code, 200, summary.text)

        # 3. Deal creation + active-deal protection & override
        r = self.h.client.post(
            "/api/v1/deals",
            headers=acq_h,
            json={
                "property_id": prop["id"],
                "title": "Devanahalli Phase 1",
                "asking_price": "15000000",
                "expected_price": "14000000",
            },
        )
        self.assertEqual(r.status_code, 201, r.text)
        deal = r.json()

        # Second active deal without override fails
        r = self.h.client.post(
            "/api/v1/deals",
            headers=acq_h,
            json={"property_id": prop["id"], "title": "Duplicate Deal"},
        )
        self.assertIn(r.status_code, (400, 409), r.text)

        # With override succeeds (requires admin/override permission)
        r = self.h.client.post(
            "/api/v1/deals",
            headers=admin_h,
            json={
                "property_id": prop["id"],
                "title": "Parallel Joint-Venture Deal",
                "override_active_deal": True,
                "override_reason": "Separate JV track approved by management",
            },
        )
        self.assertEqual(r.status_code, 201, r.text)

        # 4. Workflow stages, checklist completion/bypass, and stage transition
        stages = self.h.client.get(f"/api/v1/deals/{deal['id']}/stages", headers=acq_h).json()
        self.assertGreaterEqual(len(stages), 2)
        first_stage = stages[0]
        second_stage = stages[1]

        # Complete or bypass checklist items in stage 1
        for idx, item in enumerate(first_stage.get("checklist", [])):
            if idx == 0:
                cr = self.h.client.patch(
                    f"/api/v1/deals/{deal['id']}/checklist/{item['id']}",
                    headers=acq_h,
                    json={"status": "done", "note": "Completed in field"},
                )
            else:
                cr = self.h.client.post(
                    f"/api/v1/deals/{deal['id']}/checklist/{item['id']}/bypass",
                    headers=admin_h,
                    json={"reason": "Fast-tracked by management"},
                )
            self.assertEqual(cr.status_code, 200, cr.text)

        tr = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/transitions",
            headers=admin_h,
            json={
                "target_stage_key": second_stage["key"],
                "reason": "Moving to next stage",
                "bypass_incomplete_checklist": True,
            },
        )
        self.assertEqual(tr.status_code, 200, tr.text)

        # 5. Due diligence + Negotiations + Agreements
        dd = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/due-diligence",
            headers=acq_h,
            json={"category": "legal", "title": "30-year EC check"},
        )
        self.assertEqual(dd.status_code, 201, dd.text)
        dd_item = dd.json()

        dd_upd = self.h.client.patch(
            f"/api/v1/deals/{deal['id']}/due-diligence/{dd_item['id']}",
            headers=admin_h,
            json={"status": "clear", "findings": "Chain of title verified"},
        )
        self.assertEqual(dd_upd.status_code, 200, dd_upd.text)
        self.assertEqual(dd_upd.json()["status"], "clear")

        neg = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/negotiations",
            headers=acq_h,
            json={"party": "buyer", "kind": "offer", "amount": "13500000", "terms": "90-day close"},
        )
        self.assertEqual(neg.status_code, 201, neg.text)

        agr = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/agreements",
            headers=acq_h,
            json={"kind": "mou", "status": "signed", "amount": "13500000", "reference_number": "MOU-001"},
        )
        self.assertEqual(agr.status_code, 201, agr.text)

        # Assign finance reviewer to deal so they have visibility
        assign_fin = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/assignments",
            headers=admin_h,
            json={"user_id": str(self.h.users["finance@acme.test"].id), "role": "reviewer"},
        )
        self.assertEqual(assign_fin.status_code, 201, assign_fin.text)

        # 6. Payment Milestone & Payment with self-approval separation
        ms_res = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/payment-milestones",
            headers=admin_h,
            json={
                "kind": "token",
                "label": "Token Advance",
                "planned_amount": "500000",
                "payee_owner_id": owner1["id"],
            },
        )
        self.assertEqual(ms_res.status_code, 201, ms_res.text)
        milestone = ms_res.json()

        # Creator cannot self-approve
        self_ms = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/payment-milestones/{milestone['id']}/decision",
            headers=admin_h,
            json={"decision": "approved", "note": "Self approve attempt"},
        )
        self.assertEqual(self_ms.status_code, 403, self_ms.text)

        # Finance approves
        fin_ms = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/payment-milestones/{milestone['id']}/decision",
            headers=fin_h,
            json={"decision": "approved", "note": "Approved by finance"},
        )
        self.assertEqual(fin_ms.status_code, 200, fin_ms.text)
        self.assertEqual(fin_ms.json()["approval_status"], "approved")

        pay_res = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/payments",
            headers=admin_h,
            json={
                "milestone_id": milestone["id"],
                "amount": "500000",
                "paid_on": "2026-01-15",
                "mode": "bank_transfer",
                "reference": "UTR123456",
                "payee_owner_id": owner1["id"],
            },
        )
        self.assertEqual(pay_res.status_code, 201, pay_res.text)
        payment = pay_res.json()

        # Creator cannot self-approve payment
        self_pay = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/payments/{payment['id']}/decision",
            headers=admin_h,
            json={"decision": "approved"},
        )
        self.assertEqual(self_pay.status_code, 403, self_pay.text)

        # Finance approves payment
        fin_pay = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/payments/{payment['id']}/decision",
            headers=fin_h,
            json={"decision": "approved", "note": "UTR verified"},
        )
        self.assertEqual(fin_pay.status_code, 200, fin_pay.text)
        self.assertEqual(fin_pay.json()["status"], "approved")

        fin_summary = self.h.client.get(f"/api/v1/deals/{deal['id']}/financials", headers=fin_h)
        self.assertEqual(fin_summary.status_code, 200, fin_summary.text)

        # Audit log populated
        audit = self.h.client.get(f"/api/v1/deals/{deal['id']}/audit", headers=acq_h)
        self.assertEqual(audit.status_code, 200, audit.text)
        self.assertGreater(len(audit.json()), 0)

        # 7. Close and reopen deal
        closed = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/close",
            headers=admin_h,
            json={"outcome": "lost", "reason": "Seller withdrew temporarily"},
        )
        self.assertEqual(closed.status_code, 200, closed.text)
        self.assertFalse(closed.json()["is_active"])
        self.assertEqual(closed.json()["status"], "lost")

        reopened = self.h.client.post(
            f"/api/v1/deals/{deal['id']}/reopen",
            headers=admin_h,
            json={"reason": "Seller returned to table", "override_active_deal": True},
        )
        self.assertEqual(reopened.status_code, 200, reopened.text)
        self.assertTrue(reopened.json()["is_active"])
