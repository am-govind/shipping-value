import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";

import { Auth0Provider } from "@auth0/auth0-react";
import { ApiError } from "@landcrm/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import { App } from "./App";
import { ToastProvider } from "./components/ui";
import { MeProvider } from "./lib/auth";
import { Auth0Session, DevAuthSession } from "./lib/webAuth";
import { applyTheme, getThemePreference } from "./lib/theme";

applyTheme(getThemePreference());

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

const auth0Domain = import.meta.env.VITE_AUTH0_DOMAIN as string | undefined;
const auth0ClientId = import.meta.env.VITE_AUTH0_CLIENT_ID as string | undefined;
const auth0Audience = import.meta.env.VITE_AUTH0_AUDIENCE as string | undefined;
const useDevAuth = import.meta.env.DEV && !(auth0Domain && auth0ClientId && auth0Audience);
if (!useDevAuth && (!auth0Domain || !auth0ClientId || !auth0Audience)) {
  throw new Error("Set VITE_AUTH0_DOMAIN, VITE_AUTH0_CLIENT_ID, and VITE_AUTH0_AUDIENCE to enable sign-in.");
}

function Application() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <MeProvider>
            <App />
          </MeProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {useDevAuth ? (
      <DevAuthSession><Application /></DevAuthSession>
    ) : (
      <Auth0Provider
        domain={auth0Domain!}
        clientId={auth0ClientId!}
        cacheLocation="memory"
        useRefreshTokens
        authorizationParams={{
          redirect_uri: window.location.origin,
          audience: auth0Audience,
          scope: "openid profile email offline_access",
        }}
        onRedirectCallback={(appState) => {
          const returnTo = appState?.returnTo ?? "/";
          window.history.replaceState({}, document.title, returnTo);
        }}
      >
        <Auth0Session><Application /></Auth0Session>
      </Auth0Provider>
    )}
  </StrictMode>,
);
