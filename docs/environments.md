# LandForge — Environment naming reference

This document is the **single source of truth** for how the three runtime
environments are named across every layer of the stack.  Consult this before
adding any new environment-specific configuration, hostname, bucket, or secret.

## Environment-variable naming standard

Use short role-based names for server settings. Do not add a product-name prefix
to every variable:

| Namespace | Used by | Naming rule | Examples |
|-----------|---------|-------------|----------|
| `APP_` | API environment identity | Reserved for app-wide deployment identity | `APP_ENV` |
| No global prefix | API, worker, migration process | Upper snake case; name the setting's role | `DATABASE_URL`, `OIDC_ISSUER`, `SESSION_SECRET` |
| `VITE_` | Browser app at build time | Upper snake case; only values safe to ship to every browser | `VITE_API_BASE_URL`, `VITE_MAP_STYLE_URL` |
| `EXPO_PUBLIC_` | Mobile app at build time | Upper snake case; only public client configuration | `EXPO_PUBLIC_API_BASE_URL` |
| `POSTGRES_` | Local/legacy Docker Compose only | Standard PostgreSQL image settings | `POSTGRES_DB`, `POSTGRES_PASSWORD` |

The suffix should name the value's role, not the environment it belongs to. Keep
environment-specific values in the matching env file. Do not put secrets in
`VITE_` or `EXPO_PUBLIC_` variables: those values are compiled into client apps.
Do not rename established variables casually; code, Compose, scripts, and env
settings use their field names directly, with `APP_ENV` as the explicit name for
the environment selector. The server variables no longer use a `LANDCRM_`
prefix.

## Server configuration catalog

These are the API settings recognized by `apps/api/app/core/config.py` and their
formal meaning. Use the setting name exactly as shown in the environment file.

| Setting suffix | Formal meaning | Typical value / default |
|----------------|-----------------|-------------------------|
| `APP_ENV` | Runtime environment classification | `development`, `staging`, `production` |
| `DATABASE_URL` | Runtime SQLAlchemy database connection | Pooled URL in cloud; local DB URL in development |
| `DATABASE_URL_DIRECT` | Direct database connection for migrations | Optional; migration-only |
| `DB_POOL_SIZE` | Persistent SQL connection pool size | API `5`; worker `2` |
| `DB_MAX_OVERFLOW` | Extra SQL connections above pool size | API `5`; worker `3` |
| `DB_POOL_TIMEOUT` | Seconds to wait for a SQL connection | `30` |
| `CORS_ORIGINS` | JSON array of allowed browser origins | `["https://app.example.com"]` |
| `PUBLIC_API_URL` | Public base URL of the API | `https://api.example.com` |
| `WEB_APP_URL` | Public base URL of the browser app | `https://app.example.com` |
| `RESEND_API_KEY` | Resend transactional email API key; secret, API and worker only | Used for joining/invitation emails (and default if `EMAIL_PROVIDER=auto`) |
| `RESEND_FROM_EMAIL` | Sender address on a verified Resend domain | `LandForge <noreply@example.com>` |
| `BREVO_API_KEY` | Brevo transactional email API key; secret, API and worker only | Unset disables Brevo delivery |
| `BREVO_FROM_EMAIL` | Sender address on a verified Brevo domain | `LandForge <noreply@example.com>` |
| `EMAIL_PROVIDER` | Default email provider (`auto`, `resend`, `brevo`) | `auto` (prefers Resend when configured) |
| `AUTH_MODE` | API authentication mode | `oidc`; `dev` only for local development |
| `OIDC_ISSUER` | Identity provider issuer URL | Provider-specific HTTPS URL |
| `OIDC_AUDIENCE` | Expected API access-token audience | `landcrm-api` |
| `OIDC_WEB_CLIENT_ID` | Browser OIDC client identifier | `landcrm-web` |
| `OIDC_WEB_CLIENT_SECRET` | Confidential browser-client secret, if required | Empty for public clients |
| `OIDC_MOBILE_CLIENT_ID` | Mobile OIDC client identifier | `landcrm-mobile` |
| `OIDC_CLAIM_NAMESPACE` | Namespace used for Auth0 email/name access-token claims | `https://landforge.app/` |
| `OIDC_JWKS_CACHE_SECONDS` | Signing-key cache lifetime in seconds | `3600` |
| `OIDC_SCOPES` | Space-separated OIDC scopes | `openid profile email offline_access` |
| `SESSION_SECRET` | Signing secret for session cookies | Generate with `openssl rand -hex 48` |
| `SESSION_COOKIE_NAME` | Browser session-cookie name | `landcrm_session` |
| `SESSION_COOKIE_SECURE` | Require HTTPS for session cookies; also enables `SameSite=None` for cross-site frontend/API deployments | `true` on public environments |
| `SESSION_TTL_SECONDS` | Session lifetime in seconds | `43200` |
| `STORAGE_BACKEND` | File storage implementation | `local` or `s3` |
| `STORAGE_LOCAL_ROOT` | Local upload directory | `./.storage` |
| `S3_ENDPOINT_URL` | Optional S3-compatible service endpoint | Empty for AWS S3 |
| `S3_BUCKET` | Object-storage bucket name | Unique per environment |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Object-storage credentials | Secret values; provide to API/worker only |
| `S3_REGION` | Object-storage region | `us-east-1` unless provider requires another |
| `PRESIGNED_URL_TTL_SECONDS` | Lifetime of signed file links | `300` |
| `MAX_UPLOAD_BYTES` | Maximum accepted upload size in bytes | `209715200` |
| `QUEUE_BACKEND` / `REDIS_URL` | Background-job transport and connection | `redis` and profile-specific Redis URL |
| `MAP_PROVIDER` | Map-data provider selection | `none` or `osm` |
| `OVERPASS_URL` / `NOMINATIM_URL` | OpenStreetMap service endpoints | Official public endpoints by default |
| `MAP_USER_AGENT` | Identifying HTTP user agent for map requests | `landcrm/0.1` |
| `RATE_LIMIT_PER_MINUTE` | API requests allowed per minute | `300` |
| `DOCUMENT_EXPIRY_REMINDER_DAYS` | Reminder lead time in days | `30` |
| `DEFAULT_CURRENCY` | Default tenant currency code | `INR` |

