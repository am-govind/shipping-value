import { can, capabilities, type Capabilities, type Me, type Permission } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { api, setAccessTokenGetter } from "./api";
import { useWebAuth } from "./webAuth";
import { LoadingState } from "../components/ui";
import {
  getSavedAccounts,
  removeSavedAccount,
  saveCurrentAccount,
  type SavedAccount,
} from "./accountStorage";

const MeContext = createContext<Me | null>(null);

export function MeProvider({ children }: { children: ReactNode }) {
  const auth = useWebAuth();
  const { isAuthenticated, isLoading: authLoading } = auth;
  setAccessTokenGetter(isAuthenticated ? auth.getToken : undefined);
  const { data, error, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: api.me,
    enabled: isAuthenticated,
    retry: false,
  });

  useEffect(() => {
    if (data) {
      saveCurrentAccount(data);
    }
  }, [data]);

  if (authLoading || (isAuthenticated && isLoading)) return <div className="center"><LoadingState fullPage label="Loading workspace…" /></div>;
  if (!isAuthenticated || error || !data) return <SignIn />;
  return <MeContext.Provider value={data}>{children}</MeContext.Provider>;
}

function SignIn() {
  const auth = useWebAuth();
  const [accounts, setAccounts] = useState<SavedAccount[]>(() => getSavedAccounts());
  const [emailInput, setEmailInput] = useState(() => new URLSearchParams(window.location.search).get("login_hint") ?? "");
  const [isAddingNew, setIsAddingNew] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("add_account") === "1" || params.has("login_hint");
  });

  const login = (email?: string, prompt?: "login" | "select_account") => auth.login(
    email,
    prompt,
    `${window.location.pathname}${window.location.search}${window.location.hash}`,
  );

  const handleSelectAccount = (email: string) => {
    void login(email);
  };

  const handleRemoveAccount = (email: string, e: React.MouseEvent) => {
    e.stopPropagation();
    removeSavedAccount(email);
    setAccounts(getSavedAccounts());
  };

  const showChooser = accounts.length >= 2 && !isAddingNew;
  const showSingle = accounts.length === 1 && !isAddingNew;
  const showEmailForm = accounts.length === 0 || isAddingNew;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-header">
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "12px",
              background: "var(--primary)",
              color: "#fff",
              display: "grid",
              placeItems: "center",
              fontSize: "22px",
              fontWeight: 800,
              marginBottom: "4px",
              boxShadow: "0 4px 12px rgba(37, 99, 235, 0.3)",
            }}
          >
            LF
          </div>
          <h1>{showChooser ? "Select an account" : "LandForge CRM"}</h1>
          <p>
            {showChooser
              ? "Choose an active workspace session to continue"
              : "Enterprise land acquisition & project sales"}
          </p>
        </div>

        {/* 1. Multi-account chooser (if 2+ saved accounts) */}
        {showChooser && (
          <>
            <div className="account-list">
              {accounts.map((acc) => (
                <div
                  key={acc.email}
                  className="account-tile"
                  onClick={() => handleSelectAccount(acc.email)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") handleSelectAccount(acc.email);
                  }}
                >
                  <div className="account-tile-left">
                    <div className="account-avatar-lg">{acc.avatarInitials}</div>
                    <div className="account-tile-info">
                      <span className="account-tile-name">{acc.displayName}</span>
                      <span className="account-tile-email">{acc.email}</span>
                      <div className="account-tile-sub">
                        <span>{acc.tenantName}</span>
                        {acc.isSignedOut ? (
                          <span className="account-signedout-badge">Signed out</span>
                        ) : (
                          <span className="account-active-badge">Active</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="account-tile-remove"
                    title="Remove from this browser"
                    onClick={(e) => handleRemoveAccount(acc.email, e)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="btn"
              style={{ width: "100%", height: "40px" }}
              onClick={() => {
                setIsAddingNew(true);
                setEmailInput("");
              }}
            >
              + Sign in with another account
            </button>
          </>
        )}

        {/* 2. Single saved account resume */}
        {showSingle && accounts[0] && (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div
              className="account-tile"
              style={{ background: "var(--surface-subtle)", border: "1px solid var(--border)" }}
              onClick={() => handleSelectAccount(accounts[0]!.email)}
            >
              <div className="account-tile-left">
                <div className="account-avatar-lg">{accounts[0]!.avatarInitials}</div>
                <div className="account-tile-info">
                  <span className="account-tile-name">{accounts[0]!.displayName}</span>
                  <span className="account-tile-email">{accounts[0]!.email}</span>
                  <span className="account-tile-sub">{accounts[0]!.tenantName}</span>
                </div>
              </div>
              <button
                type="button"
                className="account-tile-remove"
                title="Remove from this browser"
                onClick={(e) => handleRemoveAccount(accounts[0]!.email, e)}
              >
                ✕
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "100%", height: "42px", fontWeight: 600 }}
              onClick={() => handleSelectAccount(accounts[0]!.email)}
            >
              Continue as {accounts[0]!.displayName}
            </button>

            <button
              type="button"
              className="btn"
              style={{ width: "100%", height: "40px" }}
              onClick={() => {
                setIsAddingNew(true);
                setEmailInput("");
              }}
            >
              Use another account
            </button>
          </div>
        )}

        {/* 3. Email Input Sign-In Form (for new users or adding account) */}
        {showEmailForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = emailInput.trim().toLowerCase();
              if (!clean) return;
              void login(clean, "login");
            }}
            style={{ display: "flex", flexDirection: "column", gap: "14px" }}
          >
            <div className="field">
              <label className="field-label" htmlFor="sso-email">
                Work email address
              </label>
              <input
                id="sso-email"
                type="email"
                required
                className="input"
                placeholder="name@company.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                autoFocus
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: "100%", height: "42px", fontWeight: 600 }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>Continue with SSO</span>
            </button>

            {accounts.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ width: "100%" }}
                onClick={() => setIsAddingNew(false)}
              >
                ← Back to saved accounts
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside MeProvider");
  return me;
}

export function useCapabilities(): Capabilities {
  return capabilities(useMe());
}

export function useCan() {
  const me = useMe();
  return (p: Permission) => can(me.permissions, me.is_system_admin, p);
}

export function Can({ p, children }: { p: Permission; children: ReactNode }) {
  return useCan()(p) ? <>{children}</> : null;
}
