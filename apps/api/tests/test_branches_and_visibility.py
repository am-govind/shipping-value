"""Integration tests for branch cascade and salesperson unit visibility."""

import uuid
import unittest

from sqlalchemy import select

from app.modules.deals.models import Deal
from app.modules.payments.models import PaymentMilestone
from support import TestHarness


class BranchesAndVisibilityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = TestHarness()

    def tearDown(self) -> None:
        self.h.close()

    def test_branch_crud_and_assign_properties_cascade(self) -> None:
        admin_h = self.h.headers("admin@acme.test")
        acq_h = self.h.headers("acq@acme.test")

        # 1. Branch CRUD
        r = self.h.client.post(
            "/api/v1/branches",
            headers=admin_h,
            json={"code": "PUNE", "name": "Pune West", "phone": "+91-20-12345678"},
        )
        self.assertEqual(r.status_code, 201, r.text)
        branch_pune = r.json()

        r = self.h.client.patch(
            f"/api/v1/branches/{branch_pune['id']}",
            headers=admin_h,
            json={"name": "Pune Central"},
        )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["name"], "Pune Central")

        branches = self.h.client.get("/api/v1/branches", headers=admin_h).json()
        self.assertTrue(any(b["code"] == "PUNE" for b in branches))

        # 2. Create property + deal + payment milestone + project + unit in branch_a1
        prop = self.h.client.post(
            "/api/v1/properties",
            headers=acq_h,
            json={"name": "Cascade Parcel", "land_type": "residential"},
        ).json()
        deal = self.h.client.post(
            "/api/v1/deals",
            headers=acq_h,
            json={"property_id": prop["id"], "title": "Cascade Deal"},
        ).json()
        self.h.client.post(
            f"/api/v1/deals/{deal['id']}/payment-milestones",
            headers=admin_h,
            json={"kind": "token", "label": "Token", "planned_amount": "100000"},
        )
        project = self.h.client.post(
            "/api/v1/sales/projects",
            headers=admin_h,
            json={"code": "CASC", "name": "Cascade Project", "property_id": prop["id"]},
        ).json()
        unit = self.h.client.post(
            f"/api/v1/sales/projects/{project['id']}/units",
            headers=admin_h,
            json={"unit_number": "A-101", "area_sqft": "1200", "base_price": "4500000"},
        ).json()

        # 3. Assign property to Pune branch -> cascades to deal, project, unit
        casc = self.h.client.post(
            f"/api/v1/branches/{branch_pune['id']}/properties",
            headers=admin_h,
            json={"property_ids": [prop["id"]]},
        )
        self.assertEqual(casc.status_code, 200, casc.text)

        prop_after = self.h.client.get(f"/api/v1/properties/{prop['id']}", headers=admin_h).json()
        units_after = self.h.client.get(f"/api/v1/sales/projects/{project['id']}/units", headers=admin_h).json()
        self.assertEqual(prop_after["branch_id"], branch_pune["id"])
        self.assertEqual(units_after[0]["id"], unit["id"])
        self.assertEqual(units_after[0]["branch_id"], branch_pune["id"])

        with self.h.container.session_factory() as db:
            db_deal = db.scalar(select(Deal).where(Deal.id == uuid.UUID(deal["id"])))
            db_ms = db.scalar(select(PaymentMilestone).where(PaymentMilestone.deal_id == uuid.UUID(deal["id"])))
            self.assertEqual(str(db_deal.branch_id), branch_pune["id"])
            self.assertEqual(str(db_ms.branch_id), branch_pune["id"])

    def test_salesperson_inventory_assignment_visibility(self) -> None:
        admin_h = self.h.headers("admin@acme.test")
        sales1_h = self.h.headers("sales1@acme.test")
        sales2_h = self.h.headers("sales2@acme.test")
        branch_id = str(self.h.branch_a1.id)

        prop = self.h.client.post(
            "/api/v1/properties",
            headers=self.h.headers("acq@acme.test"),
            json={"name": "Visibility Estate", "land_type": "residential"},
        ).json()
        project = self.h.client.post(
            "/api/v1/sales/projects",
            headers=admin_h,
            json={"code": "VIS1", "name": "Visibility Heights", "property_id": prop["id"]},
        ).json()
        u1 = self.h.client.post(
            f"/api/v1/sales/projects/{project['id']}/units",
            headers=admin_h,
            json={"unit_number": "U-1", "area_sqft": "1000", "base_price": "3000000"},
        ).json()
        u2 = self.h.client.post(
            f"/api/v1/sales/projects/{project['id']}/units",
            headers=admin_h,
            json={"unit_number": "U-2", "area_sqft": "1000", "base_price": "3200000"},
        ).json()

        # Assign u1 -> sales1, u2 -> sales2
        s1_id = str(self.h.users["sales1@acme.test"].id)
        s2_id = str(self.h.users["sales2@acme.test"].id)
        r1 = self.h.client.post(
            f"/api/v1/branches/{branch_id}/salespeople/{s1_id}/assignments/{u1['id']}",
            headers=admin_h,
        )
        self.assertEqual(r1.status_code, 201, r1.text)
        r2 = self.h.client.post(
            f"/api/v1/branches/{branch_id}/salespeople/{s2_id}/assignments/{u2['id']}",
            headers=admin_h,
        )
        self.assertEqual(r2.status_code, 201, r2.text)

        # sales1 only sees U-1; sales2 only sees U-2; admin sees both
        s1_units = self.h.client.get(f"/api/v1/sales/projects/{project['id']}/units", headers=sales1_h).json()
        s2_units = self.h.client.get(f"/api/v1/sales/projects/{project['id']}/units", headers=sales2_h).json()
        adm_units = self.h.client.get(f"/api/v1/sales/projects/{project['id']}/units", headers=admin_h).json()

        self.assertEqual([u["unit_number"] for u in s1_units], ["U-1"])
        self.assertEqual([u["unit_number"] for u in s2_units], ["U-2"])
        self.assertEqual(sorted(u["unit_number"] for u in adm_units), ["U-1", "U-2"])

        # Unassign u1 from sales1 -> assignment list is empty
        d1 = self.h.client.delete(
            f"/api/v1/branches/{branch_id}/salespeople/{s1_id}/assignments/{u1['id']}",
            headers=admin_h,
        )
        self.assertEqual(d1.status_code, 204, d1.text)
        s1_assignments = self.h.client.get(
            f"/api/v1/branches/{branch_id}/salespeople/{s1_id}/assignments",
            headers=admin_h,
        ).json()
        self.assertEqual(s1_assignments, [])