The deployment examples include required environment-specific values. Optional
settings omitted from an env file use the defaults listed above. The web build
variables and mobile build variables are listed in their respective example
files under `deploy/env/`.

### Transactional email delivery (Resend & Brevo)

Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (and/or `BREVO_API_KEY` and `BREVO_FROM_EMAIL`)
in the API and worker environments. When Resend is configured, initial joining/invitation
emails are sent via Resend; other transactional emails use `EMAIL_PROVIDER` (`auto`
prefers Resend when configured, otherwise falls back to Brevo).
The sender domain or address must be verified in the active provider. Without email
credentials configured, invitations still work as pending CRM records but no email is queued.

### Client build variables

| Variable | Formal meaning | Used by |
|----------|----------------|---------|
| `VITE_API_BASE_URL` | API base URL embedded in the web bundle | Web |
| `VITE_MAP_STYLE_URL` | MapLibre style JSON URL | Web maps |
| `VITE_AUTH0_DOMAIN` | Auth0 tenant domain used by the SPA SDK | Web sign-in |
| `VITE_AUTH0_CLIENT_ID` | Auth0 Single Page Application client ID | Web sign-in |
| `VITE_AUTH0_AUDIENCE` | Auth0 API identifier requested for web access tokens | Web sign-in |
| `EXPO_PUBLIC_API_BASE_URL` | API base URL embedded in the mobile app | Mobile |
| `EXPO_PUBLIC_OIDC_ISSUER` | OIDC issuer URL embedded in the mobile app | Mobile sign-in |
| `EXPO_PUBLIC_OIDC_CLIENT_ID` | Public OIDC client identifier | Mobile sign-in |
| `EXPO_PUBLIC_DEV_AUTH_EMAIL` | Local development identity shortcut | Mobile development only |

