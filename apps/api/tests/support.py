"""Shared isolated test harness using SQLite :memory:, AppContainer, and FastAPI TestClient."""

import sys
import tempfile
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
API_DIR = ROOT / "apps" / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

import app.models as models  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.container import build_container  # noqa: E402
from app.core.features import DEFAULT_FEATURES  # noqa: E402
from app.main import create_app  # noqa: E402
from app.modules.branches.models import Branch  # noqa: E402
from app.modules.documents.catalog import ensure_system_classes  # noqa: E402
from app.modules.identity.models import MembershipRole, Role, Tenant, TenantMembership, User  # noqa: E402
from app.modules.identity.service import create_tenant  # noqa: E402
from app.modules.workflows.models import TenantWorkflowActivation  # noqa: E402
from app.modules.workflows.service import ensure_default_template  # noqa: E402


class TestHarness:
    def __init__(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory(prefix="landcrm-test-")
        settings = Settings(
            env="development",
            auth_mode="dev",
            database_url="sqlite:///:memory:",
            queue_backend="inline",
            storage_backend="local",
            storage_local_root=self._tmpdir.name,
            rate_limit_per_minute=10000,
            session_secret="test-secret-for-unit-tests-only",
        )
        self.container = build_container(settings=settings)
        models.metadata.create_all(self.container.engine)
        self.app = create_app(container=self.container)
        self.client = TestClient(self.app)
        self._seed()

    def close(self) -> None:
        self.client.close()
        self.container.engine.dispose()
        self._tmpdir.cleanup()

    def _seed(self) -> None:
        with self.container.session_factory() as db:
            sys_admin = User(
                oidc_issuer="urn:landcrm:dev",
                oidc_subject="sysadmin@example.com",
                email="sysadmin@example.com",
                email_verified=True,
                display_name="System Admin",
                is_system_admin=True,
            )
            db.add(sys_admin)
            db.flush()

            ensure_system_classes(db)
            default_version = ensure_default_template(db)

            self.tenant_a = create_tenant(
                db,
                None,
                name="Acme Land Co",
                slug="acme-land",
                country_code="IN",
                default_currency="INR",
            )
            self.tenant_b = create_tenant(
                db,
                None,
                name="Beta Estates",
                slug="beta-estates",
                country_code="IN",
                default_currency="INR",
            )
            for t in (self.tenant_a, self.tenant_b):
                t.settings = {"features": {**DEFAULT_FEATURES, "project_sales": True, "messaging": True, "field_operations": True, "gis_maps": True}}
                db.add(
                    TenantWorkflowActivation(
                        tenant_id=t.id,
                        template_version_id=default_version.id,
                        is_default=True,
                        land_types=[],
                        config={},
                    )
                )

            self.branch_a1 = Branch(tenant_id=self.tenant_a.id, code="BLR", name="Bengaluru")
            self.branch_a2 = Branch(tenant_id=self.tenant_a.id, code="HYD", name="Hyderabad")
            self.branch_b1 = Branch(tenant_id=self.tenant_b.id, code="MUM", name="Mumbai")
            db.add_all([self.branch_a1, self.branch_a2, self.branch_b1])
            db.flush()

            self.users: dict[str, User] = {"sysadmin@example.com": sys_admin}
            self._add_member(db, self.tenant_a, "admin@acme.test", "Acme Admin", ["tenant_admin"])
            self._add_member(db, self.tenant_a, "acq@acme.test", "Acme Acq", ["acquisition"], branch_id=self.branch_a1.id)
            self._add_member(db, self.tenant_a, "finance@acme.test", "Acme Finance", ["finance"], branch_id=self.branch_a1.id)
            self._add_member(db, self.tenant_a, "builder@acme.test", "Acme Builder", ["builder"])
            self._add_member(db, self.tenant_a, "broker@acme.test", "Acme Broker", ["broker"], branch_id=self.branch_a1.id)
            self._add_member(db, self.tenant_a, "sales1@acme.test", "Sales One", ["salesperson"], branch_id=self.branch_a1.id)
            self._add_member(db, self.tenant_a, "sales2@acme.test", "Sales Two", ["salesperson"], branch_id=self.branch_a1.id)
            self._add_member(db, self.tenant_a, "accounts@acme.test", "Acme Accounts", ["accounts"], branch_id=self.branch_a1.id)
            self._add_member(db, self.tenant_a, "tech@acme.test", "Tech Reviewer", ["technical_reviewer"], branch_id=self.branch_a1.id)
            self._add_member(db, self.tenant_b, "admin@beta.test", "Beta Admin", ["tenant_admin"], branch_id=self.branch_b1.id)
            db.commit()

    def _add_member(
        self,
        db,
        tenant: Tenant,
        email: str,
        display_name: str,
        role_keys: list[str],
        *,
        branch_id: uuid.UUID | None = None,
    ) -> User:
        user = User(
            oidc_issuer="urn:landcrm:dev",
            oidc_subject=email.lower(),
            email=email.lower(),
            email_verified=True,
            display_name=display_name,
        )
        db.add(user)
        db.flush()
        membership = TenantMembership(tenant_id=tenant.id, user_id=user.id, branch_id=branch_id, is_active=True)
        db.add(membership)
        db.flush()
        roles = db.scalars(select(Role).where(Role.tenant_id == tenant.id, Role.key.in_(role_keys))).all()
        for role in roles:
            db.add(MembershipRole(membership_id=membership.id, role_id=role.id))
        self.users[email] = user
        return user

    def headers(
        self,
        email: str,
        *,
        tenant_id: uuid.UUID | None = None,
        branch_id: uuid.UUID | None = None,
    ) -> dict[str, str]:
        tid = tenant_id or (self.tenant_b.id if email.endswith("@beta.test") else self.tenant_a.id)
        h = {
            "Authorization": f"Bearer dev:{email}",
            "X-Tenant-Id": str(tid),
        }
        if branch_id is not None:
            h["X-Branch-Id"] = str(branch_id)
        return h
