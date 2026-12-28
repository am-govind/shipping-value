import { P, type Permission } from "@landcrm/domain";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { Button, Input, PageHeader } from "../../components/ui";
import { useCan, useMe } from "../../lib/auth";
import { BranchesAdmin } from "./BranchesAdmin";
import { AuditAdmin, DocumentAdmin, GeographyAdmin, ScoringAdmin, TenantsAdmin } from "./ConfigAdmin";
import { FeaturesAdmin } from "./FeaturesAdmin";
import { OrganizationChartAdmin } from "./OrganizationChartAdmin";
import { SettingsAdmin } from "./SettingsAdmin";
import { InvitationsAdmin, MembersAdmin, RolesAdmin } from "./TeamAdmin";
import { WorkflowAdmin } from "./WorkflowAdmin";

type SectionGroup = "Directory & Access" | "CRM Configuration" | "System & Governance";

function SectionIcon({ name }: { name: string }) {
  const props = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "organization":
      return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="8.5" y="14" width="7" height="7" rx="1.5" /><path d="M6.5 10v2h11v-2M12 12v2" /></svg>;
    case "members":
      return <svg {...props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
    case "branches":
      return <svg {...props}><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>;
    case "invitations":
      return <svg {...props}><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>;
    case "roles":
      return <svg {...props}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>;
    case "workflows":
      return <svg {...props}><circle cx="6" cy="6" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8.59 7.41 15.42 16.6M18 6a3 3 0 1 0 0 .01" /></svg>;
    case "documents":
      return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M9 15l2 2 4-4" /></svg>;
    case "scoring":
      return <svg {...props}><path d="M3 3v18h18" /><path d="m19 9-5 5-4-4-3 3" /></svg>;
    case "geography":
      return <svg {...props}><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" /><line x1="9" y1="3" x2="9" y2="18" /><line x1="15" y1="6" x2="15" y2="21" /></svg>;
    case "settings":
      return <svg {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
    case "audit":
      return <svg {...props}><path d="M12 8v4l3 3" /><circle cx="12" cy="12" r="9" /></svg>;
    case "tenants":
      return <svg {...props}><path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01" /></svg>;
    case "features":
    default:
      return <svg {...props}><rect x="2" y="6" width="20" height="12" rx="6" /><circle cx="16" cy="12" r="3" /></svg>;
  }
}

const GROUP_TONE: Record<SectionGroup, string> = {
  "Directory & Access": "dir",
  "CRM Configuration": "crm",
  "System & Governance": "gov",
};

const SECTIONS: {
  key: string;
  label: string;
  description: string;
  group: SectionGroup;
  tag: string;
  p?: Permission;
  systemAdmin?: boolean;
  tenantAdmin?: boolean;
}[] = [
  {
    key: "organization",
    label: "Organization",
    tag: "Hierarchy",
    description: "Visual org chart, reporting hierarchy, and team directory across branches.",
    group: "Directory & Access",
    systemAdmin: true,
    tenantAdmin: true,
  },
  {
    key: "members",
    label: "Members",
    tag: "Users",
    description: "Manage active users, titles, role assignments, and account status.",
    group: "Directory & Access",
    p: P.USER_MANAGE,
  },
  {
    key: "branches",
    label: "Branches",
    tag: "Offices",
    description: "Configure regional offices, branch codes, and branch-scoped teams.",
    group: "Directory & Access",
    p: P.BRANCH_MANAGE,
  },
  {
    key: "invitations",
    label: "Invitations",
    tag: "Onboarding",
    description: "Send and track pending teammate invitations and onboarding links.",
    group: "Directory & Access",
    p: P.USER_MANAGE,
  },
  {
    key: "roles",
    label: "Roles & permissions",
    tag: "Access",
    description: "Define custom roles and fine-grained read/write/approve permissions.",
    group: "Directory & Access",
    p: P.ROLE_MANAGE,
  },
  {
    key: "workflows",
    label: "Workflows",
    tag: "Pipelines",
    description: "Activate deal workflows, tailor stage labels & SLAs, or author custom templates.",
    group: "CRM Configuration",
    p: P.WORKFLOW_CONFIGURE,
  },
  {
    key: "documents",
    label: "Document rules",
    tag: "Checklists",
    description: "Configure document classifications and required checklists by land type.",
    group: "CRM Configuration",
    p: P.DOCUMENT_CONFIGURE,
  },
  {
    key: "scoring",
    label: "Scoring",
    tag: "Models",
    description: "Tune deal scoring factors, weights, and readiness thresholds.",
    group: "CRM Configuration",
    p: P.SCORING_CONFIGURE,
  },
  {
    key: "geography",
    label: "Geography",
    tag: "Regions",
    description: "Manage states, districts, tehsils, and villages for parcel tagging.",
    group: "CRM Configuration",
    p: P.GEOGRAPHY_MANAGE,
  },
  {
    key: "settings",
    label: "Company settings",
    tag: "Profile & Bank",
    description: "Company profile, bank & UPI details, terminology, and billing defaults.",
    group: "System & Governance",
    p: P.TENANT_MANAGE,
  },
  {
    key: "audit",
    label: "Audit log",
    tag: "Compliance",
    description: "Inspect immutable activity trails across deals, payments, and governance.",
    group: "System & Governance",
    p: P.AUDIT_READ,
  },
  {
    key: "tenants",
    label: "Tenants",
    tag: "Platform",
    description: "Create organizations, switch workspaces, and manage tenant administrators.",
    group: "System & Governance",
    systemAdmin: true,
  },
  {
    key: "features",
    label: "Features",
    tag: "Rollout",
    description: "Enable or disable platform modules per organization with instant rollout.",
    group: "System & Governance",
    systemAdmin: true,
  },
];

const GROUPS: SectionGroup[] = ["Directory & Access", "CRM Configuration", "System & Governance"];

export function AdminPage() {
  const me = useMe();
  const allowed = useCan();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const visible = SECTIONS.filter((s) => {
    if (s.key === "scoring" && !me.is_system_admin && me.features?.deal_scoring === false) return false;
    if (s.systemAdmin && me.is_system_admin) return true;
    if (s.tenantAdmin && me.tenant_id && me.role_keys.includes("tenant_admin")) return true;
    if (s.systemAdmin || s.tenantAdmin) return false;
    return allowed(s.p!);
  });

  if (visible.length === 0) {
    return <PageHeader title="Administration" subtitle="You do not have access to any administration area." />;
  }

  const requestedTab = params.get("tab");
  const activeSection = requestedTab ? visible.find((s) => s.key === requestedTab) ?? null : null;

  if (!activeSection) {
    const q = search.trim().toLowerCase();
    return (
      <div className="stack" style={{ gap: "22px" }}>
        <PageHeader
          title="Administration"
          subtitle="Manage organization structure, CRM configuration, and governance."
          actions={
            <div style={{ width: 260 }}>
              <Input
                placeholder="Filter admin areas…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          }
        />
        {GROUPS.map((group) => {
          const items = visible.filter(
            (s) => s.group === group && (!q || `${s.label} ${s.description} ${s.tag}`.toLowerCase().includes(q)),
          );
          if (items.length === 0) return null;
          const tone = GROUP_TONE[group];
          return (
            <section key={group} className="admin-dir-group">
              <div className="admin-dir-group-head">
                <h2 className="admin-dir-heading">{group}</h2>
                <span className="admin-dir-count">{items.length}</span>
              </div>
              <div className="admin-dir-grid">
                {items.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className={`admin-dir-tile admin-dir-tile--${tone}`}
                    onClick={() => setParams({ tab: s.key })}
                  >
                    <div className="admin-dir-tile-top">
                      <span className={`admin-dir-tile-icon admin-dir-tile-icon--${tone}`} aria-hidden="true">
                        <SectionIcon name={s.key} />
                      </span>
                      <span className="admin-dir-tile-tag">{s.tag}</span>
                    </div>
                    <div className="admin-dir-tile-body">
                      <div className="admin-dir-tile-title">
                        <span>{s.label}</span>
                        <span className="admin-dir-tile-arrow" aria-hidden="true">→</span>
                      </div>
                      <div className="admin-dir-tile-desc">{s.description}</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  const tab = activeSection.key;
  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title={activeSection.label}
        subtitle={`${activeSection.group} · ${activeSection.description}`}
        actions={
          <Button size="sm" onClick={() => setParams({})}>
            ← All administration
          </Button>
        }
      />
      <div className="admin-panel">
        {tab === "organization" && <OrganizationChartAdmin />}
        {tab === "members" && <MembersAdmin onInvite={() => setParams({ tab: "invitations" })} />}
        {tab === "branches" && <BranchesAdmin />}
        {tab === "invitations" && <InvitationsAdmin />}
        {tab === "roles" && <RolesAdmin />}
        {tab === "workflows" && <WorkflowAdmin />}
        {tab === "documents" && <DocumentAdmin />}
        {tab === "scoring" && <ScoringAdmin />}
        {tab === "geography" && <GeographyAdmin />}
        {tab === "settings" && <SettingsAdmin />}
        {tab === "audit" && <AuditAdmin />}
        {tab === "tenants" && <TenantsAdmin />}
        {tab === "features" && <FeaturesAdmin />}
      </div>
    </div>
  );
}
