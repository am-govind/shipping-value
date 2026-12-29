import { humanize, LAND_TYPES, type GeoUnit } from "@landcrm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { GEO_LEVELS, type GeoLevel } from "../../../components/GeoPicker";
import { AuditDetails } from "../../../components/AuditDetails";
import { userName, useUsers } from "../../../components/TasksPanel";
import { Badge, Button, Card, DateText, Field, Input, KV, LoadingState, Modal, Select, Stat, Table, Tabs, TextArea, useAction } from "../../../components/ui";
import { api, getTenantId, setBranchId, setTenantId } from "../../../lib/api";
import { useMe } from "../../../lib/auth";

const DOC_CATEGORIES = ["ownership", "property", "transaction", "identity", "financial", "internal"] as const;

// ---- Documents ----


export function TenantsAdmin() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const tenants = useQuery({ queryKey: ["admin-tenants"], queryFn: api.admin.tenants });
  const tenantAdmins = useQuery({ queryKey: ["admin-tenant-administrators"], queryFn: api.admin.tenantAdministrators });

  const [creating, setCreating] = useState(false);
  const [invitingAdmin, setInvitingAdmin] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [v, setV] = useState({ name: "", slug: "", admin_email: "" });
  const [tenantSearch, setTenantSearch] = useState("");
  const [tenantStatusFilter, setTenantStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [adminInvite, setAdminInvite] = useState({ tenant_id: "", email: "" });
  const [adminTenantFilter, setAdminTenantFilter] = useState("all");
  const [adminSearch, setAdminSearch] = useState("");

  const setTenantStatus = useAction(({ tenantId, is_active }: { tenantId: string; is_active: boolean }) => api.admin.setTenantActive(tenantId, is_active), {
    success: "Tenant status updated",
    onSuccess: (tenant) => {
      const isCurrentTenant = !tenant.is_active && getTenantId() === tenant.id;
      if (isCurrentTenant) {
        setTenantId(null);
        setBranchId(null);
      }
      for (const queryKey of [["admin-tenants"], ["admin-tenant-administrators"], ["organization-chart"]]) {
        void qc.invalidateQueries({ queryKey });
      }
      if (isCurrentTenant) void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
  const create = useAction(() => api.admin.createTenant({ name: v.name, slug: v.slug, admin_email: v.admin_email || undefined }), {
    invalidate: [["admin-tenants"], ["admin-tenant-administrators"], ["organization-chart"]],
    success: "Tenant created",
    onSuccess: () => {
      setV({ name: "", slug: "", admin_email: "" });
      setSlugTouched(false);
      setCreating(false);
    },
  });
  const inviteAdmin = useAction(() => api.admin.inviteTenantAdministrator(adminInvite.tenant_id || tenants.data?.find((t) => t.is_active)?.id || "", adminInvite.email), {
    invalidate: [["admin-tenant-administrators"], ["organization-chart"]],
    success: "Tenant administrator invited",
    onSuccess: () => {
      setAdminInvite({ ...adminInvite, email: "" });
      setInvitingAdmin(false);
    },
  });
  const setAdminRole = useAction(({ membership_id, is_tenant_admin }: { membership_id: string; is_tenant_admin: boolean }) => api.admin.updateTenantAdministrator(membership_id, is_tenant_admin), {
    invalidate: [["admin-tenant-administrators"], ["organization-chart"]],
    success: "Tenant administrator updated",
  });
  const cancelAdminInvite = useAction(api.admin.cancelTenantAdministratorInvitation, {
    invalidate: [["admin-tenant-administrators"], ["organization-chart"]],
    success: "Tenant administrator invitation cancelled",
  });

  function openWorkspace(tenantId: string) {
    setTenantId(tenantId);
    setBranchId(null);
    qc.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" && query.queryKey[0] !== "admin-tenants" });
    void qc.invalidateQueries({ queryKey: ["me"] });
  }

  function autoSlug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 78);
  }

  const allTenants = tenants.data ?? [];
  const activeTenants = allTenants.filter((t) => t.is_active);
  const allAdmins = tenantAdmins.data ?? [];
  const pendingAdminInvites = allAdmins.filter((a) => a.invitation_id !== null).length;
  const selectedTenantId = adminInvite.tenant_id || activeTenants[0]?.id || "";
  const currentWorkspaceId = getTenantId();
  const [tileModal, setTileModal] = useState<"tenants" | "admins" | "invites" | null>(null);

  const qLower = tenantSearch.trim().toLowerCase();
  const filteredTenants = allTenants.filter((t) => {
    if (tenantStatusFilter === "active" && !t.is_active) return false;
    if (tenantStatusFilter === "inactive" && t.is_active) return false;
    if (qLower && !`${t.name} ${t.slug}`.toLowerCase().includes(qLower)) return false;
    return true;
  });
  const aqLower = adminSearch.trim().toLowerCase();
  const filteredAdmins = allAdmins.filter((a) => {
    if (adminTenantFilter !== "all" && a.tenant_id !== adminTenantFilter) return false;
    if (aqLower && !`${a.display_name ?? ""} ${a.email} ${a.tenant_name}`.toLowerCase().includes(aqLower)) return false;
    return true;
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <div className="grid grid-3">
        <Stat label="Active Tenants" value={activeTenants.length} tone="success" hint={`${allTenants.length} total organizations`} onClick={() => setTileModal("tenants")} />
        <Stat label="Tenant Administrators" value={allAdmins.filter((a) => a.is_active).length} tone="info" hint="Active company admins" onClick={() => setTileModal("admins")} />
        <Stat label="Pending Admin Invites" value={pendingAdminInvites} tone={pendingAdminInvites > 0 ? "warning" : "neutral"} hint={pendingAdminInvites > 0 ? "Awaiting acceptance" : "No pending invites"} onClick={() => setTileModal("invites")} />
      </div>

      <Card
        title={`Tenants (${filteredTenants.length})`}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            + New tenant
          </Button>
        }
      >
        <div className="stack" style={{ gap: "14px" }}>
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 240px" }}>
              <Input placeholder="Search tenant name or slug…" value={tenantSearch} onChange={(e) => setTenantSearch(e.target.value)} />
            </div>
            <div className="row" style={{ gap: 4 }}>
              {(["all", "active", "inactive"] as const).map((st) => (
                <Button key={st} size="sm" variant={tenantStatusFilter === st ? "primary" : "default"} onClick={() => setTenantStatusFilter(st)}>
                  {st === "all" ? "All" : st === "active" ? "Active" : "Inactive"}
                </Button>
              ))}
            </div>
          </div>

          <Table
            rows={tenants.isLoading ? undefined : filteredTenants}
            empty="No tenants match your search."
            columns={[
              {
                key: "n",
                header: "Organization",
                render: (t) => (
                  <div>
                    <span className="row" style={{ gap: 8 }}>
                      <strong>{t.name}</strong>
                      {currentWorkspaceId === t.id && <Badge tone="info">Current</Badge>}
                    </span>
                    <div className="muted small mono">{t.slug}</div>
                  </div>
                ),
              },
              {
                key: "admins",
                header: "Admins",
                render: (t) => {
                  const cnt = allAdmins.filter((a) => a.tenant_id === t.id && a.is_active).length;
                  return <Badge tone={cnt > 0 ? "neutral" : "warning"}>{cnt} {cnt === 1 ? "admin" : "admins"}</Badge>;
                },
              },
              { key: "c", header: "Currency", render: (t) => <span className="mono small">{t.default_currency}</span> },
              { key: "a", header: "Status", render: (t) => (t.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Inactive</Badge>) },
              {
                key: "actions",
                header: "",
                align: "right",
                render: (t) => (
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button size="sm" onClick={() => navigate(`/admin?tab=features&tenant=${t.id}`)}>
                      Features
                    </Button>
                    {t.is_active && currentWorkspaceId !== t.id && (
                      <Button size="sm" onClick={() => openWorkspace(t.id)}>
                        Open workspace
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={t.is_active ? "danger" : "default"}
                      disabled={setTenantStatus.isPending}
                      onClick={() => {
                        const nextActive = !t.is_active;
                        if (t.is_active && !window.confirm(`Deactivate ${t.name}? Its members will lose access until it is reactivated.`)) return;
                        setTenantStatus.mutate({ tenantId: t.id, is_active: nextActive });
                      }}
                    >
                      {t.is_active ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      </Card>

      <Card
        title={`Tenant administrators (${filteredAdmins.length})`}
        actions={
          <Button variant="primary" disabled={!activeTenants.length} onClick={() => setInvitingAdmin(true)}>
            + Invite admin
          </Button>
        }
      >
        <div className="stack" style={{ gap: "14px" }}>
          <p className="section-lead" style={{ margin: 0 }}>
            Platform admins grant or revoke tenant administrator access. Tenant administrators manage users, branches, and roles inside their own company.
          </p>

          <div className="filter-toolbar">
            <div style={{ flex: "1 1 220px", minWidth: "180px" }}>
              <Input placeholder="Search administrator name, email, or tenant…" value={adminSearch} onChange={(e) => setAdminSearch(e.target.value)} />
            </div>
            {allTenants.length > 1 && (
              <div style={{ flex: "0 1 190px", minWidth: "150px" }}>
                <Select
                  aria-label="Filter admins by tenant"
                  value={adminTenantFilter}
                  onChange={(e) => setAdminTenantFilter(e.target.value)}
                  options={[
                    { value: "all", label: "All tenants" },
                    ...allTenants.map((t) => ({ value: t.id, label: t.name })),
                  ]}
                />
              </div>
            )}
          </div>

          <Table
            rows={tenantAdmins.isLoading ? undefined : filteredAdmins}
            empty="No tenant administrators or pending invitations."
            columns={[
              { key: "tenant", header: "Tenant", render: (admin) => <strong>{admin.tenant_name}</strong> },
              {
                key: "user",
                header: "Administrator",
                render: (admin) => {
                  const label = admin.display_name ?? admin.email;
                  const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "A";
                  return (
                    <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                      <span className="org-avatar" style={{ marginTop: 0 }}>{initials}</span>
                      <div>
                        <strong>{admin.display_name ?? "Pending invitation"}</strong>
                        <div className="muted small">{admin.email}</div>
                      </div>
                    </div>
                  );
                },
              },
              {
                key: "status",
                header: "Status",
                render: (admin) =>
                  admin.is_active === null ? (
                    <Badge tone="warning">Invited</Badge>
                  ) : admin.is_active ? (
                    <Badge tone="success">Active</Badge>
                  ) : (
                    <Badge tone="danger">Deactivated</Badge>
                  ),
              },
              {
                key: "actions",
                header: "",
                align: "right",
                render: (admin) =>
                  admin.invitation_id ? (
                    <Button size="sm" variant="danger" onClick={() => cancelAdminInvite.mutate(admin.invitation_id!)}>
                      Cancel invite
                    </Button>
                  ) : admin.membership_id && admin.is_active !== null ? (
                    <Button
                      size="sm"
                      variant={admin.is_active ? "danger" : "default"}
                      disabled={!admin.is_active && !admin.can_reactivate}
                      onClick={() => {
                        if (admin.is_active && !window.confirm(`Remove administrator access for ${admin.email}?`)) return;
                        setAdminRole.mutate({ membership_id: admin.membership_id!, is_tenant_admin: !admin.is_active });
                      }}
                    >
                      {admin.is_active ? "Remove admin role" : admin.can_reactivate ? "Restore admin role" : "Ask tenant admin"}
                    </Button>
                  ) : (
                    "—"
                  ),
              },
            ]}
          />
        </div>
      </Card>

      {invitingAdmin && (
        <Modal title="Invite tenant administrator" onClose={() => setInvitingAdmin(false)}>
          <form
            className="stack guided-form"
            onSubmit={(e) => {
              e.preventDefault();
              inviteAdmin.mutate(undefined);
            }}
          >
            <Field label="Target organization" hint="The company this user will administer.">
              <Select
                aria-label="Target tenant"
                required
                value={selectedTenantId}
                disabled={!activeTenants.length}
                onChange={(e) => setAdminInvite({ ...adminInvite, tenant_id: e.target.value })}
                options={activeTenants.map((tenant) => ({ value: tenant.id, label: tenant.name }))}
              />
            </Field>
            <Field label="Administrator email" hint="Grants Tenant Administrator access upon sign-in.">
              <Input
                type="email"
                required
                autoFocus
                placeholder="e.g. admin@company.com"
                value={adminInvite.email}
                onChange={(e) => setAdminInvite({ ...adminInvite, email: e.target.value })}
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button type="button" onClick={() => setInvitingAdmin(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={!selectedTenantId || inviteAdmin.isPending}>
                {inviteAdmin.isPending ? "Inviting…" : "Send invitation"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {creating && (
        <Modal title="Create new tenant" onClose={() => setCreating(false)}>
          <form
            className="stack guided-form"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(undefined);
            }}
          >
            <Field label="Organization name" hint="Company display name shown across the workspace.">
              <Input
                required
                placeholder="e.g. Horizon Land Developers"
                value={v.name}
                onChange={(e) => {
                  const name = e.target.value;
                  setV((prev) => ({ ...prev, name, slug: slugTouched ? prev.slug : autoSlug(name) }));
                }}
              />
            </Field>
            <Field label="URL slug" hint="Lowercase letters, numbers, and hyphens only (auto-generated from name).">
              <Input
                required
                placeholder="e.g. horizon-land"
                pattern="[a-z0-9][a-z0-9-]{1,78}"
                value={v.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setV({ ...v, slug: e.target.value });
                }}
              />
            </Field>
            <Field label="First administrator email (optional)" hint="Sends an invitation to become the company's initial Tenant Administrator.">
              <Input
                type="email"
                placeholder="e.g. admin@horizonland.com"
                value={v.admin_email}
                onChange={(e) => setV({ ...v, admin_email: e.target.value })}
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button type="button" onClick={() => setCreating(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={create.isPending}>
                {create.isPending ? "Creating…" : "Create tenant"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "tenants"
              ? "Active tenants"
              : tileModal === "admins"
                ? "Active tenant administrators"
                : "Pending administrator invitations"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {tileModal === "tenants" ? (
              <Table
                rows={activeTenants}
                empty="No active tenants."
                columns={[
                  { key: "name", header: "Organization", render: (t) => <strong>{t.name}</strong> },
                  { key: "slug", header: "Slug", render: (t) => <span className="mono small">{t.slug}</span> },
                ]}
              />
            ) : (
              <Table
                rows={
                  tileModal === "admins"
                    ? allAdmins.filter((a) => a.is_active)
                    : allAdmins.filter((a) => a.invitation_id !== null)
                }
                empty="No matching administrators."
                columns={[
                  { key: "name", header: "Name", render: (a) => <strong>{a.display_name ?? a.email}</strong> },
                  { key: "email", header: "Email", render: (a) => a.email },
                  { key: "tenant", header: "Tenant", render: (a) => a.tenant_name },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
