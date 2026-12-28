# deploy/README.md

# LandForge — Cloud Deployment (Layerbase + Single VM)

This directory contains everything needed to run two fully isolated stacks —
**latest** (preprod) and **production** — on a single VM using Docker Compose
profiles and [Layerbase](https://layerbase.io) managed Postgres databases.

For local development, use `docker-compose.yml` at the repo root (local Postgres + Redis, `APP_ENV=development`).

## Naming map (source of truth)

| Layer    | Layerbase DB name | `APP_ENV` | Compose profile | Typical public hostname  |
|----------|-------------------|---------------|-----------------|--------------------------|
| Local    | Docker Postgres   | `development` | —               | `localhost:5173` / `:8000` |
| Preprod  | **`latest`**      | **`staging`** | **`latest`**    | e.g. `latest.example.com` |
| Live     | **`production`**  | **`production`** | **`production`** | e.g. `app.example.com`  |

> **Naming note:** The Layerbase database is called `latest`, but the app env is `staging`.
> This avoids confusion with the git branch `main` / `latest` tags while keeping the
> Layerbase dashboard label meaningful.

See `docs/environments.md` for the full naming rationale.

## Architecture

```
Single VM
├── profile: latest
│   ├── api-latest        (port 127.0.0.1:8001 → container :8000)
│   ├── worker-latest
│   └── redis-latest      (internal only)
└── profile: production
    ├── api-production    (port 127.0.0.1:8000 → container :8000)
    ├── worker-production
    └── redis-production  (internal only)

Layerbase (external)
├── DB: latest     (pooled + direct URLs)
└── DB: production (pooled + direct URLs)
```

Caddy (or nginx) on the same VM terminates TLS and routes hostnames to the
correct loopback port.

## Prerequisites

1. A VM running Ubuntu 22.04/24.04 with Docker Engine + Compose plugin.
2. Two Layerbase databases created: `latest` and `production`.
3. Both **pooled** and **direct** connection URLs saved for each DB.
4. Domain DNS pointing at the VM's static IP.

## Setup

### 1. Clone the repo and enter the app directory

```bash
git clone https://github.com/am-govind/crm-real-estate.git /opt/landforge/app
cd /opt/landforge/app
```

### 2. Create env files

```bash
cp deploy/env/latest.env.example     deploy/env/latest.env
cp deploy/env/production.env.example deploy/env/production.env
```

Edit each file and fill in:

- `DATABASE_URL` — Layerbase **pooled** URL for that DB
- `SESSION_SECRET` — generate with `openssl rand -hex 48`
- `PUBLIC_API_URL`, `WEB_APP_URL`, `CORS_ORIGINS`
- OIDC issuer, audience, web client ID, and optional client secret
- S3 bucket names (`landcrm-latest` vs `landcrm-production`)

> **Security:** `deploy/env/*.env` files are gitignored. Keep them on the VM only.
> Keep the Layerbase direct URL out of these files; Compose injects these files into
> every API and worker container. Supply the direct URL only to migration commands.
> Staging (latest) running on a public HTTPS hostname enforces the same session-secret
> and secure-cookie rules as production — the app will refuse to start with weak defaults.

### 3. Run migrations (always using the direct URL)

Run Alembic as a one-off against each DB **before** starting the services:

```bash
# latest DB
DATABASE_URL='<direct-latest-url>' \
  docker compose -f deploy/compose.cloud.yml --profile latest \
  run --rm --no-deps -e DATABASE_URL api-latest \
  alembic -c migrations/alembic.ini upgrade head

# production DB
DATABASE_URL='<direct-production-url>' \
  docker compose -f deploy/compose.cloud.yml --profile production \
  run --rm --no-deps -e DATABASE_URL api-production \
  alembic -c migrations/alembic.ini upgrade head
```

Alternatively, export the direct URL as `DATABASE_URL` in the shell and run:

```bash
export DATABASE_URL='<direct-latest-url>'
docker compose -f deploy/compose.cloud.yml --profile latest \
  run --rm --no-deps -e DATABASE_URL api-latest alembic -c migrations/alembic.ini upgrade head
```

The migration process receives the direct URL under the same canonical setting
`DATABASE_URL`; the app's `DATABASE_URL_DIRECT` override is also
supported for one-off runs, but is intentionally absent from runtime env files.

### 4. Start the stacks

```bash
# Start latest (preprod)
docker compose -f deploy/compose.cloud.yml --profile latest up -d

# Start production
docker compose -f deploy/compose.cloud.yml --profile production up -d
```

Check that all services are healthy:

```bash
docker compose -f deploy/compose.cloud.yml ps
docker compose -f deploy/compose.cloud.yml logs --tail=50 api-latest api-production
```

### 5. Seed and bootstrap (latest only)

```bash
docker compose -f deploy/compose.cloud.yml --profile latest \
  run --rm api python -m app.cli seed

docker compose -f deploy/compose.cloud.yml --profile latest \
  run --rm api python -m app.cli create-tenant \
  --name "Example Land Team" --slug example-land --admin-email admin@example.com
```

> **Never** auto-seed production.

The `seed` command also promotes `sagarnain0806@gmail.com` and
`amgovindmishra@gmail.com` to system administrators after each account has
completed a verified OIDC sign-in. If either account has not signed in with a
verified email yet, the command reports that account; have the person sign in
and rerun `seed`. Their verified email is read from the validated OIDC ID token.

### 6. Build and deploy the web frontends

Each profile needs a **separate built artifact** because `VITE_*` variables are
compiled in at build time. For the Auth0 SPA bearer-token settings and required
Post Login Action, follow [Auth0 bearer setup](../docs/AUTH0_BEARER_SETUP.md).

```bash
# latest web build
cp deploy/env/web.latest.env.example apps/web/.env.production.local
# edit apps/web/.env.production.local with real values, then:
pnpm install --frozen-lockfile
pnpm --filter @landcrm/web build
sudo rsync -a --delete apps/web/dist/ /var/www/landforge-latest/

# production web build
cp deploy/env/web.production.env.example apps/web/.env.production.local
# edit with production values, then:
pnpm --filter @landcrm/web build
sudo rsync -a --delete apps/web/dist/ /var/www/landforge/
```

### 7. Configure Caddy (or nginx)

Example `Caddyfile` excerpt for dual profiles on one VM:

```caddyfile
# Preprod
latest.example.com {
    encode zstd gzip
    handle /api/*  { reverse_proxy 127.0.0.1:8001 }
    handle /auth/* { reverse_proxy 127.0.0.1:8001 }
    handle /health { reverse_proxy 127.0.0.1:8001 }
    handle /ready  { reverse_proxy 127.0.0.1:8001 }
    handle {
        root * /var/www/landforge-latest
        try_files {path} /index.html
        file_server
    }
}

# Production
app.example.com {
    encode zstd gzip
    handle /api/*  { reverse_proxy 127.0.0.1:8000 }
    handle /auth/* { reverse_proxy 127.0.0.1:8000 }
    handle /health { reverse_proxy 127.0.0.1:8000 }
    handle /ready  { reverse_proxy 127.0.0.1:8000 }
    handle {
        root * /var/www/landforge
        try_files {path} /index.html
        file_server
    }
}
```

### 8. Keep Layerbase free-tier DBs awake (optional)

Free Layerbase databases hibernate after 15 minutes of inactivity.  Add a cron
on the VM to prevent wake latency:

```bash
# /etc/cron.d/landforge-keepalive
*/10 * * * * root curl -sf https://api-latest.example.com/ready  > /dev/null 2>&1
*/10 * * * * root curl -sf https://api.example.com/ready         > /dev/null 2>&1
```

---

## Schema promotion workflow

```
1. Merge code → deploy latest profile (api + worker rebuilt and restarted)
2. alembic upgrade head on latest  (direct URL)
3. Test on latest web/API
4. alembic upgrade head on production  (direct URL)
5. docker compose --profile production up -d --build api-production worker-production
```

**No data is copied from latest → production.**  Only schema is promoted via the
same Alembic migration files applied to each DB independently.

## Update workflow

```bash
cd /opt/landforge/app
git pull --ff-only

# Run migrations first (if any new migration files)
# <see §3 above>

# Rebuild and restart latest
docker compose -f deploy/compose.cloud.yml --profile latest up -d --build

# After validating latest, rebuild and restart production
docker compose -f deploy/compose.cloud.yml --profile production up -d --build
```

## Useful commands

```bash
# Status
docker compose -f deploy/compose.cloud.yml ps

# Logs
docker compose -f deploy/compose.cloud.yml logs --tail=100 api-latest worker-latest

# Health checks
curl -sf http://127.0.0.1:8001/ready   # latest
curl -sf http://127.0.0.1:8000/ready   # production

# Stop a profile without removing volumes
docker compose -f deploy/compose.cloud.yml --profile latest stop

# NEVER use docker compose down -v in production — removes named volumes (data loss)
```

## Connection pool budgets

Each Layerbase free-tier database has a 20-connection cap.

| Service         | `DB_POOL_SIZE` | `DB_MAX_OVERFLOW` | Max connections |
|-----------------|------------------------|---------------------------|-----------------|
| `api-*`         | 5                      | 5                         | 10              |
| `worker-*`      | 2                      | 3                         | 5               |
| Alembic one-off | N/A (NullPool)         | —                         | 1               |
| **Total**       |                        |                           | **≤ 16 / 20**   |

Adjust values in `compose.cloud.yml` under each service's `environment:` block.

## Relation to docker-compose.prod.yml

`docker-compose.prod.yml` at the repo root is **deprecated** in favour of
`deploy/compose.cloud.yml`.  It bundled a local Postgres and a single stack
without profiles; `deploy/compose.cloud.yml` supersedes it with two isolated
profiles connecting to Layerbase.  See the deprecation notice in
`docker-compose.prod.yml`.
