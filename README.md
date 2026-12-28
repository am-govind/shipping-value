# LandForge CRM

### Turn land opportunities into decisions.

LandForge is a property-centered land acquisition CRM for teams that need to move from **“someone mentioned a parcel”** to **“the deal is verified, funded, and closed”**—with every owner, document, task, map, approval, and payment milestone connected to the land itself.

```text
Lead → Property → Owners → Due Diligence → Negotiation
                                  ↓
                   Agreement → Payment → Registration → Closed
```

The product is designed for India-first land operations, multi-tenant SaaS, field teams, legal reviewers, and acquisition managers.

## The idea

Most CRMs are contact-first. Land deals are different.

One owner may offer several properties. One property may go through several acquisition attempts. Every deal depends on documents, surveys, approvals, map references, and multiple stakeholders.

LandForge keeps the **property/parcel as the center of gravity**:

```text
Owner
  └── Property / Land Parcel
        ├── Site maps and plot inventory
        ├── Historical deals
        ├── Documents and approvals
        ├── Due-diligence checklists
        ├── Site visits and tasks
        └── Payment milestones
```

## What is already here

### Deal control center

See the whole acquisition at a glance:

- Current stage and progress
- Owners and verification status
- Document completeness
- Legal, technical, revenue, and survey health
- Asking, negotiated, advance, and balance values
- Next action, assignee, and due date

### Property and owner intelligence

- Multiple owners per property
- Ownership percentages
- Historical ownership snapshots per deal
- One owner linked to many properties
- Multiple historical deals per property
- Configurable active-deal override for exceptional cases

### Workflow with accountability

Every stage can carry its own checklist. Stage transitions are auditable, backward movement requires a reason, and skipped work is recorded as intentionally bypassed rather than silently completed.

### Document vault

Store and govern title documents, revenue records, survey files, agreements, identity documents, payment receipts, and more—with classifications, versions, review status, permissions, expiry data, and audit history.

### Site and plot registry

Track land plots, apartments, studio flats, and commercial units using property-type-specific templates.

- Human-readable immutable IDs such as `SITE-000001`
- Map/document traceability
- Plot labels and structured locations
- Area and dimensions
- Irregular plot edges and cut dimensions
- Carpet, built-up, rooms, floors, frontage, access, and usage fields
- Pending → administrator approval workflow
- Deterministic search and filtering

### Project sales and billing

The web CRM and API include a project-sales workflow for converting an acquisition deal into a sellable project:

- Projects and inventory units, including unit type, area, base price, and PLC charges
- Broker records and lead attribution
- 48-hour unit reservations, with approval and booking flows
- Sales milestones that generate buyer demand notes
- Configurable GST and demand due dates, plus receipt submission and review

This is an internal CRM workflow. A self-service broker portal and external payment-provider integrations are not included.

### Organization chart

The Administration area includes a read-only organization chart for tenant and software administrators:

- Tenant administrators see the organization they actively belong to, with company leadership, branches, members, roles, account status, and pending invitations.
- Software administrators can inspect the same organization details across all tenants. This view does not grant member creation, editing, or deletion access.
- Members with a tenant administrator role appear under company leadership; members assigned to a branch appear under that branch. Members without a branch appear in a company-wide group.

The chart reflects the hierarchy currently stored by the CRM: tenant → company leadership and branches → members. Manager/reporting relationships are not modeled.

### Transactional email

The CRM can send tenant invitations and project billing reminders through Brevo.
Configure `BREVO_API_KEY` and `BREVO_FROM_EMAIL` for both the API and worker;
the sender address must be verified in Brevo. Without these settings,
invitations are still recorded and the UI explains that no email was sent. See
[`docs/environments.md`](docs/environments.md) for environment setup.

### Map-first field operations

- OpenStreetMap-compatible mapping
- MapLibre-based rendering
- GeoJSON/KML support
- PDF and image map uploads
- Manual tracing for scanned maps
- Versioned geometries
- Technical/legal review before activation
- Area, perimeter, and nearby-road/city/highway calculations

### Web and mobile

- React + TypeScript + Vite web CRM
- React Native + Expo mobile application
- Shared FastAPI backend and generated API client
- Mobile flows for visits, GPS, photos, tasks, and field updates

## Architecture

