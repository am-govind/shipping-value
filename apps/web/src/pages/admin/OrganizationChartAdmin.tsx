import { humanize, P, type OrganizationChartBranch, type OrganizationChartInvitation, type OrganizationChartMember, type OrganizationChartTenant } from "@landcrm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Badge, Button, DateText, Empty, Field, Input, LoadingState, Modal, Select, Stat, Table } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan, useMe } from "../../lib/auth";

interface SelectedMember {
  member: OrganizationChartMember;
  tenantName: string;
  groupName: string;
}

export function OrganizationChartAdmin() {
  const me = useMe();
  const allowed = useCan();
  const qc = useQueryClient();
  const canManage = !me.is_system_admin && allowed(P.USER_MANAGE);
  const [selected, setSelected] = useState<SelectedMember | null>(null);
  const [tenantFilter, setTenantFilter] = useState<string>(() => me.tenant_id ?? "all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "pending">("all");
  const [q, setQ] = useState("");
  const [tileModal, setTileModal] = useState<"orgs" | "members" | "invites" | null>(null);
  const [addModal, setAddModal] = useState(false);
  const [editMember, setEditMember] = useState<OrganizationChartMember | null>(null);
  const [form, setForm] = useState({
    email: "",
    display_name: "",
    phone: "",
    title: "",
    role_key: "salesperson",
    reports_to_id: "",
    branch_id: "",
    is_active: true,
  });

  const chart = useQuery({ queryKey: ["organization-chart"], queryFn: api.organizationChart });
  const rolesQ = useQuery({ queryKey: ["tenant", "roles"], queryFn: () => api.tenant.roles(), enabled: canManage });
  const branchesQ = useQuery({ queryKey: ["branches"], queryFn: () => api.branches.list(), enabled: canManage });
  const isPlatformView = me.is_system_admin;

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["organization-chart"] });
    void qc.invalidateQueries({ queryKey: ["tenant", "members"] });
  };

  const createMut = useMutation({
    mutationFn: () =>
      api.tenant.createMember({
        email: form.email,
        display_name: form.display_name || undefined,
        phone: form.phone || undefined,
        title: form.title || undefined,
        role_keys: [form.role_key],
        reports_to_id: form.reports_to_id || null,
        branch_id: form.branch_id || null,
      }),
    onSuccess: () => {
      invalidate();
      setAddModal(false);
    },
  });

  const updateMut = useMutation({
    mutationFn: (payload: { id: string; body: Record<string, unknown> }) => api.tenant.updateMember(payload.id, payload.body),
    onSuccess: () => {
      invalidate();
      setEditMember(null);
    },
  });

  const allTenants = chart.data?.tenants ?? [];
  const totalBranches = allTenants.reduce((sum, t) => sum + t.branches.length, 0);
  const totalMembers = allTenants.reduce(
    (sum, t) => sum + t.branches.reduce((bSum, b) => bSum + b.members.length, t.leadership.length + t.unassigned_members.length),
    0,
  );
  const totalInvites = allTenants.reduce(
    (sum, t) => sum + t.branches.reduce((bSum, b) => bSum + b.invitations.length, t.unassigned_invitations.length),
    0,
  );

  const qLower = q.trim().toLowerCase();
  const matchMember = (m: OrganizationChartMember) => {
    const active = m.membership_is_active && m.user_is_active;
    if (statusFilter === "active" && !active) return false;
    if (statusFilter === "inactive" && active) return false;
    if (statusFilter === "pending") return false;
    if (roleFilter !== "all" && !m.role_keys.includes(roleFilter)) return false;
    if (qLower) {
      const hay = `${m.display_name ?? ""} ${m.email ?? ""} ${m.title ?? ""} ${m.role_keys.join(" ")}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  };
  const matchInvite = (inv: OrganizationChartInvitation) => {
    if (statusFilter === "active" || statusFilter === "inactive") return false;
    if (roleFilter !== "all" && !inv.role_keys.includes(roleFilter)) return false;
    if (qLower) {
      const hay = `${inv.email} ${inv.role_keys.join(" ")}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  };

  const visibleTenants = allTenants
    .filter((t) => tenantFilter === "all" || t.id === tenantFilter)
    .map((t) => ({
      ...t,
      leadership: branchFilter === "all" || branchFilter === "leadership" ? t.leadership.filter(matchMember) : [],
      unassigned_members: branchFilter === "all" || branchFilter === "org_wide" ? t.unassigned_members.filter(matchMember) : [],
      unassigned_invitations: branchFilter === "all" || branchFilter === "org_wide" ? t.unassigned_invitations.filter(matchInvite) : [],
      branches: t.branches
        .filter((b) => branchFilter === "all" || branchFilter === b.id)
        .map((b) => ({
          ...b,
          members: b.members.filter(matchMember),
          invitations: b.invitations.filter(matchInvite),
        }))
        .filter((b) => b.members.length > 0 || b.invitations.length > 0 || (!qLower && roleFilter === "all" && statusFilter === "all")),
    }))
    .filter(
      (t) =>
        t.leadership.length > 0 ||
        t.unassigned_members.length > 0 ||
        t.unassigned_invitations.length > 0 ||
        t.branches.length > 0 ||
        (!qLower && roleFilter === "all" && statusFilter === "all" && branchFilter === "all"),
    );

  const branchOptions = allTenants
    .filter((t) => tenantFilter === "all" || t.id === tenantFilter)
    .flatMap((t) => t.branches.map((b) => ({ value: b.id, label: allTenants.length > 1 && tenantFilter === "all" ? `${t.name} · ${b.name}` : b.name })));

  const hasFilters = !!(q || branchFilter !== "all" || roleFilter !== "all" || statusFilter !== "all" || (allTenants.length > 1 && tenantFilter !== "all"));
  const activeTenantMembers = allTenants
    .filter((t) => tenantFilter === "all" || t.id === tenantFilter)
    .flatMap((t) => [...t.leadership, ...t.unassigned_members, ...t.branches.flatMap((b) => b.members)]);

  const openAdd = (reportsToId = "", branchId = "") => {
    setForm({
      email: "",
      display_name: "",
      phone: "",
      title: "",
      role_key: "salesperson",
      reports_to_id: reportsToId,
      branch_id: branchId || branchesQ.data?.[0]?.id || "",
      is_active: true,
    });
    setAddModal(true);
  };

  const openEdit = (m: OrganizationChartMember, branchId = "") => {
    setEditMember(m);
    setForm({
      email: m.email ?? "",
      display_name: m.display_name ?? "",
      phone: m.phone ?? "",
      title: m.title ?? "",
      role_key: m.role_keys[0] ?? "salesperson",
      reports_to_id: m.reports_to_id ?? "",
      branch_id: branchId,
      is_active: m.membership_is_active,
    });
  };

  return (
    <div className="stack">
      <div className="grid grid-3">
        <Stat label={isPlatformView ? "Organizations" : "Branches"} value={isPlatformView ? allTenants.length : totalBranches} hint={isPlatformView ? `${totalBranches} total branches` : "Active company branches"} onClick={() => setTileModal("orgs")} />
        <Stat label="Active Members" value={totalMembers} tone="info" hint="Assigned across leadership & branches" onClick={() => setTileModal("members")} />
        <Stat label="Pending Invitations" value={totalInvites} tone={totalInvites > 0 ? "warning" : "success"} hint={totalInvites > 0 ? "Awaiting acceptance" : "All invitations accepted"} onClick={() => setTileModal("invites")} />
      </div>

      <div className="filter-toolbar">
        <div style={{ flex: "1 1 200px", minWidth: "170px" }}>
          <Input placeholder="Search member name, email, title…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {allTenants.length > 1 && (
          <div style={{ flex: "0 1 190px", minWidth: "150px" }}>
            <Select
              aria-label="Filter organization"
              value={tenantFilter}
              onChange={(e) => {
                setTenantFilter(e.target.value);
                setBranchFilter("all");
              }}
              options={[
                { value: "all", label: "All organizations" },
                ...allTenants.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          </div>
        )}
        <div style={{ flex: "0 1 180px", minWidth: "145px" }}>
          <Select
            aria-label="Filter branch or level"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            options={[
              { value: "all", label: "All levels & branches" },
              { value: "leadership", label: "Company leadership" },
              { value: "org_wide", label: "Company-wide / Projects" },
              ...branchOptions,
            ]}
          />
        </div>
        <div style={{ flex: "0 1 155px", minWidth: "130px" }}>
          <Select
            aria-label="Filter role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            options={[
              { value: "all", label: "All roles" },
              { value: "tenant_admin", label: "Tenant admin" },
              { value: "broker", label: "Broker" },
              { value: "salesperson", label: "Salesperson" },
              { value: "accounts", label: "Accounts" },
              { value: "builder", label: "Builder" },
            ]}
          />
        </div>
        <div style={{ flex: "0 1 140px", minWidth: "120px" }}>
          <Select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            options={[
              { value: "all", label: "All statuses" },
              { value: "active", label: "Active only" },
              { value: "inactive", label: "Inactive only" },
              { value: "pending", label: "Pending invites" },
            ]}
          />
        </div>
        {hasFilters && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setQ("");
              setTenantFilter(allTenants.length > 1 ? "all" : (me.tenant_id ?? "all"));
              setBranchFilter("all");
              setRoleFilter("all");
              setStatusFilter("all");
            }}
          >
            Reset
          </Button>
        )}
        {canManage && (
          <Button size="sm" variant="primary" onClick={() => openAdd()}>
            + Add staff
          </Button>
        )}
      </div>

      {chart.isLoading && <div className="card"><LoadingState label="Loading organization…" /></div>}
      {!chart.isLoading && visibleTenants.length === 0 && <Empty>No organization members match the selected filters.</Empty>}
      {visibleTenants.map((tenant) => (
        <TenantTree
          key={tenant.id}
          tenant={tenant}
          canManage={canManage}
          onSelectMember={(member, groupName) => setSelected({ member, tenantName: tenant.name, groupName })}
          onEditMember={(member, branchId) => openEdit(member, branchId)}
          onAddReport={(member, branchId) => openAdd(member.membership_id, branchId)}
          onToggleStatus={(member, active) => updateMut.mutate({ id: member.membership_id, body: { is_active: active } })}
        />
      ))}
      {selected && (
        <MemberDetails
          selected={selected}
          canManage={canManage}
          onEdit={() => {
            const m = selected.member;
            setSelected(null);
            openEdit(m);
          }}
          onClose={() => setSelected(null)}
        />
      )}
      {addModal && (
        <Modal title="Add Staff Member" onClose={() => setAddModal(false)}>
          <div className="stack" style={{ gap: "12px" }}>
            <Field label="Email">
              <Input value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="name@company.com" />
            </Field>
            <div className="grid grid-2">
              <Field label="Full Name">
                <Input value={form.display_name} onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))} placeholder="Abhiraj" />
              </Field>
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="+91..." />
              </Field>
            </div>
            <div className="grid grid-2">
              <Field label="Role">
                <Select
                  value={form.role_key}
                  onChange={(e) => setForm((f) => ({ ...f, role_key: e.target.value }))}
                  options={(rolesQ.data ?? []).map((r) => ({ value: r.key, label: r.name }))}
                />
              </Field>
              <Field label="Reports To">
                <Select
                  value={form.reports_to_id}
                  placeholder="Top of hierarchy (no manager)"
                  onChange={(e) => setForm((f) => ({ ...f, reports_to_id: e.target.value }))}
                  options={activeTenantMembers.map((m) => ({ value: m.membership_id, label: m.display_name || m.email || "Staff" }))}
                />
              </Field>
            </div>
            <Field label="Branch (required for Salesperson / Broker)">
              <Select
                value={form.branch_id}
                placeholder="No branch"
                onChange={(e) => setForm((f) => ({ ...f, branch_id: e.target.value }))}
                options={(branchesQ.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
              />
            </Field>
            <Button variant="primary" disabled={!form.email.trim() || createMut.isPending} onClick={() => createMut.mutate()}>
              {createMut.isPending ? "Creating..." : "Create Staff Member"}
            </Button>
          </div>
        </Modal>
      )}
      {editMember && (
        <Modal title={`Edit ${editMember.display_name || editMember.email}`} onClose={() => setEditMember(null)}>
          <div className="stack" style={{ gap: "12px" }}>
            <div className="grid grid-2">
              <Field label="Full Name">
                <Input value={form.display_name} onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))} />
              </Field>
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
              </Field>
            </div>
            <div className="grid grid-2">
              <Field label="Role">
                <Select
                  value={form.role_key}
                  onChange={(e) => setForm((f) => ({ ...f, role_key: e.target.value }))}
                  options={(rolesQ.data ?? []).map((r) => ({ value: r.key, label: r.name }))}
                />
              </Field>
              <Field label="Reports To">
                <Select
                  value={form.reports_to_id}
                  placeholder="Top of hierarchy (no manager)"
                  onChange={(e) => setForm((f) => ({ ...f, reports_to_id: e.target.value }))}
                  options={activeTenantMembers
                    .filter((m) => m.membership_id !== editMember.membership_id)
                    .map((m) => ({ value: m.membership_id, label: m.display_name || m.email || "Staff" }))}
                />
              </Field>
            </div>
            <Field label="Branch">
              <Select
                value={form.branch_id}
                placeholder="No branch"
                onChange={(e) => setForm((f) => ({ ...f, branch_id: e.target.value }))}
                options={(branchesQ.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
              />
            </Field>
            <Button
              variant="primary"
              disabled={updateMut.isPending}
              onClick={() =>
                updateMut.mutate({
                  id: editMember.membership_id,
                  body: {
                    display_name: form.display_name || undefined,
                    phone: form.phone || undefined,
                    role_keys: [form.role_key],
                    reports_to_id: form.reports_to_id || null,
                    ...(form.branch_id ? { branch_id: form.branch_id } : {}),
                    is_active: form.is_active,
                  },
                })
              }
            >
              {updateMut.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "orgs"
              ? isPlatformView ? "Organizations & branches" : "Company branches"
              : tileModal === "members"
                ? "Active members"
                : "Pending invitations"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {tileModal === "orgs" && (
              <Table
                rows={allTenants.flatMap((t) =>
                  t.branches.length > 0
                    ? t.branches.map((b) => ({ id: b.id, tenant: t.name, branch: b.name, count: b.members.length }))
                    : [{ id: t.id, tenant: t.name, branch: "No branches", count: t.leadership.length + t.unassigned_members.length }],
                )}
                empty="No organizations or branches."
                columns={[
                  { key: "t", header: "Organization", render: (r) => <strong>{r.tenant}</strong> },
                  { key: "b", header: "Branch", render: (r) => r.branch },
                  { key: "c", header: "Members", render: (r) => r.count },
                ]}
              />
            )}
            {tileModal === "members" && (
              <Table
                rows={allTenants.flatMap((t) => [
                  ...t.leadership,
                  ...t.unassigned_members,
                  ...t.branches.flatMap((b) => b.members),
                ])}
                empty="No active members."
                columns={[
                  { key: "n", header: "Name", render: (m) => <strong>{m.display_name ?? m.email}</strong> },
                  { key: "e", header: "Email", render: (m) => m.email },
                  { key: "r", header: "Roles", render: (m) => m.role_keys.join(", ") },
                ]}
              />
            )}
            {tileModal === "invites" && (
              <Table
                rows={allTenants.flatMap((t) => [
                  ...t.unassigned_invitations,
                  ...t.branches.flatMap((b) => b.invitations),
                ])}
                empty="No pending invitations."
                columns={[
                  { key: "e", header: "Email", render: (i) => <strong>{i.email}</strong> },
                  { key: "r", header: "Roles", render: (i) => i.role_keys.join(", ") },
                  { key: "ex", header: "Expires", render: (i) => <DateText value={i.expires_at} /> },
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

function TenantTree({
  tenant,
  canManage,
  onSelectMember,
  onEditMember,
  onAddReport,
  onToggleStatus,
}: {
  tenant: OrganizationChartTenant;
  canManage: boolean;
  onSelectMember: (member: OrganizationChartMember, groupName: string) => void;
  onEditMember: (member: OrganizationChartMember, branchId?: string) => void;
  onAddReport: (member: OrganizationChartMember, branchId?: string) => void;
  onToggleStatus: (member: OrganizationChartMember, active: boolean) => void;
}) {
  const memberCount = tenant.branches.reduce((sum, branch) => sum + branch.members.length, tenant.leadership.length + tenant.unassigned_members.length);
  const inviteCount = tenant.branches.reduce((sum, branch) => sum + branch.invitations.length, tenant.unassigned_invitations.length);
  const hasTier1 = tenant.leadership.length > 0 || tenant.unassigned_members.length > 0 || tenant.unassigned_invitations.length > 0;
  const hasBranches = tenant.branches.length > 0;

  return (
    <section className="ot-wrap">
      {/* Level 0: Root Company Node */}
      <header className="ot-root-card">
        <div className="org-tree-kicker">COMPANY ROOT</div>
        <h2 style={{ margin: 0 }}>{tenant.name}</h2>
        <div className="row muted small" style={{ justifyContent: "center", gap: 8 }}>
          <span className="row" style={{ gap: 5 }}>
            <span className={`ot-status-dot ${tenant.is_active ? "active" : "inactive"}`} />
            <span>{tenant.is_active ? "Active" : "Inactive"}</span>
          </span>
          <span>·</span>
          <span>{tenant.branches.length} {tenant.branches.length === 1 ? "branch" : "branches"}</span>
          <span>·</span>
          <span>{memberCount} {memberCount === 1 ? "member" : "members"}</span>
          {inviteCount > 0 && (
            <>
              <span>·</span>
              <span style={{ color: "var(--warning)", fontWeight: 600 }}>{inviteCount} pending</span>
            </>
          )}
        </div>
      </header>

      {/* Level 1: Company Leadership & Org-Wide */}
      {hasTier1 && (
        <>
          <div className="ot-stem" />
          <span className="ot-tier-label">Level 1 · Company Leadership &amp; Org-Wide</span>
          <div className="ot-stem" style={{ height: 12 }} />
          <div className="ot-tier-row">
            {tenant.leadership.length > 0 && (
              <div className="ot-tier-card">
                <div className="ot-tier-card-head">
                  <span><strong>Company leadership</strong> <span className="muted small mono">LEADERSHIP</span></span>
                  <Badge tone="info">{tenant.leadership.length}</Badge>
                </div>
                <div className="ot-tier-card-body">
                  <PeopleGrid
                    members={tenant.leadership}
                    invitations={[]}
                    groupName="Company leadership"
                    canManage={canManage}
                    onSelectMember={onSelectMember}
                    onEditMember={(m) => onEditMember(m)}
                    onAddReport={(m) => onAddReport(m)}
                    onToggleStatus={onToggleStatus}
                  />
                </div>
              </div>
            )}
            {(tenant.unassigned_members.length > 0 || tenant.unassigned_invitations.length > 0) && (
              <div className="ot-tier-card">
                <div className="ot-tier-card-head">
                  <span><strong>Company-wide / Projects</strong> <span className="muted small mono">ORG-WIDE</span></span>
                  <Badge tone="neutral">{tenant.unassigned_members.length}</Badge>
                </div>
                <div className="ot-tier-card-body">
                  <PeopleGrid
                    members={tenant.unassigned_members}
                    invitations={tenant.unassigned_invitations}
                    groupName="Company-wide / Projects"
                    canManage={canManage}
                    onSelectMember={onSelectMember}
                    onEditMember={(m) => onEditMember(m)}
                    onAddReport={(m) => onAddReport(m)}
                    onToggleStatus={onToggleStatus}
                  />
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Level 2: Branches (with Branch Heads above Branch Team) */}
      {hasBranches && (
        <>
          <div className="ot-stem" />
          <span className="ot-tier-label">Level 2 · Branches</span>
          <div className="ot-stem" style={{ height: 12 }} />
          <div className="ot-tier-row">
            {tenant.branches.map((branch) => (
              <BranchNode
                key={branch.id}
                branch={branch}
                canManage={canManage}
                onSelectMember={onSelectMember}
                onEditMember={(m) => onEditMember(m, branch.id)}
                onAddReport={(m) => onAddReport(m, branch.id)}
                onToggleStatus={onToggleStatus}
              />
            ))}
          </div>
        </>
      )}

      {!hasTier1 && !hasBranches && (
        <p className="muted" style={{ marginTop: 16 }}>No branches, members, or invitations yet.</p>
      )}
    </section>
  );
}

function BranchNode({
  branch,
  canManage,
  onSelectMember,
  onEditMember,
  onAddReport,
  onToggleStatus,
}: {
  branch: OrganizationChartBranch;
  canManage: boolean;
  onSelectMember: (member: OrganizationChartMember, groupName: string) => void;
  onEditMember: (member: OrganizationChartMember) => void;
  onAddReport: (member: OrganizationChartMember) => void;
  onToggleStatus: (member: OrganizationChartMember, active: boolean) => void;
}) {
  const heads = branch.members.filter((m) => m.role_keys.includes("broker"));
  const team = branch.members.filter((m) => !m.role_keys.includes("broker"));

  return (
    <div className="ot-tier-card" style={{ maxWidth: 680 }}>
      <div className="ot-tier-card-head">
        <span><strong>{branch.name}</strong> <span className="muted small mono">{branch.code}</span></span>
        <Badge tone={branch.is_active ? "success" : "danger"}>{branch.is_active ? "Active" : "Inactive"}</Badge>
      </div>
      <div className="ot-tier-card-body">
        {heads.length > 0 && (
          <div>
            <div className="ot-sublevel-label">Branch Head (Broker / Manager)</div>
            <PeopleGrid
              members={heads}
              invitations={[]}
              groupName={branch.name}
              canManage={canManage}
              onSelectMember={onSelectMember}
              onEditMember={onEditMember}
              onAddReport={onAddReport}
              onToggleStatus={onToggleStatus}
            />
          </div>
        )}
        {heads.length > 0 && (team.length > 0 || branch.invitations.length > 0) && (
          <div className="ot-branch-divider">
            <div className="ot-stem" style={{ height: 14 }} />
          </div>
        )}
        {(team.length > 0 || branch.invitations.length > 0) && (
          <div>
            <div className="ot-sublevel-label">Branch Team</div>
            <PeopleGrid
              members={team}
              invitations={branch.invitations}
              groupName={branch.name}
              canManage={canManage}
              onSelectMember={onSelectMember}
              onEditMember={onEditMember}
              onAddReport={onAddReport}
              onToggleStatus={onToggleStatus}
            />
          </div>
        )}
        {branch.members.length === 0 && branch.invitations.length === 0 && (
          <p className="muted small" style={{ margin: 0 }}>No members or invitations in this branch.</p>
        )}
      </div>
    </div>
  );
}

function PeopleGrid({
  members,
  invitations,
  groupName,
  canManage,
  onSelectMember,
  onEditMember,
  onAddReport,
  onToggleStatus,
}: {
  members: OrganizationChartMember[];
  invitations: OrganizationChartInvitation[];
  groupName: string;
  canManage: boolean;
  onSelectMember: (member: OrganizationChartMember, groupName: string) => void;
  onEditMember: (member: OrganizationChartMember) => void;
  onAddReport: (member: OrganizationChartMember) => void;
  onToggleStatus: (member: OrganizationChartMember, active: boolean) => void;
}) {
  return (
    <div className="ot-person-grid">
      {members.map((member) => {
        const displayName = member.display_name ?? member.email ?? "Unnamed member";
        const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "U";
        const active = member.membership_is_active && member.user_is_active;
        return (
          <div
            key={member.membership_id}
            role="button"
            tabIndex={0}
            className="ot-person-card"
            onClick={() => onSelectMember(member, groupName)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onSelectMember(member, groupName);
            }}
            aria-label={`View ${displayName}`}
            style={{ cursor: "pointer", textAlign: "left" }}
          >
            <div className="org-member-row" style={{ minWidth: 0, flex: 1 }}>
              <span className="org-avatar">{initials}</span>
              <div className="org-person-main">
                <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <strong style={{ fontSize: 13 }}>{displayName}</strong>
                  <span className={`ot-status-dot ${active ? "active" : "inactive"}`} title={active ? "Active" : "Inactive"} />
                </span>
                {member.email && member.display_name && <span className="muted small">{member.email}</span>}
                {member.reports_to_name && (
                  <span className="muted small" style={{ fontSize: "11px" }}>Reports to {member.reports_to_name}</span>
                )}
                <div className="row org-role-list">
                  {member.role_keys.map((role) => <Badge key={role}>{humanize(role)}</Badge>)}
                  {(member.direct_reports_count ?? 0) > 0 && (
                    <Badge tone="info">{member.direct_reports_count} report{member.direct_reports_count === 1 ? "" : "s"}</Badge>
                  )}
                  {!active && <Badge tone="danger">Inactive</Badge>}
                </div>
                {canManage && (
                  <div
                    className="row"
                    style={{ justifyContent: "space-between", alignItems: "center", marginTop: "8px", paddingTop: "6px", borderTop: "1px solid var(--border)" }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label className="row" style={{ gap: "5px", alignItems: "center", fontSize: "11px", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={member.membership_is_active}
                        onChange={(e) => onToggleStatus(member, e.target.checked)}
                      />
                      <span className="muted">Status</span>
                    </label>
                    <div className="row" style={{ gap: "2px" }}>
                      <Button size="sm" variant="ghost" onClick={() => onEditMember(member)} title="Edit staff">✎</Button>
                      <Button size="sm" variant="ghost" onClick={() => onAddReport(member)} title="Add direct report">+👤</Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {invitations.map((invitation) => {
        const expired = invitation.expires_at !== null && new Date(invitation.expires_at).getTime() < Date.now();
        return (
          <div key={invitation.id} className="ot-person-card ot-invite">
            <div className="org-person-main">
              <strong style={{ fontSize: 13 }}>{invitation.email}</strong>
              <span className="muted small">Invited <DateText value={invitation.created_at} /></span>
              <div className="row org-role-list">
                {invitation.role_keys.map((role) => <Badge key={role}>{humanize(role)}</Badge>)}
                <Badge tone={expired ? "danger" : "warning"}>{expired ? "Expired" : "Pending"}</Badge>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MemberDetails({
  selected,
  canManage,
  onEdit,
  onClose,
}: {
  selected: SelectedMember;
  canManage: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const { member } = selected;
  const me = useMe();
  const allowed = useCan();
  const navigate = useNavigate();
  return (
    <Modal title={member.display_name ?? member.email ?? "Member details"} onClose={onClose}>
      <div className="stack">
        <div className="grid grid-2">
          <Field label="Email">{member.email ?? "—"}</Field>
          <Field label="Phone">{member.phone ?? "—"}</Field>
          <Field label="Title">{member.title ?? "—"}</Field>
          <Field label="Organization">{selected.tenantName}</Field>
          <Field label="Group">{selected.groupName}</Field>
          <Field label="Reports to">{member.reports_to_name ?? "Top of hierarchy"}</Field>
          <Field label="Direct reports">{member.direct_reports_count ?? 0}</Field>
          <Field label="Last sign in">{member.last_login_at ? <DateText value={member.last_login_at} time /> : "Never"}</Field>
        </div>
        <Field label="Roles">
          <div className="row">{member.role_keys.map((role) => <Badge key={role}>{humanize(role)}</Badge>)}</div>
        </Field>
        <div className="row">
          <Field label="Membership status"><Badge tone={member.membership_is_active ? "success" : "danger"}>{member.membership_is_active ? "Active" : "Inactive"}</Badge></Field>
          <Field label="Account status"><Badge tone={member.user_is_active ? "success" : "danger"}>{member.user_is_active ? "Active" : "Inactive"}</Badge></Field>
        </div>
        <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
          {canManage && (
            <Button onClick={onEdit}>✎ Edit staff</Button>
          )}
          {!me.is_system_admin && member.user_id !== me.id && member.membership_is_active && allowed(P.CHAT_WRITE) && me.features?.messaging !== false && (
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                navigate(`/messages?dm=${member.user_id}`);
              }}
            >
              💬 Message
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
