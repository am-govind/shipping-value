# LandForge CRM — Local Setup

This guide takes a fresh clone from prerequisites to a running local workspace. The runner installs repository dependencies, starts Docker services, applies database migrations, seeds demo data, and launches the API, worker, and web app.

## Prerequisites

Install:

- Docker Desktop (macOS/Windows) or Docker Engine with the Compose plugin (Linux)
- Node.js 20 or newer
- pnpm 9
- Python 3.11 or newer
- `curl`

Start Docker and confirm it is available:

```bash
docker info
docker compose version
node --version
pnpm --version
python3 --version
```

For macOS with Homebrew:

```bash
brew install node pnpm python@3.11
brew install --cask docker
open -a Docker
```

## Clone and start

```bash
git clone https://github.com/am-govind/crm-real-estate.git
cd crm-real-estate
./scripts/run-local.sh
```

On the first run, the script installs JavaScript and Python dependencies, starts PostgreSQL/PostGIS, Redis, and Keycloak in Docker, applies Alembic migrations, seeds the demo workspace, then starts the API, background worker, and web app. Later runs reuse the installed dependencies and database volume, and the seed step is safe to repeat.

The local runner uses the built-in development authentication mode. The Keycloak container is available for provider development, but is not required for the seeded demo login.

### Windows 11

Install Docker Desktop with the WSL 2 backend, Node.js 20 or newer, pnpm 9, Python 3.11 or newer (including the Python Launcher), and Git. Start Docker Desktop and open PowerShell in the cloned repository. Confirm the tools are available:

```powershell
docker info
docker compose version
node --version
pnpm --version
py -3 --version
```

Run the Windows PowerShell runner from the repository root:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\run-local.ps1
```

To start only PostgreSQL/PostGIS and Redis, apply migrations, and seed demo data without launching the API, worker, web app, or Keycloak, run:

```powershell
.\scripts\run-local.ps1 -DatabaseOnly
```

The execution policy change applies only to the current PowerShell window. The full runner performs the same dependency installation, Docker startup, database migration, demo seeding, and service startup as `run-local.sh`. It writes service output to `.local-logs\`; error output is in matching `*.error.log` files. Press `Ctrl+C` to stop the API, worker, and web processes; Docker services stay running. Database-only mode needs Docker and Python but does not require Node.js or pnpm.

If the `py` launcher is unavailable, add Python 3.11+ to `PATH`; the runner falls back to `python`. On Windows, local Python dependencies are installed in `apps\api\.venv\Scripts\python.exe`.

## Open the workspace

| Service | URL |
|---|---|
| Web CRM | http://localhost:5173 |
| API | http://localhost:8000 |
| API documentation | http://localhost:8000/api/v1/docs |
| Keycloak | http://localhost:8080 |

Open the login flow:

```text
http://localhost:8000/auth/login?return_to=http://localhost:5173/
```

The local development login has no password. On the login screen, choose one of the seeded personas below. The seeded tenant is **Demo Land Company** (`demo-land`) with the **Bhopal Branch** (`BPL-CENTRAL`).

| Login | Role | Use it to check |
|---|---|---|
| `developer@example.com` | Software administrator | Platform tenant setup and tenant administrator access; tenant admins control users and roles inside their own company |
| `tenant-admin@example.com` | Tenant administrator | Company wide records, branch creation, member assignment, branch switcher, and branch KPI breakdown |
| `broker@example.com` | Broker / branch manager | Bhopal Branch records and assigning project units to salespeople |
| `sales@example.com` | Salesperson | Own leads and deals, branch visits and tasks, and restricted unit inventory |
| `accounts@example.com` | Accounts / finance | Branch scoped payment and billing access |
| `builder@example.com` | Builder | Cross branch acquisition and project conversion access |

The salesperson role replaces the old seeded `sales` role for `sales@example.com`. The broker and accounts personas belong to Bhopal Branch; the builder has company wide scope. The seed assigns units `A-204` and `C-102` to the salesperson. Since at least one unit assignment exists, the salesperson sees only those assigned units; the broker sees all units in the branch. The broker can assign or remove unit assignments from **Project sales → Projects & units → Manage assignments**.

The seed is idempotent. Rerun `./scripts/run-local.sh` to reconcile these personas, branch membership, sample records, and demo inventory assignments after database migrations.

The repeatable demo dataset includes:

- Tenant roles and sample developer, tenant admin, broker, salesperson, accounts, and builder users
- Madhya Pradesh/Bhopal geography, co-owners, a parcel, and 15 synthetic acquisition deals distributed across workflow stages and a closed-lost outcome, alongside the original active and closed-won examples
- Workflow stages, due diligence, tasks, visits, and payment history
- A sample document stored under `.storage/`, an approved parcel inventory revision, map geometry, nearby features, and a deal score
- A closed-won deal converted to a residential project, broker and attributed leads, available/reserved/booked/sold units, an active 48-hour reservation awaiting review, construction milestones, demand notes, and an approved partial buyer receipt

All sample names, documents, and payment records are synthetic and for local development only.

## Optional mobile app

The local runner does not start Expo. In another terminal:

```bash
EXPO_PUBLIC_API_BASE_URL=http://localhost:8000 pnpm dev:mobile
```

For a physical phone, replace `localhost` with the computer's LAN IP address.

## Logs and stopping services

The runner writes logs to `.local-logs/api.log`, `.local-logs/worker.log`, and `.local-logs/web.log`. It keeps the terminal attached; press `Ctrl+C` to stop the API, worker, and web processes. PostgreSQL, Redis, and Keycloak remain running in Docker.

Stop the Docker services while preserving data:

```bash
docker compose stop
```

Start them again with `docker compose up -d` or rerun the local runner.

To permanently remove the local database and Redis volumes:

```bash
docker compose down -v
```

This removes local database and queue data. The `.storage/` directory and installed dependencies are kept.

## Troubleshooting

- If Docker is stopped, start Docker Desktop or the Docker daemon and rerun the script.
- If a service fails during startup, inspect `.local-logs/api.log`, `.local-logs/worker.log`, and `.local-logs/web.log`.
- If PostgreSQL or Redis times out, inspect `docker compose logs postgres redis`.
- If dependencies changed, rerun `pnpm install --frozen-lockfile` and `apps/api/.venv/bin/pip install -e "apps/api[postgres]" -e apps/worker`.
- If the database is missing a migration, rerun `apps/api/.venv/bin/alembic -c migrations/alembic.ini upgrade head` from the repository root.

For the production environment, see [the deployment guide](../docs/AZURE_VM_DEPLOYMENT.md) and [deployment operations](../deploy/README.md).
