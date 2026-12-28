#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SKIP_INSTALL=false
NO_SEED=false
RELOAD=false
WEB_ONLY=false
KILL_PORTS=false

usage() {
  cat <<'EOF'
Usage: ./scripts/run-local.sh [options]

Options:
  --skip-install   Skip `pnpm install --frozen-lockfile`
  --no-seed        Skip `scripts/bootstrap_demo.py`
  --reload         Enable uvicorn --reload for backend edits
  --web-only       Start only the Vite web dev server (assumes API is already running)
  --kill-ports     Stop existing processes listening on ports 8000 or 5173 before starting
  -h, --help       Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-install) SKIP_INSTALL=true; shift ;;
    --no-seed) NO_SEED=true; shift ;;
    --reload) RELOAD=true; shift ;;
    --web-only) WEB_ONLY=true; shift ;;
    --kill-ports) KILL_PORTS=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing prerequisite: $1. See scripts/SETUP.md for installation instructions." >&2
    exit 1
  fi
}

check_port() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    local pids
    pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
    if [[ -n "$pids" ]]; then
      if [[ "$KILL_PORTS" == true ]]; then
        echo "Stopping existing process(es) on port $port: $pids"
        # shellcheck disable=SC2086
        kill $pids 2>/dev/null || true
        sleep 1
      else
        echo "Port $port is already in use (PID: $pids). Re-run with --kill-ports to replace it." >&2
        exit 1
      fi
    fi
  fi
}

require_command node
require_command pnpm
require_command curl

node -e 'if (Number(process.versions.node.split(".")[0]) < 20) { console.error("Node.js 20 or newer is required"); process.exit(1) }'

if [[ "$SKIP_INSTALL" == false ]]; then
  echo "Installing JavaScript dependencies..."
  pnpm install --frozen-lockfile
fi

mkdir -p .local-logs

