# Deploy LandForge to an Azure VM from scratch

This guide takes a first-time VM deployer from an empty Azure resource group to a running LandForge web app and API. It follows the files in this repository today. Read the status and the authentication check before creating resources: the current repo is close to a single-VM deployment, but the browser and API now use the same generic OIDC provider through an API-managed session.

For a quick diagram and the short checklist, see [Lesson 1](../lessons/0001-ship-landforge-on-azure-vm.html) and the [quick reference](../reference/azure-vm-deploy-quick-reference.html).

## 1. What is in the repo today

| Component | Current repo state | What deployment must do |
|---|---|---|
| API | FastAPI in `apps/api`; production Compose builds it with the root `Dockerfile` | Configure public URLs, secrets, auth issuer and CORS; run migrations before use |
| Worker | `apps/worker`; included in production Compose | Start it with the API so Redis jobs are consumed |
| Database | PostgreSQL 16 with PostGIS image, named volume | Keep its named volume and back it up |
| Queue | Redis 7, named volume | Keep it private; it can be recreated, but the volume is already declared |
| Web | React/Vite in `apps/web` | Build the static site with production `VITE_*` values and serve it |
| TLS and domain | Not included in Compose | Point a domain at a static Azure IP and use a TLS reverse proxy such as Caddy |
| Schema/data bootstrap | Alembic migrations and `app.cli` commands exist | Run migrations, seed system data and create the first tenant manually |
| File uploads | Local storage by default; production Compose does not mount a storage volume | Add and back up a persistent upload volume, or configure compatible S3 storage |
| Authentication | Browser uses Auth0 Authorization Code + PKCE and sends API bearer tokens | Register the web origin and configure the API audience, issuer, and namespaced claims |

The production Compose file already requires `POSTGRES_PASSWORD`, `SESSION_SECRET`, `CORS_ORIGINS`, `PUBLIC_API_URL`, `WEB_APP_URL`, and `OIDC_ISSUER`. It does not start the web app. It also publishes API port 8000 on the VM's interfaces until you change the port binding below.

### Authentication configuration

The web app uses the Auth0 SPA SDK with Authorization Code + PKCE. Auth0 access tokens are held in memory and sent to the API as bearer tokens. The API validates token signature, issuer, audience, and expiry before resolving user identity and permissions. Keep development auth disabled in public environments.

For the web SPA, register the web origin as the callback, logout, and web origin URL. The API's legacy OIDC callback is separate and is not used by the SPA bearer flow. The Auth0 SPA SDK returns to the web origin after authentication.

```text
https://crm.example.com
```

Configure `OIDC_ISSUER` to the exact Auth0 issuer and `OIDC_AUDIENCE` to the Auth0 API Identifier. The Auth0 SPA must request that audience. Add the Auth0 Post Login Action described in [Auth0 bearer setup](./AUTH0_BEARER_SETUP.md) so tokens include verified email and name claims. Check `GET /api/v1/me` after sign-in to confirm the bearer token works.

## 2. Prepare the values before opening Azure

Write these in a password manager or a private deployment note. Never put passwords, private keys, OIDC client secrets or production `.env` contents into Git, chat, screenshots or shell history.

| Name | Example shape | Where to get or create it | Where it goes |
|---|---|---|---|
| Azure region | `Central India` | Choose a region close to users and check VM-size availability in the portal | VM creation |
| Resource group | `rg-landforge-prod` | You choose a name | VM and networking resources |
| VM name | `vm-landforge-prod` | You choose a name | Azure portal and SSH command |
| Linux user | `azureuser` | Set during VM creation | SSH command |
| SSH private key path | `~/.ssh/landforge-azure.pem` | Download once when Azure creates the key pair; store safely on your computer | SSH `-i` option; never copy the private key to the VM or Git |
| Static public IPv4 | e.g. `20.10.20.30` | VM networking / Public IP resource after creation; set allocation to Static | DNS A record and browser |
| Domain | `crm.example.com` | A domain you own or control | DNS, Caddy, OIDC redirect settings and `.env` |
| Git repository URL | `https://github.com/am-govind/crm-real-estate.git` | The current repo's setup guide | `git clone` on VM |
| Database password | 64 hexadecimal characters below | Generate on the VM with `openssl rand -hex 32` | VM `.env` as `POSTGRES_PASSWORD` |
| Session secret | 96 hexadecimal characters below | Generate on the VM with `openssl rand -hex 48` | VM `.env` as `SESSION_SECRET` |
| OIDC issuer, audience and client ID | Provider-specific URLs/IDs | The identity provider's application and OIDC discovery settings | VM `.env`; register `https://api.example.com/auth/callback` |
| First tenant name and slug | e.g. `Example Land Team`, `example-land` | You choose these | `app.cli create-tenant` |

