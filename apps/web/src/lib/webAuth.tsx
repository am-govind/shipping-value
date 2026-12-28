import { useAuth0 } from "@auth0/auth0-react";
import { createContext, useContext, type ReactNode } from "react";

interface WebAuthValue {
  isLoading: boolean;
  isAuthenticated: boolean;
  getToken: () => Promise<string | null>;
  login: (email?: string, prompt?: "login" | "select_account", returnTo?: string) => Promise<void>;
  logout: (returnTo?: string) => Promise<void>;
}

const WebAuthContext = createContext<WebAuthValue | null>(null);
const DEV_EMAIL_KEY = "landcrm.dev_email";

export function Auth0Session({ children }: { children: ReactNode }) {
  const auth = useAuth0();
  const value: WebAuthValue = {
    isLoading: auth.isLoading,
    isAuthenticated: auth.isAuthenticated,
    getToken: async () => auth.isAuthenticated ? (await auth.getAccessTokenSilently()) ?? null : null,
    login: async (email, prompt, returnTo) => {
      await auth.loginWithRedirect({
        appState: { returnTo: returnTo ?? `${window.location.pathname}${window.location.search}${window.location.hash}` },
        authorizationParams: {
          redirect_uri: window.location.origin,
          ...(email ? { login_hint: email } : {}),
          ...(prompt ? { prompt } : {}),
        },
      });
    },
    logout: async (returnTo) => {
      await auth.logout({ logoutParams: { returnTo: returnTo ?? window.location.origin } });
    },
  };
  return <WebAuthContext.Provider value={value}>{children}</WebAuthContext.Provider>;
}

export function DevAuthSession({ children }: { children: ReactNode }) {
  const email = localStorage.getItem(DEV_EMAIL_KEY);
  const value: WebAuthValue = {
    isLoading: false,
    isAuthenticated: !!email,
    getToken: async () => email ? `dev:${email}` : null,
    login: async (nextEmail) => {
      if (nextEmail) localStorage.setItem(DEV_EMAIL_KEY, nextEmail.trim().toLowerCase());
      window.location.assign(window.location.href);
    },
    logout: async (returnTo) => {
      localStorage.removeItem(DEV_EMAIL_KEY);
      window.location.assign(returnTo ?? window.location.origin);
    },
  };
  return <WebAuthContext.Provider value={value}>{children}</WebAuthContext.Provider>;
}

export function useWebAuth() {
  const auth = useContext(WebAuthContext);
  if (!auth) throw new Error("useWebAuth must be used inside an auth session provider");
  return auth;
}
