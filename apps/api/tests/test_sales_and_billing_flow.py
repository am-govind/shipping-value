"""Integration tests for project sales, reservations, bookings, and CLP billing."""

import unittest

from support import TestHarness


class SalesAndBillingFlowTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = TestHarness()

    def tearDown(self) -> None:
        self.h.close()

    def test_project_from_deal_units_leads_reservation_booking_clp_and_sold(self) -> None:
        admin_h = self.h.headers("admin@acme.test")
        acq_h = self.h.headers("acq@acme.test")
        sales_h = self.h.headers("sales1@acme.test")
        accounts_h = self.h.headers("accounts@acme.test")
        beta_h = self.h.headers("admin@beta.test")

        # Create property and deal, then transition deal to terminal stage so it's won
        prop = self.h.client.post(
            "/api/v1/properties",
            headers=acq_h,
            json={"name": "Sunrise Acres", "land_type": "residential"},
        ).json()
        deal = self.h.client.post(
            "/api/v1/deals",
            headers=acq_h,
            json={"property_id": prop["id"], "title": "Sunrise Acquisition"},
        ).json()
        stages = self.h.client.get(f"/api/v1/deals/{deal['id']}/stages", headers=acq_h).json()
        terminal_stage = next(s for s in stages if s["is_terminal"])

        # Non-won deal cannot convert to project
        bad_conv = self.h.client.post(
            f"/api/v1/sales/projects/from-deals/{deal['id']}",
            headers=admin_h,
            json={"code": "SUN1", "name": "Sunrise Meadows"},
        )
        self.assertIn(bad_conv.status_code, (400, 409, 422), bad_conv.text)

        # Transition deal sequentially through stages to terminal stage (won)
        for st in stages[1:]:
            won = self.h.client.post(
                f"/api/v1/deals/{deal['id']}/transitions",
                headers=admin_h,
                json={
                    "target_stage_key": st["key"],
                    "reason": f"Advance to {st['key']}",
                    "bypass_incomplete_checklist": True,
                },
            )
            self.assertEqual(won.status_code, 200, won.text)
        self.assertEqual(won.json()["status"], "won")

        # Convert won deal to project
        proj_res = self.h.client.post(
            f"/api/v1/sales/projects/from-deals/{deal['id']}",
            headers=admin_h,
            json={"code": "SUN1", "name": "Sunrise Meadows", "project_type": "residential"},
        )
        self.assertEqual(proj_res.status_code, 201, proj_res.text)
        project = proj_res.json()
        self.assertEqual(project["source_deal_id"], deal["id"])

        # Cross-tenant cannot create unit in Acme's project
        cross_unit = self.h.client.post(
            f"/api/v1/sales/projects/{project['id']}/units",
            headers=beta_h,
            json={"unit_number": "X-1", "area_sqft": "1000", "base_price": "1000000"},
        )
        self.assertEqual(cross_unit.status_code, 404, cross_unit.text)

        # Technical reviewer without sales or inventory write permission cannot create unit
        denied_unit = self.h.client.post(
            f"/api/v1/sales/projects/{project['id']}/units",
            headers=self.h.headers("tech@acme.test"),
            json={"unit_number": "P-101", "area_sqft": "1500", "base_price": "5000000"},
        )
        self.assertEqual(denied_unit.status_code, 403, denied_unit.text)

        # Admin creates unit
        unit_res = self.h.client.post(
            f"/api/v1/sales/projects/{project['id']}/units",
            headers=admin_h,
            json={"unit_number": "P-101", "area_sqft": "1500", "base_price": "5000000", "plc_charges": "250000"},
        )
        self.assertEqual(unit_res.status_code, 201, unit_res.text)
        unit = unit_res.json()

        # Broker + Lead + LeadActivity
        broker = self.h.client.post(
            "/api/v1/sales/brokers",
            headers=admin_h,
            json={
                "name": "Apex Realty",
                "email": "partner@apex.test",
                "commission_percent": "2.00",
                "referral_code": "APEX01",
            },
        ).json()
        lead_res = self.h.client.post(
            "/api/v1/sales/leads",
            headers=sales_h,
            json={
                "name": "Ananya Sharma",
                "phone": "+91-9988776655",
                "source": "broker",
                "broker_referral_code": broker["referral_code"],
                "project_id": project["id"],
            },
        )
        self.assertEqual(lead_res.status_code, 201, lead_res.text)
        lead = lead_res.json()
        self.assertEqual(lead["broker_id"], broker["id"])

        act_res = self.h.client.post(
            f"/api/v1/sales/leads/{lead['id']}/activities",
            headers=sales_h,
            json={"activity_type": "call", "summary": "Discussed corner plot pricing", "status": "qualified"},
        )
        self.assertEqual(act_res.status_code, 201, act_res.text)

        # Unit Reservation -> Approval -> Booking
        res_r = self.h.client.post(
            f"/api/v1/sales/units/{unit['id']}/reservations",
            headers=sales_h,
            json={"lead_id": lead["id"], "token_amount": "100000", "receipt_reference": "TOK-101"},
        )
        self.assertEqual(res_r.status_code, 201, res_r.text)
        reservation = res_r.json()

        dec_r = self.h.client.post(
            f"/api/v1/sales/reservations/{reservation['id']}/decision",
            headers=admin_h,
            json={"approve": True},
        )
        self.assertEqual(dec_r.status_code, 200, dec_r.text)
        self.assertEqual(dec_r.json()["status"], "converted")

        bookings = self.h.client.get("/api/v1/sales/bookings", headers=admin_h).json()
        self.assertEqual(len(bookings), 1)
        booking = bookings[0]
        self.assertEqual(booking["unit_id"], unit["id"])

        # SalesMilestone -> complete_milestone -> DemandNote + PDF
        ms_r = self.h.client.post(
            f"/api/v1/sales/projects/{project['id']}/milestones",
            headers=admin_h,
            json={
                "key": "FOUNDATION",
                "name": "Foundation Complete",
                "percentage": "50.00",
                "position": 1,
                "trigger": "construction",
                "due_date": "2026-03-01",
            },
        )
        self.assertEqual(ms_r.status_code, 201, ms_r.text)
        milestone = ms_r.json()

        comp_r = self.h.client.post(
            f"/api/v1/sales/milestones/{milestone['id']}/complete",
            headers=admin_h,
        )
        self.assertEqual(comp_r.status_code, 200, comp_r.text)
        notes = comp_r.json()
        self.assertEqual(len(notes), 1)
        note = notes[0]

        pdf_r = self.h.client.get(f"/api/v1/sales/demand-notes/{note['id']}/pdf", headers=accounts_h)
        self.assertEqual(pdf_r.status_code, 200)
        self.assertTrue(pdf_r.content.startswith(b"%PDF"))

        # BuyerPaymentReceipt -> Approval -> Mark Booking Sold
        rcpt_r = self.h.client.post(
            f"/api/v1/sales/demand-notes/{note['id']}/receipts",
            headers=sales_h,
            json={"amount": note["principal_amount"], "mode": "bank_transfer", "reference": "NEFT-9988"},
        )
        self.assertEqual(rcpt_r.status_code, 201, rcpt_r.text)
        receipt = rcpt_r.json()

        rcpt_dec = self.h.client.post(
            f"/api/v1/sales/receipts/{receipt['id']}/decision",
            headers=admin_h,
            json={"approve": True, "note": "Cleared in bank"},
        )
        self.assertEqual(rcpt_dec.status_code, 200, rcpt_dec.text)
        self.assertEqual(rcpt_dec.json()["status"], "approved")

        sold_r = self.h.client.post(
            f"/api/v1/sales/bookings/{booking['id']}/mark-sold",
            headers=admin_h,
        )
        self.assertEqual(sold_r.status_code, 200, sold_r.text)

        # Lead tracking fields + Call Reports
        upd_lead = self.h.client.patch(
            f"/api/v1/sales/leads/{lead['id']}",
            headers=admin_h,
            json={
                "priority": "high",
                "city": "Bengaluru",
                "budget": "80L - 1.2 Cr",
                "bhk_config": "3 BHK",
                "tags": ["hot", "site_visit"],
                "is_starred": True,
            },
        )
        self.assertEqual(upd_lead.status_code, 200, upd_lead.text)
        self.assertEqual(upd_lead.json()["priority"], "high")
        self.assertEqual(upd_lead.json()["city"], "Bengaluru")

        call_r = self.h.client.post(
            "/api/v1/sales/calls",
            headers=sales_h,
            json={
                "lead_id": lead["id"],
                "phone": lead["phone"],
                "direction": "outgoing",
                "status": "answered",
                "duration_sec": 125,
                "notes": "Confirmed Saturday site visit",
            },
        )
        self.assertEqual(call_r.status_code, 201, call_r.text)

        calls_report = self.h.client.get("/api/v1/sales/calls", headers=admin_h).json()
        self.assertEqual(calls_report["summary"]["total_calls"], 1)
        self.assertEqual(calls_report["summary"]["total_duration_sec"], 125)