The web client uses Auth0 Authorization Code + PKCE and sends short-lived API
access tokens as bearer tokens. The SDK keeps tokens in memory and uses refresh
token rotation. No client secret is embedded in the browser bundle. Local Vite
development without Auth0 build variables keeps the development persona flow.

## Naming map

| Layer    | Layerbase DB name | `APP_ENV` value | Compose profile  | Example public hostname          |
|----------|-------------------|---------------------|------------------|----------------------------------|
| Local    | Docker Postgres   | `development`       | —                | `localhost:5173` / `:8000`       |
| Preprod  | **`latest`**      | **`staging`**       | **`latest`**     | `latest.example.com` / `api-latest.example.com` |
| Live     | **`production`**  | **`production`**    | **`production`** | `app.example.com` / `api.example.com`           |

### Why "latest" ≠ `staging` in the code?

The Layerbase database is named **`latest`** because:

- The Layerbase dashboard has no concept of "staging"; a meaningful human label
  avoids confusion when reading the dashboard.
- It reflects git semantics: `latest` is what's on `main`, the most recent
  merged code.

The app config uses **`APP_ENV=staging`** because:

- `staging` is the well-known semantic (not production, not development).
- The existing production guard in `config.py` already keys off `"production"`.
- "Latest" as an env value would be confusing in logs and error messages.

**Do not use `APP_ENV=latest`.**  The allowed values are
`development | staging | production`.

## Where names appear

| Resource                     | `latest` / preprod value       | `production` value             |
|------------------------------|-------------------------------|-------------------------------|
| Layerbase DB name            | `latest`                      | `production`                  |
| `APP_ENV`                | `staging`                     | `production`                  |
| Docker Compose profile       | `latest`                      | `production`                  |
| Container names              | `landcrm-api-latest`, etc.    | `landcrm-api-production`, etc.|
| API host port                | `127.0.0.1:8001`              | `127.0.0.1:8000`              |
| S3 bucket                    | `landcrm-latest`              | `landcrm-production`          |
| Web build target dir         | `/var/www/landforge-latest`   | `/var/www/landforge`          |
| Env file (gitignored)        | `deploy/env/latest.env`       | `deploy/env/production.env`   |
| Env example (committed)      | `deploy/env/latest.env.example` | `deploy/env/production.env.example` |
| Web env example (committed)  | `deploy/env/web.latest.env.example` | `deploy/env/web.production.env.example` |
| Redis container              | `landcrm-redis-latest`        | `landcrm-redis-production`    |

## Connection URL types (Layerbase)

Each Layerbase DB provides two connection strings:

| Type       | Used by                     | SQLAlchemy URL scheme                   | Note                                 |
|------------|-----------------------------|-----------------------------------------|--------------------------------------|
| **Pooled** | `api-*`, `worker-*`         | `postgresql+psycopg://...?sslmode=require` | Transaction-mode pooler; limited DDL |
| **Direct** | Alembic, one-off CLI        | `postgresql+psycopg://...?sslmode=require` | Full DDL transaction support         |

- Set `DATABASE_URL` to the **pooled** URL in `deploy/env/*.env`.
- Supply the direct URL only to Alembic migration runs, as
  `DATABASE_URL` for that one-off process. Never mount a direct database
  URL on the long-running `api` or `worker` containers.

## Security guards (config validators)

`apps/api/app/core/config.py` enforces these rules at startup:

| Condition                                       | Rule enforced                                             |
|-------------------------------------------------|-----------------------------------------------------------|
| `APP_ENV=production`                        | No dev auth; strong session secret; secure cookies        |
| `APP_ENV=staging` + `PUBLIC_API_URL` is not localhost | Same rules as production (staging on public HTTPS) |
| `APP_ENV=development` or localhost staging  | No restrictions (local dev flow)                          |

## Local development

Local development is unchanged.  Use the repo-root `docker-compose.yml` which
starts a local Postgres (PostGIS), Redis, and Keycloak.  The `.env` file at the
repo root sets `APP_ENV=development`.

```bash
docker compose up -d
bash scripts/run-local.sh
```

See `scripts/SETUP.md` for the full local-dev walkthrough.