cleanup() {
  trap - EXIT INT TERM
  [[ -n "${API_PID:-}" ]] && kill "$API_PID" 2>/dev/null || true
  [[ -n "${WORKER_PID:-}" ]] && kill "$WORKER_PID" 2>/dev/null || true
  [[ -n "${WEB_PID:-}" ]] && kill "$WEB_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

if [[ "$WEB_ONLY" == true ]]; then
  check_port 5173
  echo "Starting web app only (http://localhost:5173)..."
  VITE_API_BASE_URL="http://localhost:8000" pnpm --filter @landcrm/web dev --host 0.0.0.0 >.local-logs/web.log 2>&1 & WEB_PID=$!
  for attempt in {1..30}; do
    if curl -fsS http://localhost:5173/ >/dev/null 2>&1; then
      break
    fi
    if ! kill -0 "$WEB_PID" 2>/dev/null; then
      echo "Web app exited during startup. Last lines of .local-logs/web.log:" >&2
      tail -n 20 .local-logs/web.log >&2 || true
      exit 1
    fi
    if [[ "$attempt" == 30 ]]; then
      echo "Web app did not become ready within 60 seconds. Check .local-logs/web.log." >&2
      exit 1
    fi
    sleep 2
  done
  echo "Web app is running at http://localhost:5173 (Ctrl+C to stop)."
  wait
fi

require_command docker
require_command python3
python3 -c 'import sys; sys.exit("Python 3.11 or newer is required") if sys.version_info < (3, 11) else None'

if ! docker info >/dev/null 2>&1; then
  echo "Docker is installed but not running. Start Docker Desktop or the Docker daemon, then retry." >&2
  exit 1
fi

check_port 8000
check_port 5173

echo "Starting PostgreSQL/PostGIS, Redis, and Keycloak..."
if docker inspect landcrm-postgres >/dev/null 2>&1 && docker inspect landcrm-redis >/dev/null 2>&1; then
  echo "Reusing existing landcrm containers..."
  for ctr in landcrm-postgres landcrm-redis landcrm-keycloak; do
    if docker inspect "$ctr" >/dev/null 2>&1; then
      docker start "$ctr" >/dev/null
    fi
  done
else
  docker compose up -d
fi

echo "Waiting for PostgreSQL..."
for attempt in {1..60}; do
  if docker exec landcrm-postgres pg_isready -U landcrm -d landcrm >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" == 60 ]]; then
    echo "PostgreSQL did not become ready within 120 seconds. Check: docker compose logs postgres" >&2
    exit 1
  fi
  sleep 2
done

echo "Waiting for Redis..."
for attempt in {1..60}; do
  if docker exec landcrm-redis redis-cli ping 2>/dev/null | grep -q PONG; then
    break
  fi
  if [[ "$attempt" == 60 ]]; then
    echo "Redis did not become ready within 120 seconds. Check: docker compose logs redis" >&2
    exit 1
  fi
  sleep 2
done

if [[ ! -x apps/api/.venv/bin/python ]] || ! PYTHONPATH="$ROOT_DIR/apps/api:$ROOT_DIR/apps/worker" apps/api/.venv/bin/python -c "import alembic, app, landcrm_worker" >/dev/null 2>&1; then
  echo "Creating Python environment..."
  python3 -m venv apps/api/.venv
  apps/api/.venv/bin/pip install --upgrade pip
  apps/api/.venv/bin/pip install -e "apps/api[postgres]" -e apps/worker
fi

export APP_ENV=development
# Keep the local persona chooser by default. Set LOCAL_AUTH_MODE=oidc to test
# the browser's Auth0 bearer-token flow against the local API.
export AUTH_MODE="${LOCAL_AUTH_MODE:-dev}"
export DATABASE_URL="postgresql+psycopg://landcrm:landcrm_dev_password@localhost:5432/landcrm"
export QUEUE_BACKEND=redis
export REDIS_URL="redis://localhost:6379/0"
export PUBLIC_API_URL="http://localhost:8000"
export WEB_APP_URL="http://localhost:5173"
export CORS_ORIGINS='["http://localhost:5173"]'
export STORAGE_BACKEND=local
export STORAGE_LOCAL_ROOT="$ROOT_DIR/.storage"

echo "Applying database migrations..."
apps/api/.venv/bin/alembic -c migrations/alembic.ini upgrade head

if [[ "$NO_SEED" == false ]]; then
  echo "Seeding system defaults, demo company, and sample records..."
  PYTHONPATH="$ROOT_DIR/apps/api:$ROOT_DIR/apps/worker" apps/api/.venv/bin/python scripts/bootstrap_demo.py
fi

UVICORN_ARGS=(app.main:app --host 0.0.0.0 --port 8000)
if [[ "$RELOAD" == true ]]; then
  UVICORN_ARGS+=(--reload)
fi

echo "Starting API, worker, and web app..."
PYTHONPATH="$ROOT_DIR/apps/api" apps/api/.venv/bin/uvicorn "${UVICORN_ARGS[@]}" >.local-logs/api.log 2>&1 & API_PID=$!
PYTHONPATH="$ROOT_DIR/apps/api:$ROOT_DIR/apps/worker" apps/api/.venv/bin/python -m landcrm_worker.main >.local-logs/worker.log 2>&1 & WORKER_PID=$!
VITE_API_BASE_URL="http://localhost:8000" pnpm --filter @landcrm/web dev --host 0.0.0.0 >.local-logs/web.log 2>&1 & WEB_PID=$!

echo "Waiting for API and web app..."
for attempt in {1..30}; do
  if curl -fsS http://localhost:8000/health >/dev/null 2>&1 && curl -fsS http://localhost:5173/ >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "API exited during startup. Last lines of .local-logs/api.log:" >&2
    tail -n 20 .local-logs/api.log >&2 || true
    exit 1
  fi
  if ! kill -0 "$WEB_PID" 2>/dev/null; then
    echo "Web app exited during startup. Last lines of .local-logs/web.log:" >&2
    tail -n 20 .local-logs/web.log >&2 || true
    exit 1
  fi
  if [[ "$attempt" == 30 ]]; then
    echo "The API or web app did not become ready within 60 seconds. Check .local-logs/*.log." >&2
    exit 1
  fi
  sleep 2
done
echo
echo "LandForge CRM is running:"
echo "  Web:      http://localhost:5173"
echo "  API:      http://localhost:8000"
echo "  API docs: http://localhost:8000/api/v1/docs"
echo "  Keycloak: http://localhost:8080"
echo
echo "Development login: developer@example.com"
echo "Demo tenant:       Demo Land Company (demo-land)"
echo "Demo role logins:  tenant-admin@example.com, broker@example.com, sales@example.com, accounts@example.com, builder@example.com"
echo
echo "Logs: .local-logs/api.log, .local-logs/worker.log, .local-logs/web.log"
echo "Press Ctrl+C to stop API, worker, and web. Docker services remain running."
wait
