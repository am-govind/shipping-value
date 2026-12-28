# LandForge CRM: Agent Guide

Read this file before changing the repository. LandForge is a multi-tenant land acquisition CRM: a FastAPI modular monolith, React/Vite web CRM, Expo field app, PostgreSQL/PostGIS database, Redis-backed worker, private object storage, and API-managed OIDC sessions.

## Product model

The parcel is the center of the system. Owners have properties; properties have owners and historical acquisition deals; deals connect documents, due diligence, tasks, visits, map geometry, payments, and approvals.

```text
Owner → Property → Deal → Workflow stages/checklists → Due diligence
                                      ↓
                        Documents / maps / visits / tasks / payments
                                      ↓
                              Agreement → Closed
                                      ↓
                       Project → Units → Leads → Reservations → Billing
```

The implemented product covers acquisition CRM, property/owner records, document governance, maps and inventory approval, field operations, project sales, reservations, and construction-linked billing. Broker self-service, OCR, e-signatures, external payment providers, and accounting integrations are not currently implemented.

## Repository layers

```text
apps/api/       FastAPI backend and domain modules
apps/worker/    Redis-backed background jobs
apps/web/       React + Vite CRM
apps/mobile/    Expo/React Native field client
packages/domain Shared TypeScript permissions/types/primitives
packages/api-client Shared typed REST client
packages/ui     Shared UI foundations
migrations/     Alembic migrations and PostgreSQL security SQL
scripts/        Local runner and demo bootstrap
deploy/         Cloud/Compose deployment profiles
docs/           Environment and deployment guides
plan/           Product and architecture documents
```

The backend is a modular monolith. A feature normally spans models, schemas, service logic, router endpoints, permissions, migrations, API-client types, and a web/mobile surface. Business rules belong in backend services; frontend checks are presentation only.

## Request and data flow

1. Web/mobile calls `packages/api-client`.
2. FastAPI routers parse requests and resolve dependencies.
3. Auth dependencies create a `RequestContext` with user, tenant, roles, and permissions.
4. Services enforce authorization, tenant scope, state transitions, validation, audit, and transactions.
5. SQLAlchemy persists PostgreSQL/PostGIS data.
6. Long work is queued through Redis and handled by `apps/worker`.
7. Files use local storage in development and S3-compatible storage when deployed.

Never put authorization only in React. Never query tenant-owned rows without tenant scope.

## Authentication and local personas

Production uses API-managed OIDC authorization-code flow with PKCE. The API validates issuer, audience, signatures, nonce, and subject, stores provider tokens server-side, and gives the browser an HttpOnly session cookie.

`run-local.sh` sets `AUTH_MODE=dev`; this mode is forbidden in production. Dev auth accepts `dev:<email>` and the web chooser passes an explicit persona:

| Email | Role | Scope |
|---|---|---|
| `developer@example.com` | system administrator + tenant administrator | platform and tenant configuration |
| `tenant-admin@example.com` | tenant administrator | one company, no system-wide tenant creation |
| `sales@example.com` | sales | sales, leads, reservations, visits, sales tasks |

Do not restore a default developer fallback. Do not change dev auth in a way that affects the production OIDC path. The web client must not redirect every `401` to a generic login URL: `MeProvider` should render the persona chooser, otherwise an unauthenticated loop can occur.

## Authorization

Keep the permission catalog synchronized between `apps/api/app/core/permissions.py` and `packages/domain/src/permissions.ts`. It covers tenant/user/role administration, owners, properties, deals, workflow movement, due diligence, documents, geometry, payments, visits, inventory, scoring, reports, geography, sales, and billing.

Backend pattern:

```python
ctx.require(P.DEAL_WRITE)
tenant_id = ctx.require_tenant()
```

Use `ctx.is_system_admin` only for platform-wide operations. A tenant administrator is not a software administrator. Default roles include `tenant_admin`, `management`, `acquisition`, `legal_reviewer`, `technical_reviewer`, `finance`, and `sales`. Preserve read/write/approve separation.

Frontend uses `useCan()`/`Can` and permission-filtered navigation, but every mutation must recheck permissions in the API.

## Tenant isolation

Tenant isolation is a security boundary. Tenant-owned models carry `tenant_id`; every query, mutation, event, document, and file path must be scoped. Never trust a tenant ID supplied only in a request body. System-owned records such as published workflow templates, global document classes, and shared geography may have no tenant ID; tenant activations and business records remain tenant-owned.

