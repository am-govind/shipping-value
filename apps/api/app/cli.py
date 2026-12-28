"""Operational commands.

    python -m app.cli init-db            # local/SQLite only: create tables from models
    python -m app.cli seed               # reference data + configured initial system administrators
    python -m app.cli create-tenant --name "Acme Land" --slug acme --admin-email admin@acme.test
    python -m app.cli system-admin --email you@example.com
"""

import argparse
import sys

from sqlalchemy import func, select

import app.models  # noqa: F401
from app.core.config import get_settings
from app.core.db import Base, SessionLocal, engine
from app.modules.audit import service as audit
from app.modules.documents.catalog import ensure_system_classes
from app.modules.identity.models import TenantInvitation, User
from app.modules.identity.service import create_tenant
from app.modules.notifications.email import queue_invitation_email
from app.modules.workflows.models import TenantWorkflowActivation
from app.modules.workflows.service import ensure_default_template

DEFAULT_SYSTEM_ADMIN_EMAILS = (
    "sagarnain0806@gmail.com",
    "amgovindmishra@gmail.com",
)


def init_db() -> None:
    if not get_settings().is_sqlite:
        sys.exit("init-db is for local SQLite only; use Alembic migrations for PostgreSQL")
    Base.metadata.create_all(engine)
    print("Tables created")


def seed() -> None:
    with SessionLocal() as s:
        ensure_system_classes(s)
        version = ensure_default_template(s)
        users = s.scalars(
            select(User).where(func.lower(User.email).in_(DEFAULT_SYSTEM_ADMIN_EMAILS))
        ).all()
        users_by_email = {(user.email or "").lower(): user for user in users}
        for email, user in users_by_email.items():
            if user.email_verified and not user.is_system_admin:
                user.is_system_admin = True
                audit.record(
                    s, None, "user.system_admin_granted", "user", user.id,
                    metadata={"email": email, "source": "default_seed"},
                )
        s.commit()
        print(f"Seeded document classes and workflow version {version.id}")
        for email in DEFAULT_SYSTEM_ADMIN_EMAILS:
            user = users_by_email.get(email)
            if user is not None and (user.email_verified or user.is_system_admin):
                print(f"{email} is a system administrator")
            else:
                print(f"{email} must complete a verified Auth0 sign-in; rerun seed afterward")


def create_tenant_cmd(name: str, slug: str, admin_email: str | None) -> None:
    with SessionLocal() as s:
        version = ensure_default_template(s)
        tenant = create_tenant(s, None, name=name, slug=slug)
        s.add(TenantWorkflowActivation(tenant_id=tenant.id, template_version_id=version.id, is_default=True))
        if admin_email:
            invitation = TenantInvitation(tenant_id=tenant.id, email=admin_email.lower(), role_keys=["tenant_admin"])
            s.add(invitation)
            s.flush()
            queue_invitation_email(s, invitation, tenant.name)
        s.commit()
        print(f"Tenant {tenant.slug} created: {tenant.id}")


def system_admin(email: str) -> None:
    with SessionLocal() as s:
        user = s.scalar(select(User).where(User.email == email.lower()))
        if user is None:
            sys.exit("User not found; sign in once first so the account is provisioned")
        if not user.email_verified and not user.is_system_admin:
            sys.exit("User email is not verified; complete verified sign-in first")
        if not user.is_system_admin:
            audit.record(
                s, None, "user.system_admin_granted", "user", user.id,
                metadata={"email": email.lower(), "source": "cli"},
            )
        user.is_system_admin = True
        s.commit()
        print(f"{email} is now a system administrator")


def main() -> None:
    parser = argparse.ArgumentParser(prog="landcrm")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init-db")
    sub.add_parser("seed")
    t = sub.add_parser("create-tenant")
    t.add_argument("--name", required=True)
    t.add_argument("--slug", required=True)
    t.add_argument("--admin-email")
    a = sub.add_parser("system-admin")
    a.add_argument("--email", required=True)
    args = parser.parse_args()

    if args.cmd == "init-db":
        init_db()
    elif args.cmd == "seed":
        seed()
    elif args.cmd == "create-tenant":
        create_tenant_cmd(args.name, args.slug, args.admin_email)
    elif args.cmd == "system-admin":
        system_admin(args.email)


if __name__ == "__main__":
    main()
