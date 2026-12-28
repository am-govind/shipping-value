import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Button, Card } from "../components/ui";
import { setBranchId, setTenantId } from "../lib/api";
import { useMe } from "../lib/auth";
import { useWebAuth } from "../lib/webAuth";

export function NoTenantPage() {
  const auth = useWebAuth();
  const me = useMe();
  const qc = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  function chooseWorkspace(tenantId: string) {
    setTenantId(tenantId);
    setBranchId(null);
    qc.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" && query.queryKey[0] !== "admin-tenants" });
    void qc.invalidateQueries({ queryKey: ["me"] });
  }

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      setTenantId(null);
      setBranchId(null);
      await auth.logout();
    } catch {
      setSignOutError("Could not sign out right now. Please try again.");
      setSigningOut(false);
    }
  }

  return (
    <div className="center">
      <div className="access-card">
        <Card title={me.memberships.length ? "Choose a company workspace" : "Your sign-in worked"}>
          {me.memberships.length === 0 ? (
            <div className="stack">
              <p className="muted access-copy">
                You are signed in as <strong>{me.email}</strong>, but this account does not have an active company membership yet.
                Signing in verifies your identity; a company administrator must invite you and assign your access.
              </p>
              <div className="access-next-step">
                <strong>Next step</strong>
                <span>Ask your company administrator to invite this exact email address. If they just sent the invitation, refresh after accepting it.</span>
              </div>
              <div className="row">
                <Button onClick={() => void qc.invalidateQueries({ queryKey: ["me"] })}>Refresh access</Button>
                <Button variant="ghost" disabled={signingOut} onClick={signOut}>{signingOut ? "Signing out…" : "Sign out"}</Button>
              </div>
              {signOutError && <div className="inline-error" role="alert">{signOutError}</div>}
            </div>
          ) : (
            <div className="stack">
              <p className="muted">Choose the company whose records you need to work with. Your access depends on your membership in that company.</p>
              {me.memberships.map((m) => (
                <Button
                  key={m.tenant_id}
                  className="workspace-choice"
                  onClick={() => chooseWorkspace(m.tenant_id)}
                >
                  <span>{m.tenant_name}</span>
                  <span className="muted small">{m.role_keys.map((role) => role.replace(/_/g, " ")).join(" · ")}</span>
                </Button>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