```text
┌─────────────────────┐      ┌─────────────────────┐
│ React Web CRM       │      │ React Native + Expo │
└──────────┬──────────┘      └──────────┬──────────┘
           │ REST / OpenAPI             │
           └──────────────┬────────────┘
                          ▼
                ┌──────────────────┐
                │ FastAPI API      │
                │ Modular monolith │
                └──────┬───────┬───┘
                       │       │
          ┌────────────┘       └─────────────┐
          ▼                                  ▼
┌──────────────────┐                ┌─────────────────┐
│ PostgreSQL       │                │ Worker          │
│ + PostGIS        │                │ Redis-backed    │
└──────────────────┘                └───────┬─────────┘
                                            ▼
                                   ┌─────────────────┐
                                   │ S3-compatible   │
                                   │ private storage │
                                   └─────────────────┘
```

The system is intentionally a **modular monolith first**. It can scale horizontally and later extract independent workloads—document processing, notifications, reporting, or search—when real operational boundaries justify it.

The browser authenticates through an API-managed OIDC authorization-code flow with PKCE. The API validates the provider's ID and access tokens, stores provider tokens in an encrypted server-side session, and gives the browser an HttpOnly session cookie.

## Technology choices

| Layer | Technology |
|---|---|
| Web | React, TypeScript, Vite |
| Mobile | React Native, Expo |
| API | FastAPI, REST, OpenAPI |
| Database | PostgreSQL, PostGIS |
| Background work | Redis-compatible queue and worker |
| File storage | S3-compatible object storage |
| Maps | MapLibre GL, OpenStreetMap-compatible providers |
| Authentication | API-managed OIDC sessions; local development auth mode |
| Authorization | Backend-enforced tenant, role, property, and deal permissions |

## Repository map

```text
apps/
  api/       FastAPI modular monolith
  mobile/    React Native + Expo application
  web/       React + Vite CRM
  worker/    Background processing

packages/
  api-client/  Shared API client
  config/      Shared TypeScript configuration
  domain/      Shared domain types and primitives
  ui/          Shared UI package foundation

migrations/   Database configuration and security policies
deploy/       Local/cloud Compose files and environment templates
docs/         Environment conventions and Azure deployment guide
plan/         Product plan, mission, and project resources
```

## Run locally

The local setup guide covers prerequisites, Docker services, migrations, seed data, login, and the optional mobile app:

```bash
./scripts/run-local.sh
```

See [scripts/SETUP.md](./scripts/SETUP.md) for the full instructions. For deployed latest and production environments, start with [deploy/README.md](./deploy/README.md) and the [Azure VM deployment guide](./docs/AZURE_VM_DEPLOYMENT.md).

## Security model

Authentication is delegated to OIDC. Business authorization remains inside the API.

- The local runner starts Keycloak services but selects the built-in development auth mode.
- Production uses a standards-compliant OIDC provider configured with the API callback URL and matching issuer, audience, and client ID.
- The API checks discovery issuer, token signatures, audience, issuer, and login nonce before creating a session.
- The browser receives an HttpOnly session cookie; provider tokens stay server-side.
- Tenant boundaries are enforced in the service layer first and are designed for PostgreSQL row-level security.
- Sensitive documents require explicit permissions.
- Important changes produce audit events.
- Original map files are immutable; derived geometries are versioned.

## Product principles

1. The land parcel is the center of the system.
2. A deal is an acquisition attempt, not the property itself.
3. Preserve history instead of overwriting facts.
4. Human approval remains authoritative for legal and technical verification.
5. Configuration belongs in versioned templates.
6. Mobile field work is a first-class workflow.
7. Cloud, map, and identity providers remain replaceable.
8. Structured data beats memory; audit trails beat assumptions.

## Next milestones

The repository includes a CRM foundation across acquisition, property and inventory, field operations, and project sales. Further product work includes broker self-service, calendar and messaging integrations, OCR, e-signatures, accounting integrations, satellite analysis, richer land-use intelligence, and deeper offline mobile synchronization. Production readiness still depends on configuring the identity provider, database, storage, domains, and secrets for each deployment.

## Status

The product and architecture direction is documented in [`plan/LAND_DEAL_CRM_PLAN.md`](./plan/LAND_DEAL_CRM_PLAN.md). Environment-specific deployment instructions are maintained in `docs/` and `deploy/`; see the links above before setting up a local or cloud environment.

## License

License terms are not yet finalized.