The browser build needs no OIDC client secret. Keep any confidential OIDC client secret in the API environment only.

## 3. Create the Azure VM and network rules

1. Sign in to [Azure portal](https://portal.azure.com/) with the subscription that should own this environment.
2. Search for **Virtual machines** → **Create** → **Azure virtual machine**.
3. In **Project details**, choose your subscription and create the resource group, such as `rg-landforge-prod`.
4. In **Instance details**, enter a VM name, select a region, and select **Ubuntu Server 22.04 LTS** or **24.04 LTS**. Choose an x64/AMD64 size. For an initial small environment, start around 2 vCPU and 8 GB RAM if that size is available and affordable; workload, map processing and uploads may need more. Check current regional availability and pricing in Azure before selecting.
5. In **Administrator account**, choose **SSH public key**, set Linux username `azureuser`, and let Azure generate a new key pair. Download the private key and keep it safe. If you lose it, you may need to repair VM access; Azure does not re-download your private key.
6. In **Inbound port rules**, allow SSH (22) for now. Restrict its source to your home/office public IP in the VM's Network Security Group (NSG) after creation. Do not open database or Redis ports.
7. Review and create the VM.
8. In the VM's **Networking** page, edit its NSG inbound rules. Allow:
   - TCP 22 from **your current public IP only** (use the portal's “My IP address” option if offered).
   - TCP 80 from `Any` for HTTP and certificate validation/redirects.
   - TCP 443 from `Any` for HTTPS.
   - No public inbound rules for 5432 (PostgreSQL), 6379 (Redis), or 8000 (API). The API will be reached through Caddy on the VM.
9. In the attached Public IP resource, set **Assignment** to **Static**. Copy the IPv4 address. A static address prevents DNS from pointing at a stale address after VM changes.

Azure's official [Linux VM quickstart](https://learn.microsoft.com/azure/virtual-machines/linux/quick-create-portal?tabs=ubuntu) shows the portal flow and SSH key connection. Azure explains [public IPs and NSG rules](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/tutorial-virtual-network).

### Connect from your Mac or Linux terminal

On your own computer (not the VM), set the downloaded key's permissions and connect. Replace the path, username and IP with your values:

```bash
chmod 400 ~/.ssh/landforge-azure.pem
ssh -i ~/.ssh/landforge-azure.pem azureuser@20.10.20.30
```

The first connection asks whether to trust the server fingerprint. Verify it in Azure's VM connection details when possible, then type `yes`. A successful prompt will look like `azureuser@vm-landforge-prod:~$`. From this point, commands are run **on the VM** unless the guide says “on your own computer.”

## 4. Point the domain at the VM

At the company where the domain's DNS is managed, create:

| Record type | Host/name | Value |
|---|---|---|
| A | `crm` | The VM's static public IPv4, for example `20.10.20.30` |

If the domain is `example.com`, the `crm` host becomes `crm.example.com`. For a root domain, the host field may be `@`. Do not create the A record until you have the static IP. Allow time for DNS propagation, then on your computer check `nslookup crm.example.com`; the answer should contain the Azure IP. Azure's [custom domain guide](https://learn.microsoft.com/en-us/azure/dns/dns-custom-domain) describes A records for static IPs.

## 5. Install Docker and get the code

On the VM, update Ubuntu and install a few utilities:

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install -y ca-certificates curl git openssl rsync
```

Install Docker Engine and the Compose plugin using Docker's maintained [Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/). Follow the repository setup steps there rather than using an old one-line installer copied from a blog. Verify both commands:

```bash
sudo docker version
sudo docker compose version
```

For the examples below, use `sudo docker` so a new Linux user does not need to be added to Docker's privileged group. Docker notes that group membership grants root-level privileges.

Clone the repository:

```bash
sudo mkdir -p /opt/landforge
sudo chown "$USER":"$USER" /opt/landforge
git clone https://github.com/am-govind/crm-real-estate.git /opt/landforge/app
cd /opt/landforge/app
```

If the repository is private, use a GitHub deploy key or another approved read-only checkout method. Do not put a GitHub personal access token in the clone URL because it can be saved in shell history.

## 6. Configure the production environment

Create the production environment file **on the VM**. It is read by Compose from the current directory. It is not the same as Vite's build-time variables, which are supplied later while building the frontend.

```bash
cd /opt/landforge/app
sudo -u "$USER" sh -c 'umask 077; touch .env'
chmod 600 .env
openssl rand -hex 32
openssl rand -hex 48
```

Run the two `openssl` commands and copy each output into the matching secret field below. Create or edit `.env` with `nano .env`; replace every `<...>` value, remove the angle brackets, then save with **Ctrl+O**, Enter, **Ctrl+X**. Don't paste the generated secrets into this guide or commit the file.

```dotenv
# Compose's PostgreSQL container settings
POSTGRES_DB=landcrm
POSTGRES_USER=landcrm
POSTGRES_PASSWORD=<64-hex-character-output-from-openssl-rand-hex-32>

# API settings; the LANDCRM_ prefix is required by apps/api/app/core/config.py
APP_ENV=production
SESSION_SECRET=<96-hex-character-output-from-openssl-rand-hex-48>
SESSION_COOKIE_SECURE=true
CORS_ORIGINS=["https://crm.example.com"]
PUBLIC_API_URL=https://crm.example.com
WEB_APP_URL=https://crm.example.com

# Auth values come from the exact OIDC provider configured for this app.
OIDC_ISSUER=https://<provider-issuer-url>
OIDC_AUDIENCE=landcrm-api
OIDC_WEB_CLIENT_ID=<provider-client-id>
OIDC_WEB_CLIENT_SECRET=

# The Compose file uses Redis for background work.
QUEUE_BACKEND=redis

# Local storage is acceptable only when the named Docker volume is added below
# and included in backups.
STORAGE_BACKEND=local
STORAGE_LOCAL_ROOT=/var/lib/landcrm/uploads
```

The `CORS_ORIGINS` value is JSON: keep the brackets and double quotes. The origin is scheme + host with no path and no trailing slash. The session secret protects signed session cookies; the production config rejects the known weak default and rejects insecure cookies. Do not set `AUTH_MODE=dev`.

### Make the production Compose file persist uploads and keep API port private

The tracked `docker-compose.prod.yml` currently maps API port 8000 to all VM interfaces and does not mount the local upload directory. Edit it on the VM:

```bash
nano docker-compose.prod.yml
```

In the `api` service, replace:

```yaml
    ports:
      - "8000:8000"
```

with a loopback-only binding, and add a storage volume mount:

```yaml
    ports:
      - "127.0.0.1:8000:8000"
    volumes:
      - landcrm_uploads:/var/lib/landcrm/uploads
```

Add the same `volumes` mount under `worker` (the worker also processes file jobs):

```yaml
    volumes:
      - landcrm_uploads:/var/lib/landcrm/uploads
```

The Compose file passes only explicitly listed variables into containers. In both the `api` and `worker` `environment:` sections, add these mappings so the values from `.env` reach the application:

```yaml
      STORAGE_BACKEND: ${STORAGE_BACKEND:-local}
      STORAGE_LOCAL_ROOT: ${STORAGE_LOCAL_ROOT:-/var/lib/landcrm/uploads}
```

Without these mappings, Compose can read the values for interpolation, but the API and worker would continue using the image's default `./.storage` path, which is outside the mounted upload volume.

At the bottom of the file, add `landcrm_uploads:` alongside the existing `landcrm_postgres_data:` and `landcrm_redis_data:` declarations:

```yaml
volumes:
  landcrm_postgres_data:
  landcrm_redis_data:
  landcrm_uploads:
```

Keep indentation aligned with the existing file. The bind now allows Caddy on the same VM to reach API port 8000 while the internet cannot connect to that port directly. The named upload volume survives ordinary container replacement. It is still on the VM's disk, so it is not a backup by itself.

Check the Compose configuration before starting services:

```bash
sudo docker compose -f docker-compose.prod.yml config --quiet
```

If it reports a missing variable, check the spelling in `.env`, the current directory, and the `LANDCRM_` prefix.

## 7. Start services, migrate, and seed the database

Start just the database and Redis first:

```bash
sudo docker compose -f docker-compose.prod.yml up -d postgres redis
sudo docker compose -f docker-compose.prod.yml ps
```

Wait until both show as running. Apply database migrations from the API image. Alembic configuration and migration files live at the repository root under `migrations/`:

```bash
sudo docker compose -f docker-compose.prod.yml run --rm api \
  alembic -c migrations/alembic.ini upgrade head
```

Then start the API and worker:

```bash
sudo docker compose -f docker-compose.prod.yml up -d --build api worker
sudo docker compose -f docker-compose.prod.yml ps
sudo docker compose -f docker-compose.prod.yml logs --tail=100 api worker
```

Check API readiness from the VM. Port 8000 is bound to localhost after the change above:

```bash
curl --fail http://127.0.0.1:8000/health
curl --fail http://127.0.0.1:8000/ready
```

Expected bodies are `{"status":"ok"}` and `{"status":"ready"}`. `/ready` confirms the API can query PostgreSQL. `/health` alone only confirms that the process responds.

Seed built-in document classes and the default workflow:

```bash
sudo docker compose -f docker-compose.prod.yml run --rm api python -m app.cli seed
```

Create the initial tenant (workspace). Choose a lowercase slug made of letters, numbers and hyphens. The email becomes the invited administrator address:

```bash
sudo docker compose -f docker-compose.prod.yml run --rm api \
  python -m app.cli create-tenant \
  --name "Example Land Team" \
  --slug example-land \
  --admin-email admin@example.com
```

The command prints a tenant ID; save it privately. This creates a pending invitation record; the repository does not configure an email sender, so it does not send an email. Create the user in the configured identity provider using the same verified email address, then sign in. When the API provisions that verified email, it automatically accepts the matching invitation and grants the `tenant_admin` role. Do not run `scripts/bootstrap_demo.py` in a real tenant: it creates demo data.

The API's `system-admin` command can only promote a user after that identity has signed in once and been provisioned. Do not make this the only way to grant tenant access; the tenant invitation/membership flow is the expected mechanism.

## 8. Build the web app with production values

The repository's `apps/web` app is a Vite static site. The production Compose file does not build or serve it. Build it on the VM and serve the generated `apps/web/dist` directory with Caddy in the next section.

Install a supported Node.js LTS release using the official [Node.js download page](https://nodejs.org/en/download), then install the exact package manager version declared in the root `package.json` (`pnpm@9.12.0`):

```bash
npm install --global pnpm@9.12.0
node --version
pnpm --version
```

Go to the repo root and provide Vite's public settings for the build. The browser uses the API's OIDC session and needs no identity-provider keys.

```bash
cd /opt/landforge/app
export VITE_API_BASE_URL="https://crm.example.com"
export VITE_MAP_STYLE_URL="https://demotiles.maplibre.org/style.json"
pnpm install --frozen-lockfile
pnpm --filter @landcrm/web build
```

The build should complete without a TypeScript or Vite error and create `apps/web/dist/index.html`. Vite does not read server environment values as `VITE_*` values.

Install the built files into a stable web root:

```bash
sudo mkdir -p /var/www/landforge
sudo rsync -a --delete apps/web/dist/ /var/www/landforge/
```

`--delete` removes stale generated assets from the target. Use it only with the exact destination shown.

## 9. Install Caddy for HTTPS and reverse proxying

Caddy serves the static web files, forwards `/api/...` and `/auth/...` requests to the API, and obtains a public TLS certificate after DNS and ports 80/443 are correct. Install it using the official [Caddy installation instructions](https://caddyserver.com/docs/install).

Create `/etc/caddy/Caddyfile` with your actual domain and email:

```caddyfile
crm.example.com {
    encode zstd gzip

    handle /api/* {
        reverse_proxy 127.0.0.1:8000
    }

    handle /auth/* {
        reverse_proxy 127.0.0.1:8000
    }

    handle /health {
        reverse_proxy 127.0.0.1:8000
    }

    handle /ready {
        reverse_proxy 127.0.0.1:8000
    }

    handle {
        root * /var/www/landforge
        try_files {path} /index.html
        file_server
    }
}
```

The `/api/*` route preserves the `/api/v1` prefix that the web API client calls. The `/auth/*` route is needed for the API's OIDC callback and logout routes. SPA fallback sends browser routes such as `/properties` to `index.html` instead of returning a file-not-found error.

Validate and reload Caddy:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo systemctl status caddy --no-pager
```

If Caddy cannot obtain a certificate, check DNS A record, static IP, and NSG plus Ubuntu firewall access for both 80 and 443. Read `sudo journalctl -u caddy --since today` for its exact error. See [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) for certificate requirements.

If Ubuntu's UFW firewall is enabled, allow SSH, HTTP and HTTPS and enable it only after confirming the SSH rule:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw status verbose
```

The Azure NSG and Ubuntu firewall are separate gates; both need to allow the web traffic. Never add rules for 5432, 6379 or 8000.

## 10. Configure OIDC and prove sign-in

In Auth0, register a Single Page Application and allow the exact web origin in callback, logout, and web-origin settings. Configure `OIDC_ISSUER` to the exact issuer in Auth0 discovery and `OIDC_AUDIENCE` to the Auth0 API Identifier. Set `VITE_AUTH0_DOMAIN`, `VITE_AUTH0_CLIENT_ID`, and `VITE_AUTH0_AUDIENCE` in the web build environment, and configure the Post Login Action described in [Auth0 bearer setup](./AUTH0_BEARER_SETUP.md).

Sign in to `https://crm.example.com`. In browser developer tools, check that `GET /api/v1/me` succeeds with an `Authorization: Bearer` header. API logs should not show issuer, audience, or signing-key validation errors.

For email-verification sync troubleshooting, each completed OIDC callback logs a safe `auth.email_verification_sync` event. It records whether the ID token contained `email` and `email_verified`, the verification claim's type/value, and the database value after SQLAlchemy flushes and reloads the user row. It never logs the token, email address, or provider subject. After a fresh sign-in, inspect it on the VM:

```bash
sudo docker logs --since 10m landcrm-api-latest 2>&1 | grep 'auth.email_verification_sync'
```

If `email_verified_claim_present` is false, check the requested `email` scope and Auth0's token claims. If the claim is present and true but `email_verified_after_flush` is false, investigate the deployed API/database path, including triggers and whether the API points at the same database you inspected. No event means this API image hasn't emitted the diagnostic yet, or the callback failed before user sync completed. A successful callback response also confirms the surrounding transaction committed.

## 11. First working-state checklist

From your computer, verify the public endpoints:

```bash
curl -I https://crm.example.com/
curl -i https://crm.example.com/health
curl -i https://crm.example.com/ready
```

Expected results:

- `/` returns a successful web response and the browser displays LandForge.
- The certificate is trusted and the address bar shows HTTPS.
- `/health` returns `{"status":"ok"}`.
- `/ready` returns `{"status":"ready"}`.
- The web app's API request reaches the API through the same domain.
- A real test user's token is accepted by the API and returns the current user/workspace information.
- A background job is processed by the worker; inspect API and worker logs.
- An uploaded test file can be downloaded after restarting the API container.

The last two items are worth verifying early because a browser-only smoke check won't show queue or storage failures.

## 12. Safe updates and operations

First save a backup. Then, on the VM:

```bash
cd /opt/landforge/app
git status --short
git pull --ff-only
sudo docker compose -f docker-compose.prod.yml config --quiet
sudo docker compose -f docker-compose.prod.yml pull
sudo docker compose -f docker-compose.prod.yml build api worker
sudo docker compose -f docker-compose.prod.yml run --rm api alembic -c migrations/alembic.ini upgrade head
sudo docker compose -f docker-compose.prod.yml up -d api worker
```

Rebuild the web app with the same four `VITE_*` values from section 8, then sync `apps/web/dist` to `/var/www/landforge`. Rebuilding the UI without those values either fails or embeds the wrong API/auth project. Check readiness and sign-in after each update.

Useful inspection commands:

```bash
sudo docker compose -f docker-compose.prod.yml ps
sudo docker compose -f docker-compose.prod.yml logs --tail=100 api worker postgres redis
sudo docker stats --no-stream
sudo journalctl -u caddy --since today
df -h
```

Use `docker compose down` only when you intend to stop the stack. Do not use `docker compose down -v` in production: `-v` removes named volumes, including the database and upload data.

## 13. Back up the database and uploads

A backup must be stored off the VM. A snapshot or volume on the same VM does not protect against VM/disk loss. These commands write local backup files; copy them to an access-controlled off-VM location and regularly practice restoring them.

Create a dated backup directory and dump PostgreSQL:

```bash
cd /opt/landforge/app
BACKUP_DIR="$HOME/landforge-backups/$(date +%F-%H%M%S)"
mkdir -p "$BACKUP_DIR"
sudo docker compose -f docker-compose.prod.yml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > "$BACKUP_DIR/database.dump"
```

Back up the named upload volume. This reads the volume through a temporary container and writes an archive to the current user's home directory:

```bash
sudo docker run --rm \
  -v landcrm_uploads:/data:ro \
  -v "$BACKUP_DIR":/backup \
  alpine tar -czf /backup/uploads.tar.gz -C /data .
```

The Compose project may prefix volume names depending on how the stack was first created. Check the actual name with `sudo docker volume ls`; replace `landcrm_uploads` above with the listed volume name if needed. Keep database and upload backups from the same time so file metadata and file content remain aligned. Store copies in a separate Azure Storage account or other protected off-VM backup target; encrypt and limit access.

If you configure `STORAGE_BACKEND=s3`, follow the chosen provider's bucket versioning, encryption, lifecycle, and backup policy. The API's S3 adapter needs a compatible endpoint, bucket, region, access key and secret key. Azure Blob Storage is not an S3 endpoint by default; don't set the S3 backend to an Azure Blob URL without an S3-compatible gateway or application adapter.

## 14. Troubleshooting map

| Symptom | First checks |
|---|---|
| SSH times out | VM running; correct static IP; NSG TCP 22 source is your current IP; private key path and `chmod 400` |
| Browser times out | DNS resolves to static IP; NSG and UFW allow 80/443; Caddy is active |
| HTTPS certificate error | Domain A record, public IP, ports 80/443, Caddy logs, exact domain in Caddyfile |
| Web loads but API says network error | `VITE_API_BASE_URL` was set before build; Caddy `/api/*` route; API container and logs |
| API returns 401 after sign-in | Token issuer/audience/JWKS integration; browser and API use the same auth project; system clock; API logs |
| API returns 500 and `/ready` fails | `docker compose ... logs postgres api`; migration finished; database password and Compose network |
| Uploaded file missing after recreate | Upload volume is mounted by both API and worker and `STORAGE_LOCAL_ROOT` matches; check actual volume name |
| Worker jobs stay queued | Worker container running; `QUEUE_BACKEND=redis` and Redis URL inside Compose uses `redis://redis:6379/0` |
| CORS message in browser | `CORS_ORIGINS` is valid JSON and exactly equals the browser origin, including `https://` |
| Compose says variable required | `.env` is in current repo directory; key matches the production Compose interpolation spelling |

## Primary references

- [Microsoft: Create a Linux VM in the Azure portal](https://learn.microsoft.com/azure/virtual-machines/linux/quick-create-portal?tabs=ubuntu)
- [Docker: Install Engine on Ubuntu](https://docs.docker.com/engine/install/ubuntu/)
- [Docker: Compose in production](https://docs.docker.com/compose/how-tos/production/)
- [Azure DNS: Custom domains and public IPs](https://learn.microsoft.com/en-us/azure/dns/dns-custom-domain)
- [Caddy: Automatic HTTPS](https://caddyserver.com/docs/automatic-https)

For the repo's local startup and development-login flow, see [`scripts/SETUP.md`](../scripts/SETUP.md). Local development auth is not a production auth configuration.