When adding a model, decide system vs tenant ownership, add tenant indexes/constraints, scope all operations, update row-level-security SQL when applicable, and audit sensitive transitions.

## Workflows

Workflows have global templates and tenant activations.

### Global templates

`WorkflowTemplate` and `WorkflowTemplateVersion` are centrally authored. System administrators create templates, draft versions, publish versions, and retire versions. Published versions are immutable; changes require a new draft. Stage keys and checklist keys must be unique, categories must be valid, and only the final stage can be terminal.

### Tenant activation

`TenantWorkflowActivation` connects a company to a published version. A tenant can activate permitted templates, choose a default, map land types, and configure `stage_labels`, `sla_days`, and `hidden_optional_items`. Required checklist items cannot be hidden. Existing deals retain their workflow version; retiring a version prevents new activation but does not rewrite history.

Deal stages/checklists are runtime records. Movement, backward movement, skips, bypasses, approvals, actors, reasons, and timestamps must be auditable. A skipped item is not silently complete.

Current limitation: tenant admins configure and activate centrally published templates; they do not author fully independent templates from scratch. Do not claim otherwise without extending the model and UI.

## Domain invariants

- Properties may have multiple owners and percentages; preserve historical deal snapshots.
- A property may have historical deals, but active-deal protection blocks a second active deal unless an authorized override is used.
- Documents are classified, versioned, reviewed, permissioned, and may expire. Original map files are immutable; geometries are versioned.
- Inventory/site changes are pending until administrator approval.
- Geometry drafts require approval before activation.
- Payment receipts are recorded/reviewed/approved states, not automatically approved.
- Reservations are time-bound holds requiring approval before booking.
- Project sales links a closed-won deal to projects, units, brokers, leads, reservations, milestones, demand notes, and receipts.
- Audit events are product behavior, not optional logging.

## Safe implementation workflow

1. Read the existing module’s router, service, model, schema, page, and client method.
2. Check `README.md`, `plan/`, and relevant `docs/` guidance.
3. Identify tenant boundary, permission, lifecycle, and audit requirements.
4. Make a coherent backend/client/UI change; keep shared types synchronized.
5. Add a new migration for schema changes; never edit an applied migration.
6. Keep `scripts/bootstrap_demo.py` idempotent. `first_or_create` does not overwrite existing seed defaults; add reconciliation when changing existing data.
7. Update setup/deployment docs when commands, ports, or env vars change.

For API changes follow:

```text
SQLAlchemy → Pydantic → router/service → api-client → domain types → web/mobile
```

Use service transition functions rather than direct model mutation in routers or seed code.

## Local development

Prerequisites: Docker Desktop, Node 20+, pnpm 9, Python 3.11+, curl.

```bash
./scripts/run-local.sh
```

The runner installs dependencies, starts PostgreSQL/PostGIS, Redis, and Keycloak, waits for readiness, creates the API venv, applies migrations, seeds demo records, and starts API, worker, and Vite.

```text
Web:      http://localhost:5173
API:      http://localhost:8000
API docs: http://localhost:8000/api/v1/docs
Keycloak: http://localhost:8080
```

Logs are `.local-logs/api.log`, `.local-logs/worker.log`, and `.local-logs/web.log`. Ctrl+C stops API/worker/web; Docker services remain. `docker compose down -v` destroys local database and Redis data. Uvicorn is started without `--reload`, so restart after backend edits; Vite normally hot-reloads web edits. Rerunning the seeder is safe but does not overwrite existing defaults.

## Deployment and secrets

Use `docs/environments.md`, `deploy/README.md`, and `docs/AZURE_VM_DEPLOYMENT.md`. Never commit real env files or credentials. Production requires OIDC, strong session secret, secure HTTPS cookies, restricted CORS, managed PostgreSQL/PostGIS, Redis, private object storage, and controlled migrations. Firebase Hosting can serve the web app, but API/worker require Cloud Run or another container platform; a request-only function is not a persistent Redis worker.

## Verification

Do not add or run tests unless requested. When verification is requested, use targeted Python imports, TypeScript build/type checks, migration upgrades on disposable data, authenticated API smoke checks, and manual checks with allowed and denied personas. Workflow changes should verify activation, movement, audit output, and existing deals on older versions.

## Documentation and git hygiene

Keep `README.md` at the repository root. Put product/architecture/mission/resource planning documents under `plan/`. Preserve unrelated worktree changes. Do not push or commit unless explicitly requested. Never use destructive reset/delete commands without explicit authorization. Reports should state what changed, why, verification, and limitations.
