# Auth0 bearer-token setup for the web app

The browser app uses the Auth0 SPA SDK with Authorization Code + PKCE. Auth0
access tokens stay in SDK memory and are sent to the API as bearer tokens. The
API still validates signature, issuer, audience, expiration, and permissions;
the frontend is not an authorization boundary.

## Auth0 configuration

1. Create or use an Auth0 **Single Page Application** for the web client.
2. Create or use an Auth0 **API** whose Identifier exactly matches the API's
   `OIDC_AUDIENCE` value. Enable **Allow Offline Access** on the API.
3. On the SPA application, allow the exact web app origins in **Allowed Callback
   URLs**, **Allowed Logout URLs**, and **Allowed Web Origins**. For a Vercel
   deployment, include its production URL, for example
   `https://crm-real-estate-chi.vercel.app`. Add the Cloudflare Pages URL too if
   both frontends will be used.
4. Enable refresh-token rotation for the SPA application. The SDK keeps tokens
   in memory; do not configure local storage.
5. Add a Post Login Action so API access tokens carry verified identity details
   used for user provisioning and invitation acceptance:

```js
exports.onExecutePostLogin = async (event, api) => {
  const namespace = "https://landforge.app/";
  if (event.user.email) api.accessToken.setCustomClaim(`${namespace}email`, event.user.email);
  api.accessToken.setCustomClaim(`${namespace}email_verified`, event.user.email_verified === true);
  if (event.user.name) api.accessToken.setCustomClaim(`${namespace}name`, event.user.name);
};
```

Deploy the Action and attach it to the Login flow. Keep the namespace identical
to the API's `OIDC_CLAIM_NAMESPACE` setting.

## API settings

Set these on the API deployment and restart/redeploy the API:

```env
AUTH_MODE=oidc
OIDC_ISSUER=https://YOUR_AUTH0_DOMAIN/
OIDC_AUDIENCE=YOUR_AUTH0_API_IDENTIFIER
OIDC_CLAIM_NAMESPACE=https://landforge.app/
CORS_ORIGINS=["https://YOUR_WEB_ORIGIN"]
```

`OIDC_ISSUER` must exactly match the `issuer` returned by Auth0 discovery.
The SPA client ID is not the API audience.

## Web build settings

Set these as build-time environment variables in Vercel or Cloudflare Pages,
then redeploy:

```env
VITE_API_BASE_URL=https://YOUR_API_ORIGIN
VITE_AUTH0_DOMAIN=YOUR_AUTH0_DOMAIN
VITE_AUTH0_CLIENT_ID=YOUR_AUTH0_SPA_CLIENT_ID
VITE_AUTH0_AUDIENCE=YOUR_AUTH0_API_IDENTIFIER
```

All `VITE_*` values are public identifiers and URLs. Never put an Auth0 client
secret in the web build.

## Check the flow

Open the web origin and sign in. Auth0 should redirect back to the same web
origin, and `GET /api/v1/me` should return the current user. In browser
developer tools, API requests should carry `Authorization: Bearer …` and should
not need the `landcrm_session` cookie. A 401 from the API usually means the
issuer or API audience differs from the values used to issue the token; missing
email/name in `/api/v1/me` usually means the Post Login Action is not deployed
or its namespace does not match the API setting.

## Test with the local runner

Create `apps/web/.env.local` with the API URL, Auth0 domain, SPA client ID, and
API identifier shown above. Add `http://localhost:5173` to the SPA's allowed
callback, logout, and web-origin URLs. The repository's local runner keeps its
dev persona chooser by default; start it in Auth0 mode with:

```bash
LOCAL_AUTH_MODE=oidc \
OIDC_ISSUER=https://YOUR_AUTH0_DOMAIN/ \
OIDC_AUDIENCE=YOUR_AUTH0_API_IDENTIFIER \
./scripts/run-local.sh
```

The API receives those OIDC values from the environment. The Vite server loads
the `VITE_*` values from `apps/web/.env.local`. To return to local personas,
run `./scripts/run-local.sh` without `LOCAL_AUTH_MODE=oidc`.
