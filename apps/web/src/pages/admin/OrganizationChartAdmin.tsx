import { humanize, P, type OrganizationChartBranch, type OrganizationChartInvitation, type OrganizationChartMember, type OrganizationChartTenant } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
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
  const [selected, setSelected] = useState<SelectedMember | null>(null);
  const [tenantFilter, setTenantFilter] = useState<string>(() => me.tenant_id ?? "all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "pending">("all");
  const [q, setQ] = useState("");
  const [tileModal, setTileModal] = useState<"orgs" | "members" | "invites" | null>(null);

  const chart = useQuery({ queryKey: ["organization-chart"], queryFn: api.organizationChart });
  const isPlatformView = me.is_system_admin;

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
      </div>

      {chart.isLoading && <div className="card"><LoadingState label="Loading organization…" /></div>}
      {!chart.isLoading && visibleTenants.length === 0 && <Empty>No organization members match the selected filters.</Empty>}
      {visibleTenants.map((tenant) => (
        <TenantTree
          key={tenant.id}
          tenant={tenant}
          onSelectMember={(member, groupName) => setSelected({ member, tenantName: tenant.name, groupName })}
        />
      ))}
      {selected && <MemberDetails selected={selected} onClose={() => setSelected(null)} />}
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

function TenantTree({ tenant, onSelectMember }: { tenant: OrganizationChartTenant; onSelectMember: (member: OrganizationChartMember, groupName: string) => void }) {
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
                  <PeopleGrid members={tenant.leadership} invitations={[]} groupName="Company leadership" onSelectMember={onSelectMember} />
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
                  <PeopleGrid members={tenant.unassigned_members} invitations={tenant.unassigned_invitations} groupName="Company-wide / Projects" onSelectMember={onSelectMember} />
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
              <BranchNode key={branch.id} branch={branch} onSelectMember={onSelectMember} />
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

function BranchNode({ branch, onSelectMember }: { branch: OrganizationChartBranch; onSelectMember: (member: OrganizationChartMember, groupName: string) => void }) {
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
            <PeopleGrid members={heads} invitations={[]} groupName={branch.name} onSelectMember={onSelectMember} />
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
            <PeopleGrid members={team} invitations={branch.invitations} groupName={branch.name} onSelectMember={onSelectMember} />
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
  onSelectMember,
}: {
  members: OrganizationChartMember[];
  invitations: OrganizationChartInvitation[];
  groupName: string;
  onSelectMember: (member: OrganizationChartMember, groupName: string) => void;
}) {
  return (
    <div className="ot-person-grid">
      {members.map((member) => {
        const displayName = member.display_name ?? member.email ?? "Unnamed member";
        const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "U";
        const active = member.membership_is_active && member.user_is_active;
        return (
          <button
            key={member.membership_id}
            type="button"
            className="ot-person-card"
            onClick={() => onSelectMember(member, groupName)}
            aria-label={`View ${displayName}`}
          >
            <div className="org-member-row" style={{ minWidth: 0, flex: 1 }}>
              <span className="org-avatar">{initials}</span>
              <div className="org-person-main">
                <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <strong style={{ fontSize: 13 }}>{displayName}</strong>
                  <span className={`ot-status-dot ${active ? "active" : "inactive"}`} title={active ? "Active" : "Inactive"} />
                </span>
                {member.email && member.display_name && <span className="muted small">{member.email}</span>}
                <div className="row org-role-list">
                  {member.role_keys.map((role) => <Badge key={role}>{humanize(role)}</Badge>)}
                  {!active && <Badge tone="danger">Inactive</Badge>}
                </div>
              </div>
            </div>
          </button>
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

function MemberDetails({ selected, onClose }: { selected: SelectedMember; onClose: () => void }) {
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
          <Field label="Last sign in">{member.last_login_at ? <DateText value={member.last_login_at} time /> : "Never"}</Field>
        </div>
        <Field label="Roles">
          <div className="row">{member.role_keys.map((role) => <Badge key={role}>{humanize(role)}</Badge>)}</div>
        </Field>
        <div className="row">
          <Field label="Membership status"><Badge tone={member.membership_is_active ? "success" : "danger"}>{member.membership_is_active ? "Active" : "Inactive"}</Badge></Field>
          <Field label="Account status"><Badge tone={member.user_is_active ? "success" : "danger"}>{member.user_is_active ? "Active" : "Inactive"}</Badge></Field>
        </div>
        {!me.is_system_admin && member.user_id !== me.id && member.membership_is_active && allowed(P.CHAT_WRITE) && me.features?.messaging !== false && (
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                navigate(`/messages?dm=${member.user_id}`);
              }}
            >
              💬 Message
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
