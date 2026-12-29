import subprocess
import sys
import unittest
from pathlib import Path

from tests.support import ROOT, TestHarness


class SecurityAndRlsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.h = TestHarness()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.h.close()

    def test_rls_parity_script_passes(self) -> None:
        res = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "check_rls_parity.py")],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
        self.assertIn("48 tenant-owned tables", res.stdout)

    def test_unauthenticated_request_fails_closed(self) -> None:
        r = self.h.client.get("/api/v1/owners")
        self.assertEqual(r.status_code, 401)

    def test_cross_tenant_isolation_blocks_reads_and_writes(self) -> None:
        r = self.h.client.post(
            "/api/v1/owners",
            headers=self.h.headers("admin@acme.test"),
            json={"full_name": "Acme Secret Owner", "owner_type": "individual"},
        )
        self.assertEqual(r.status_code, 201, r.text)
        owner_id = r.json()["id"]

        # Beta admin cannot read or update Acme's owner
        self.assertEqual(
            self.h.client.get(f"/api/v1/owners/{owner_id}", headers=self.h.headers("admin@beta.test")).status_code,
            404,
        )
        self.assertEqual(
            self.h.client.patch(
                f"/api/v1/owners/{owner_id}",
                headers=self.h.headers("admin@beta.test"),
                json={"full_name": "Hijacked"},
            ).status_code,
            404,
        )

        # Spoofing X-Tenant-Id for Acme as Beta admin is forbidden
        self.assertEqual(
            self.h.client.get(
                f"/api/v1/owners/{owner_id}",
                headers=self.h.headers("admin@beta.test", tenant_id=self.h.tenant_a.id),
            ).status_code,
            403,
        )

    def test_rbac_denies_unauthorized_persona(self) -> None:
        # Salesperson lacks OWNER_WRITE and BRANCH_MANAGE
        self.assertEqual(
            self.h.client.post(
                "/api/v1/owners",
                headers=self.h.headers("sales1@acme.test"),
                json={"full_name": "Denied Owner"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.h.client.post(
                "/api/v1/branches",
                headers=self.h.headers("sales1@acme.test"),
                json={"code": "DEL", "name": "Delhi"},
            ).status_code,
            403,
        )


if __name__ == "__main__":
    unittest.main()
