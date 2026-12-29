import { humanize } from "@landcrm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  Select,
  TextArea,
  useAction,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { useCapabilities, useMe } from "../lib/auth";
import { DEFAULT_PREFS, loadUserPrefs, saveUserPrefs, type UserPrefs } from "../lib/prefs";
import { useTheme, type ThemePreference } from "../lib/theme";

function groupPermissions(permissions: string[]): { domain: string; actions: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const p of permissions) {
    const [rawDomain, ...rest] = p.split(":");
    const domain = humanize(rawDomain ?? "General");
    const action = humanize(rest.join(" ") || "Access");
    const list = groups.get(domain) ?? [];
    list.push(action);
    groups.set(domain, list);
  }
  return Array.from(groups.entries()).map(([domain, actions]) => ({ domain, actions }));
}

export function SettingsPage() {
  const me = useMe();
  const caps = useCapabilities();
  const qc = useQueryClient();
  const toast = useToast();
  const { preference, resolved, setPreference } = useTheme();
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list, enabled: !!me.tenant_id });

  const [displayName, setDisplayName] = useState(me.display_name ?? "");
  const [phone, setPhone] = useState(me.phone ?? "");
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadUserPrefs(me.id));

  useEffect(() => {
    setDisplayName(me.display_name ?? "");
    setPhone(me.phone ?? "");
    setPrefs(loadUserPrefs(me.id));
  }, [me.id, me.display_name, me.phone]);

  const saveProfile = useAction(
    () => api.updateMe({ display_name: displayName.trim() || null, phone: phone.trim() || null }),
    {
      success: "Profile updated",
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: ["me"] });
      },
    },
  );

  function savePrefs(next: UserPrefs) {
    setPrefs(next);
    saveUserPrefs(me.id, next);
    toast("success", "Preferences saved");
  }

  const name = me.display_name ?? me.email ?? "User";
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "U";
  const currentTenant = me.memberships.find((m) => m.tenant_id === me.tenant_id)?.tenant_name ?? (me.is_system_admin ? "Platform workspace" : "—");
  const currentBranch = branches.data?.find((b) => b.id === me.branch_id)?.name;

  const isBroker = caps.dashboardKind === "broker";
  const isSalesperson = caps.salesSurface === "inventory";
  const isAccounts = caps.dashboardKind === "accounts";
  const isBuilder = caps.salesSurface === "projects";
  const isAdminOrMgmt = caps.isTenantAdmin || me.role_keys.includes("management") || me.is_system_admin;
  const permGroups = groupPermissions(me.permissions);

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Account & workspace settings"
        subtitle="Manage your profile, appearance theme, permissions, regional formats, and role-tailored preferences."
      />

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        {/* Left Column: Profile & Organization Identity */}
        <Card title="My profile & organization role">
          <div className="stack" style={{ gap: "18px" }}>
            <div className="row" style={{ gap: 14, flexWrap: "nowrap" }}>
              <span className="account-avatar-lg">{initials}</span>
              <div style={{ minWidth: 0 }}>
                <strong style={{ fontSize: 16, display: "block" }}>{name}</strong>
                <div className="muted small">{me.email ?? "No email"}</div>
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  {me.is_system_admin && <Badge tone="info">System Admin</Badge>}
                  {me.role_keys.map((r) => (
                    <Badge key={r} tone="neutral">{humanize(r)}</Badge>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-2" style={{ padding: "12px", background: "var(--surface-subtle)", borderRadius: 8, border: "1px solid var(--border)" }}>
              <div>
                <div className="muted small">Company</div>
                <strong>{currentTenant}</strong>
              </div>
              <div>
                <div className="muted small">Assigned branch</div>
                <strong>{currentBranch ?? (me.branch_id ? "Assigned" : "Company-wide")}</strong>
              </div>
              {me.title && (
                <div>
                  <div className="muted small">Job title</div>
                  <strong>{me.title}</strong>
                </div>
              )}
            </div>

            <form
              className="stack"
              style={{ gap: "12px" }}
              onSubmit={(e) => {
                e.preventDefault();
                saveProfile.mutate(undefined);
              }}
            >
              <Field label="Display name" hint="Shown across deals, tasks, audit logs, and the organization chart.">
                <Input
                  placeholder="Enter your full name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </Field>
              <Field label="Phone / WhatsApp" hint="Contact number for team directory and field coordination.">
                <Input
                  placeholder="e.g. +91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </Field>
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <Button type="submit" variant="primary" disabled={saveProfile.isPending}>
                  {saveProfile.isPending ? "Saving…" : "Save profile"}
                </Button>
              </div>
            </form>
          </div>
        </Card>

        {/* Right Column: Appearance + Permissions & Shortcuts */}
        <div className="stack">
          <Card
            title="Appearance"
            actions={
              <Badge tone="info">
                Active: {resolved === "dark" ? "Dark" : "Light"}
              </Badge>
            }
          >
            <div className="stack" style={{ gap: "14px" }}>
              <p className="muted small" style={{ margin: 0, lineHeight: 1.5 }}>
                By default, LandForge CRM matches your browser and OS appearance setting. You can override it anytime below.
              </p>
              <div className="grid grid-3">
                {([
                  {
                    key: "system" as ThemePreference,
                    label: "System",
                    desc: `Follows browser (${resolved === "dark" ? "Dark" : "Light"})`,
                  },
                  {
                    key: "light" as ThemePreference,
                    label: "Light",
                    desc: "Crisp daylight workspace",
                  },
                  {
                    key: "dark" as ThemePreference,
                    label: "Dark",
                    desc: "Low-glare night mode",
                  },
                ]).map((opt) => {
                  const active = preference === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPreference(opt.key)}
                      style={{
                        textAlign: "left",
                        padding: "12px",
                        borderRadius: "10px",
                        border: `1.5px solid ${active ? "var(--primary)" : "var(--border)"}`,
                        background: active ? "var(--primary-soft)" : "var(--surface-subtle)",
                        color: "var(--text)",
                        cursor: "pointer",
                        font: "inherit",
                        display: "flex",
                        flexDirection: "column",
                        gap: "4px",
                      }}
                    >
                      <strong style={{ fontSize: 13.5 }}>{opt.label}</strong>
                      <span className="muted small">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          <Card
            title="My permissions & shortcuts"
            actions={<Badge tone="neutral">{me.is_system_admin ? "Full access" : `${me.permissions.length} permissions`}</Badge>}
          >
            <div className="stack" style={{ gap: "14px" }}>
              {me.is_system_admin ? (
                <div className="small" style={{ color: "var(--text-secondary)", lineHeight: 1.5 }}>
                  You have <strong>System Administrator</strong> privileges with full access across platform tenants, workflows, and all company modules.
                </div>
              ) : (
                <div className="stack" style={{ gap: "8px", maxHeight: 170, overflowY: "auto" }}>
                  {permGroups.map((g) => (
                    <div key={g.domain} className="row" style={{ justifyContent: "space-between", alignItems: "baseline", borderBottom: "1px solid var(--border)", paddingBottom: 6 }}>
                      <strong className="small">{g.domain}</strong>
                      <span className="muted small">{g.actions.join(", ")}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="row" style={{ justifyContent: "space-between", paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <span className="muted small">Keyboard shortcuts</span>
                <div className="row" style={{ gap: 10 }}>
                  <span className="small"><kbd className="kbd">⌘K</kbd> Quick jump</span>
                  <span className="small"><kbd className="kbd">Esc</kbd> Close dialog</span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Role-Specific Workspace Preferences */}
      <Card
        title="Role-specific workspace preferences"
        actions={
          <Button size="sm" variant="ghost" onClick={() => savePrefs(DEFAULT_PREFS)}>
            Reset defaults
          </Button>
        }
      >
        <div className="grid grid-2" style={{ gap: "18px" }}>
          <Field label="Default landing page" hint="Where to land right after signing in.">
            <Select
              value={prefs.startPage}
              onChange={(e) => savePrefs({ ...prefs, startPage: e.target.value as UserPrefs["startPage"] })}
              options={[
                { value: "/", label: "Dashboard" },
                { value: "/deals", label: "Deals" },
                ...(!isSalesperson ? [{ value: "/properties", label: "Properties" }] : []),
                ...(!isSalesperson ? [{ value: "/map", label: "GIS Map" }] : []),
                { value: "/tasks", label: "Tasks" },
                { value: "/sales", label: isSalesperson ? "Inventory" : "Project sales" },
              ]}
            />
          </Field>

          <Field label="Interface density" hint="Switch between spacious tables or compact high-density rows.">
            <Select
              value={prefs.compactDensity ? "compact" : "comfortable"}
              onChange={(e) => savePrefs({ ...prefs, compactDensity: e.target.value === "compact" })}
              options={[
                { value: "comfortable", label: "Comfortable (default)" },
                { value: "compact", label: "Compact (dense rows)" },
              ]}
            />
          </Field>

          {(isAdminOrMgmt || isBroker) && (
            <Field label="Default Deals view" hint="Choose whether Deals opens on the Kanban board or tabular list.">
              <Select
                value={prefs.defaultDealsView}
                onChange={(e) => savePrefs({ ...prefs, defaultDealsView: e.target.value as "pipeline" | "list" })}
                options={[
                  { value: "pipeline", label: "Pipeline board (Kanban)" },
                  { value: "list", label: "Deal list (Table)" },
                ]}
              />
            </Field>
          )}

          {(isBroker || isSalesperson || isAdminOrMgmt) && (
            <Field label="Default GIS Map basemap" hint="Preferred map layer when opening GIS property map.">
              <Select
                value={prefs.defaultBasemap}
                onChange={(e) => savePrefs({ ...prefs, defaultBasemap: e.target.value as "street" | "satellite" })}
                options={[
                  { value: "street", label: "Street map (OpenStreetMap)" },
                  { value: "satellite", label: "Satellite imagery (Esri)" },
                ]}
              />
            </Field>
          )}

          {(isBroker || isSalesperson || isAdminOrMgmt) && (
            <Field label="WhatsApp outreach greeting" hint="Default message template used when messaging landowners from Owners.">
              <TextArea
                rows={2}
                value={prefs.whatsappTemplate}
                onChange={(e) => setPrefs({ ...prefs, whatsappTemplate: e.target.value })}
                onBlur={() => savePrefs(prefs)}
              />
            </Field>
          )}

          {(isAccounts || isAdminOrMgmt) && (
            <Field label="Financial figure format" hint="Display amounts in compact Cr/L or exact figures.">
              <Select
                value={prefs.moneyFormat}
                onChange={(e) => savePrefs({ ...prefs, moneyFormat: e.target.value as "compact" | "exact" })}
                options={[
                  { value: "compact", label: "Compact (₹10.50 Cr / ₹87.50 L)" },
                  { value: "exact", label: "Exact (₹10,50,00,000)" },
                ]}
              />
            </Field>
          )}

          {isBuilder && (
            <Field label="Default Project sales tab" hint="Landing tab when opening Projects.">
              <Select
                value={prefs.defaultProjectTab}
                onChange={(e) => savePrefs({ ...prefs, defaultProjectTab: e.target.value as "projects" | "billing" })}
                options={[
                  { value: "projects", label: "Projects & units" },
                  { value: "billing", label: "CLP billing" },
                ]}
              />
            </Field>
          )}
        </div>
      </Card>

      {/* Regional & Measurement + Notification Preferences */}
      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <Card title="Regional & measurement preferences">
          <div className="stack" style={{ gap: "14px" }}>
            <Field label="Preferred area unit" hint="Default unit for land area summaries and new site entries.">
              <Select
                value={prefs.preferredAreaUnit}
                onChange={(e) => savePrefs({ ...prefs, preferredAreaUnit: e.target.value as UserPrefs["preferredAreaUnit"] })}
                options={[
                  { value: "acre", label: "Acres (ac)" },
                  { value: "hectare", label: "Hectares (ha)" },
                  { value: "sqft", label: "Square feet (sq ft)" },
                  { value: "sqm", label: "Square metres (m²)" },
                ]}
              />
            </Field>
            <Field label="Time format (IST · Asia/Kolkata)" hint="Controls timestamps across Notifications, Audit logs, Tasks, and Visits.">
              <Select
                value={prefs.timeFormat}
                onChange={(e) => savePrefs({ ...prefs, timeFormat: e.target.value as "12h" | "24h" })}
                options={[
                  { value: "12h", label: "12-hour (e.g. 03:15 PM)" },
                  { value: "24h", label: "24-hour (e.g. 15:15)" },
                ]}
              />
            </Field>
          </div>
        </Card>

        <Card title="Notification & alert preferences">
          <div className="stack" style={{ gap: "10px" }}>
            <label className="row small" style={{ cursor: "pointer", padding: "4px 0" }}>
              <input
                type="checkbox"
                checked={prefs.highlightOverdue}
                onChange={(e) => savePrefs({ ...prefs, highlightOverdue: e.target.checked })}
              />
              <span><strong>Priority action queue</strong> — surface critical &amp; overdue items on Dashboard</span>
            </label>
            <label className="row small" style={{ cursor: "pointer", padding: "4px 0" }}>
              <input
                type="checkbox"
                checked={prefs.notifyDealSla}
                onChange={(e) => savePrefs({ ...prefs, notifyDealSla: e.target.checked })}
              />
              <span>Deal stage SLA breach alerts</span>
            </label>
            <label className="row small" style={{ cursor: "pointer", padding: "4px 0" }}>
              <input
                type="checkbox"
                checked={prefs.notifyTasks}
                onChange={(e) => savePrefs({ ...prefs, notifyTasks: e.target.checked })}
              />
              <span>Task assignments &amp; due-date reminders</span>
            </label>
            <label className="row small" style={{ cursor: "pointer", padding: "4px 0" }}>
              <input
                type="checkbox"
                checked={prefs.notifyDocuments}
                onChange={(e) => savePrefs({ ...prefs, notifyDocuments: e.target.checked })}
              />
              <span>Document review &amp; expiry alerts</span>
            </label>
            <label className="row small" style={{ cursor: "pointer", padding: "4px 0" }}>
              <input
                type="checkbox"
                checked={prefs.notifyPayments}
                onChange={(e) => savePrefs({ ...prefs, notifyPayments: e.target.checked })}
              />
              <span>Payment milestone &amp; receipt approval alerts</span>
            </label>
          </div>
        </Card>
      </div>
    </div>
  );
}
