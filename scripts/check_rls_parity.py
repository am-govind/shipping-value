#!/usr/bin/env python3
"""Verify that every tenant-owned SQLAlchemy table is covered by migrations/sql/row_level_security.sql."""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "apps" / "api"))

import app.models as models  # noqa: E402

# Identity tables read before a tenant is resolved (explicitly exempt in row_level_security.sql).
EXEMPT_TABLES = frozenset({"tenant_memberships", "roles", "role_permissions", "tenant_invitations"})


def main() -> int:
    rls_sql = (ROOT / "migrations" / "sql" / "row_level_security.sql").read_text()
    rls_tables = set(re.findall(r"'([a-z_]+)'", rls_sql))
    tenant_tables = {table.name for table in models.metadata.tables.values() if "tenant_id" in table.c}
    missing = sorted(tenant_tables - rls_tables - EXEMPT_TABLES)
    if missing:
        print(f"ERROR: Tenant-owned tables missing from row_level_security.sql: {', '.join(missing)}", file=sys.stderr)
        return 1
    print(f"OK: All {len(tenant_tables - EXEMPT_TABLES)} tenant-owned tables are covered by row_level_security.sql")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
