import type { Me } from "@landcrm/domain";

export interface SavedAccount {
  id: string;
  email: string;
  displayName: string;
  tenantId: string | null;
  tenantName: string;
  roleKeys: string[];
  isSystemAdmin: boolean;
  avatarInitials: string;
  lastActiveAt: string;
  isSignedOut?: boolean;
}

const STORAGE_KEY = "landcrm_saved_accounts";
const ACTIVE_EMAIL_KEY = "landcrm_active_account_email";

export function getSavedAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const accounts = JSON.parse(raw);
    return Array.isArray(accounts) ? accounts : [];
  } catch {
    return [];
  }
}

export function saveCurrentAccount(me: Me): void {
  if (!me.email) return;
  const accounts = getSavedAccounts();
  const currentTenant = me.memberships.find((m) => m.tenant_id === me.tenant_id);
  const tenantName = currentTenant?.tenant_name || (me.is_system_admin ? "Platform Admin" : "Company Member");
  const name = me.display_name || me.email.split("@")[0] || "User";
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  const current: SavedAccount = {
    id: me.id,
    email: me.email.toLowerCase(),
    displayName: name,
    tenantId: me.tenant_id ?? null,
    tenantName,
    roleKeys: me.role_keys ?? [],
    isSystemAdmin: me.is_system_admin,
    avatarInitials: initials || "U",
    lastActiveAt: new Date().toISOString(),
    isSignedOut: false,
  };

  const filtered = accounts.filter((a) => a.email.toLowerCase() !== current.email);
  const updated = [current, ...filtered];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  localStorage.setItem(ACTIVE_EMAIL_KEY, current.email);
}

export function markAccountSignedOut(email?: string | null): void {
  const accounts = getSavedAccounts();
  const targetEmail = (email || localStorage.getItem(ACTIVE_EMAIL_KEY) || "").toLowerCase();
  if (!targetEmail) return;
  const updated = accounts.map((a) => {
    if (a.email.toLowerCase() === targetEmail) {
      return { ...a, isSignedOut: true };
    }
    return a;
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  localStorage.removeItem(ACTIVE_EMAIL_KEY);
}

export function removeSavedAccount(email: string): void {
  const accounts = getSavedAccounts();
  const updated = accounts.filter((a) => a.email.toLowerCase() !== email.toLowerCase());
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  if (localStorage.getItem(ACTIVE_EMAIL_KEY)?.toLowerCase() === email.toLowerCase()) {
    localStorage.removeItem(ACTIVE_EMAIL_KEY);
  }
}

export function hasOtherAccounts(currentEmail?: string | null): boolean {
  const accounts = getSavedAccounts();
  if (!currentEmail) return accounts.length > 0;
  return accounts.some((a) => a.email.toLowerCase() !== currentEmail.toLowerCase());
}
