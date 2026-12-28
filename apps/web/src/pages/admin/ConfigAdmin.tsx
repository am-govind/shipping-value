import { humanize, LAND_TYPES, type GeoUnit } from "@landcrm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { GEO_LEVELS, type GeoLevel } from "../../components/GeoPicker";
import { AuditDetails } from "../../components/AuditDetails";
import { userName, useUsers } from "../../components/TasksPanel";
import { Badge, Button, Card, DateText, Field, Input, KV, LoadingState, Modal, Select, Stat, Table, Tabs, TextArea, useAction } from "../../components/ui";
import { api, getTenantId, setBranchId, setTenantId } from "../../lib/api";
import { useMe } from "../../lib/auth";

const DOC_CATEGORIES = ["ownership", "property", "transaction", "identity", "financial", "internal"] as const;

// ---- Documents ----

export function DocumentAdmin() {
  const classes = useQuery({ queryKey: ["document-classes"], queryFn: api.documents.classes });
  const rules = useQuery({ queryKey: ["document-rules"], queryFn: api.documents.rules });
  const [subTab, setSubTab] = useState<"rules" | "types">("rules");
  const [creating, setCreating] = useState(false);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [rule, setRule] = useState({ scope: "deal", class_id: "", land_types: [] as string[] });
  const [docSearch, setDocSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [sensitiveOnly, setSensitiveOnly] = useState(false);
  const [expiryOnly, setExpiryOnly] = useState(false);
  const [tileModal, setTileModal] = useState<"rules" | "types" | "sensitive" | null>(null);

  const inv = [["document-rules"], ["documents"]];
  const addRule = useAction(() => api.documents.createRule(rule), {
    invalidate: inv,
    success: "Rule added",
    onSuccess: () => setRule({ ...rule, class_id: "", land_types: [] }),
  });
  const deactivate = useAction(api.documents.deactivateRule, { invalidate: inv });

  const activeRules = (rules.data ?? []).filter((r) => r.is_active);
  const allClasses = classes.data ?? [];
  const sensitiveCount = allClasses.filter((c) => c.is_sensitive).length;
  const qLower = docSearch.trim().toLowerCase();
  const filteredClasses = allClasses.filter((c) => {
    if (catFilter !== "all" && c.category !== catFilter) return false;
    if (sensitiveOnly && !c.is_sensitive) return false;
    if (expiryOnly && !c.requires_expiry) return false;
    if (qLower && !`${c.name} ${c.key} ${c.category} ${c.description ?? ""}`.toLowerCase().includes(qLower)) return false;
    return true;
  });
  const inspected = allClasses.find((c) => c.id === inspectingId) ?? null;

  function toggleLandType(lt: string) {
    setRule((prev) => ({
      ...prev,
      land_types: prev.land_types.includes(lt) ? prev.land_types.filter((x) => x !== lt) : [...prev.land_types, lt],
    }));
  }

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <div className="grid grid-3">
        <Stat label="Required Rules" value={activeRules.length} tone="info" hint="Active completeness checks" onClick={() => setTileModal("rules")} />
        <Stat label="Document Types" value={allClasses.length} hint="System & custom classes" onClick={() => setTileModal("types")} />
        <Stat label="Sensitive Classes" value={sensitiveCount} tone="warning" hint="Restricted / confidential handling" onClick={() => setTileModal("sensitive")} />
      </div>

      <Tabs
        value={subTab}
        onChange={setSubTab}
        tabs={[
          { key: "rules", label: `Required documents (${activeRules.length})` },
          { key: "types", label: `Document types (${allClasses.length})` },
        ]}
      />

      {subTab === "rules" && (
        <Card
          title={`Required documents (${activeRules.length})`}
          actions={<span className="muted small">Drives the “N/M received” completeness on properties and deals.</span>}
        >
          <div className="stack" style={{ gap: "14px" }}>
            <Table
              rows={rules.isLoading ? undefined : activeRules}
              empty="No required documents configured."
              columns={[
                { key: "c", header: "Document", render: (r) => <strong>{r.document_class.name}</strong> },
                { key: "s", header: "Required for", render: (r) => <Badge tone="neutral">{humanize(r.scope)}</Badge> },
                { key: "l", header: "Land types", render: (r) => (r.land_types.length ? r.land_types.map(humanize).join(", ") : "All land types") },
                { key: "x", header: "", align: "right", render: (r) => <Button size="sm" variant="danger" onClick={() => deactivate.mutate(r.id)}>Remove</Button> },
              ]}
            />

            <div className="filter-toolbar" style={{ flexDirection: "column", alignItems: "stretch", gap: "10px" }}>
              <div className="row" style={{ gap: "10px" }}>
                <div style={{ width: 130 }}>
                  <Select
                    aria-label="Requirement scope"
                    value={rule.scope}
                    onChange={(e) => setRule({ ...rule, scope: e.target.value, class_id: "" })}
                    options={["property", "deal"]}
                  />
                </div>
                <div style={{ flex: "1 1 240px" }}>
                  <Select
                    aria-label="Document type"
                    value={rule.class_id}
                    onChange={(e) => setRule({ ...rule, class_id: e.target.value })}
                    placeholder="Choose document type…"
                    options={allClasses.filter((c) => c.applies_to.includes(rule.scope)).map((c) => ({ value: c.id, label: c.name }))}
                  />
                </div>
                <Button variant="primary" disabled={!rule.class_id || addRule.isPending} onClick={() => addRule.mutate(undefined)}>
                  + Add requirement
                </Button>
              </div>
              <div className="row" style={{ gap: "6px" }}>
                <span className="muted small bold">Land types (none = all):</span>
                {LAND_TYPES.map((lt) => {
                  const active = rule.land_types.includes(lt);
                  return (
                    <Button
                      key={lt}
                      size="sm"
                      variant={active ? "primary" : "default"}
                      onClick={() => toggleLandType(lt)}
                    >
                      {humanize(lt)}
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>
        </Card>
      )}

      {subTab === "types" && (
        <Card
          title={`Document types (${filteredClasses.length})`}
          actions={<Button variant="primary" onClick={() => setCreating(true)}>+ New document type</Button>}
        >
          <div className="stack" style={{ gap: "14px" }}>
            <div className="filter-toolbar" style={{ flexDirection: "column", alignItems: "stretch", gap: "10px" }}>
              <div className="row" style={{ gap: "10px" }}>
                <div style={{ flex: "1 1 220px", minWidth: "180px" }}>
                  <Input placeholder="Search document name, key, or description…" value={docSearch} onChange={(e) => setDocSearch(e.target.value)} />
                </div>
                <label className="row small" style={{ cursor: "pointer", userSelect: "none" }}>
                  <input type="checkbox" checked={sensitiveOnly} onChange={(e) => setSensitiveOnly(e.target.checked)} />
                  Sensitive only
                </label>
                <label className="row small" style={{ cursor: "pointer", userSelect: "none" }}>
                  <input type="checkbox" checked={expiryOnly} onChange={(e) => setExpiryOnly(e.target.checked)} />
                  Expiry required
                </label>
              </div>
              <div className="row" style={{ gap: "4px" }}>
                <Button size="sm" variant={catFilter === "all" ? "primary" : "default"} onClick={() => setCatFilter("all")}>
                  All ({allClasses.length})
                </Button>
                {DOC_CATEGORIES.map((cat) => {
                  const count = allClasses.filter((c) => c.category === cat).length;
                  return (
                    <Button key={cat} size="sm" variant={catFilter === cat ? "primary" : "default"} onClick={() => setCatFilter(cat)}>
                      {humanize(cat)} ({count})
                    </Button>
                  );
                })}
              </div>
            </div>

            <Table
              rows={classes.isLoading ? undefined : filteredClasses}
              empty="No document types match your filter."
              onRowClick={(c) => setInspectingId(c.id)}
              columns={[
                {
                  key: "n",
                  header: "Document Type",
                  render: (c) => (
                    <div>
                      <span className="row" style={{ gap: 6 }}>
                        <strong>{c.name}</strong>
                        {c.tenant_id === null && <Badge>System</Badge>}
                      </span>
                      <div className="muted small mono">{c.key}</div>
                    </div>
                  ),
                },
                { key: "c", header: "Category", render: (c) => <Badge tone="neutral">{humanize(c.category)}</Badge> },
                { key: "s", header: "Sensitivity", render: (c) => (c.is_sensitive ? <Badge tone="warning">Sensitive</Badge> : <span className="muted small">Standard</span>) },
                { key: "a", header: "Default access", render: (c) => humanize(c.default_access_policy) },
                { key: "e", header: "Expiry", render: (c) => (c.requires_expiry ? <Badge tone="info">Required</Badge> : <span className="muted">—</span>) },
                {
                  key: "ap",
                  header: "Applies to",
                  render: (c) => (
                    <div className="row" style={{ gap: 4 }}>
                      {c.applies_to.map((scope) => (
                        <Badge key={scope} tone="neutral">{humanize(scope)}</Badge>
                      ))}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </Card>
      )}

      {creating && <ClassForm onClose={() => setCreating(false)} />}
      {inspected && (
        <Modal title={inspected.name} onClose={() => setInspectingId(null)}>
          <div className="stack">
            <KV
              items={[
                ["Key", <span className="mono">{inspected.key}</span>],
                ["Category", humanize(inspected.category)],
                ["Sensitivity", inspected.is_sensitive ? <Badge tone="warning">Sensitive</Badge> : "Standard"],
                ["Default access policy", humanize(inspected.default_access_policy)],
                ["Expiry required", inspected.requires_expiry ? "Yes" : "No"],
                ["Applies to", inspected.applies_to.map(humanize).join(", ")],
                ["Origin", inspected.tenant_id === null ? "System built-in" : "Custom company type"],
                ["Required rules", `${activeRules.filter((r) => r.document_class.id === inspected.id).length} active rule(s)`],
              ]}
            />
          </div>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "rules"
              ? "Active required document rules"
              : tileModal === "types"
                ? "Document types"
                : "Sensitive document classes"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {tileModal === "rules" ? (
              <Table
                rows={activeRules}
                empty="No active rules."
                columns={[
                  { key: "scope", header: "Scope", render: (r) => humanize(r.scope) },
                  { key: "doc", header: "Document class", render: (r) => <strong>{r.document_class.name}</strong> },
                  { key: "lt", header: "Land types", render: (r) => (r.land_types.length ? r.land_types.map(humanize).join(", ") : "All") },
                ]}
              />
            ) : (
              <Table
                rows={tileModal === "sensitive" ? allClasses.filter((c) => c.is_sensitive) : allClasses}
                empty="No matching document classes."
                columns={[
                  { key: "name", header: "Name", render: (c) => <strong>{c.name}</strong> },
                  { key: "cat", header: "Category", render: (c) => humanize(c.category) },
                  { key: "sens", header: "Sensitivity", render: (c) => (c.is_sensitive ? <Badge tone="warning">Sensitive</Badge> : "Standard") },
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

function ClassForm({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState({ key: "", name: "", category: "property", is_sensitive: false, default_access_policy: "standard", requires_expiry: false, applies_to: ["property", "deal"], description: "" });
  const save = useAction(() => api.documents.createClass({ ...v, description: v.description || undefined }), { invalidate: [["document-classes"]], success: "Document type created", onSuccess: onClose });
  return (
    <Modal title="New document type" onClose={onClose}>
      <div className="stack">
        <div className="grid grid-2">
          <Field label="Key"><Input value={v.key} onChange={(e) => setV({ ...v, key: e.target.value })} placeholder="e.g. mutation_order" /></Field>
          <Field label="Name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Category"><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} options={DOC_CATEGORIES} /></Field>
          <Field label="Default access"><Select value={v.default_access_policy} onChange={(e) => setV({ ...v, default_access_policy: e.target.value })} options={["standard", "restricted", "confidential"]} /></Field>
        </div>
        <label className="row"><input type="checkbox" checked={v.is_sensitive} onChange={(e) => setV({ ...v, is_sensitive: e.target.checked })} /> Sensitive (identity, bank or similar personal data)</label>
        <label className="row"><input type="checkbox" checked={v.requires_expiry} onChange={(e) => setV({ ...v, requires_expiry: e.target.checked })} /> Requires an expiry date</label>
        <Field label="Applies to">
          <div className="row">
            {["property", "deal", "owner", "site_visit"].map((a) => (
              <label key={a} className="row small"><input type="checkbox" checked={v.applies_to.includes(a)} onChange={(e) => setV({ ...v, applies_to: e.target.checked ? [...v.applies_to, a] : v.applies_to.filter((x) => x !== a) })} />{humanize(a)}</label>
            ))}
          </div>
        </Field>
        <Field label="Description"><TextArea value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <div className="row"><Button variant="primary" disabled={!v.key || !v.name || save.isPending} onClick={() => save.mutate(undefined)}>Create</Button></div>
      </div>
    </Modal>
  );
}

// ---- Scoring ----

export function ScoringAdmin() {
  const factors = useQuery({ queryKey: ["scoring-factors"], queryFn: api.scoring.factors });
  const model = useQuery({ queryKey: ["scoring-model"], queryFn: api.scoring.model });
  const [draft, setDraft] = useState<{ name: string; factors: { key: string; weight: string; params: string }[] } | null>(null);
  const current = draft ?? (model.data && {
    name: model.data.name,
    factors: model.data.factors.map((f) => ({ key: f.key, weight: String(f.weight), params: JSON.stringify(f.params ?? {}) })),
  });
  const save = useAction(
    () => api.scoring.updateModel({ name: current!.name, factors: current!.factors.map((f) => ({ key: f.key, weight: Number(f.weight), params: f.params ? JSON.parse(f.params) : {} })) }),
    { invalidate: [["scoring-model"]], success: "Scoring model saved", onSuccess: () => setDraft(null) },
  );
  if (!current) return <LoadingState label="Loading scoring model…" />;
  const set = (next: typeof current) => setDraft(next);
  const unused = (factors.data ?? []).filter((f) => !current.factors.some((x) => x.key === f.key));
  return (
    <Card title="Deal scoring model">
      <div className="stack">
        <div className="muted small">Each factor scores a recorded fact from 0–100 and explains itself. Missing data is flagged and excluded from coverage rather than guessed.</div>
        <Field label="Model name"><Input value={current.name} onChange={(e) => set({ ...current, name: e.target.value })} /></Field>
        <Table
          rows={current.factors}
          columns={[
            { key: "k", header: "Factor", render: (f) => factors.data?.find((x) => x.key === f.key)?.label ?? f.key },
            { key: "w", header: "Weight", render: (f) => <Input type="number" min={0} step="0.5" value={f.weight} onChange={(e) => set({ ...current, factors: current.factors.map((x) => (x.key === f.key ? { ...x, weight: e.target.value } : x)) })} style={{ width: 90 }} /> },
            { key: "p", header: "Parameters (JSON)", render: (f) => <Input className="mono" value={f.params} onChange={(e) => set({ ...current, factors: current.factors.map((x) => (x.key === f.key ? { ...x, params: e.target.value } : x)) })} /> },
            { key: "x", header: "", render: (f) => <Button size="sm" variant="danger" onClick={() => set({ ...current, factors: current.factors.filter((x) => x.key !== f.key) })}>Remove</Button> },
          ]}
        />
        {unused.length > 0 && (
          <div className="row">
            <Select value="" onChange={(e) => e.target.value && set({ ...current, factors: [...current.factors, { key: e.target.value, weight: "1", params: "{}" }] })} placeholder="Add factor…" options={unused.map((f) => ({ value: f.key, label: f.label }))} style={{ width: 280 }} />
          </div>
        )}
        <div className="row"><Button variant="primary" disabled={!draft || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Card>
  );
}

// ---- Geography ----

export function GeographyAdmin() {
  const me = useMe();
  const qc = useQueryClient();
  const [path, setPath] = useState<GeoUnit[]>([]);
  const level: GeoLevel | undefined = GEO_LEVELS[path.length];
  const parent = path[path.length - 1];
  const units = useQuery({ queryKey: ["geo-units", level, parent?.id], queryFn: () => api.geo.list({ level, parent_id: parent?.id }), enabled: !!level });
  const [v, setV] = useState({ name: "", local_name: "", code: "" });
  const add = useAction(() => api.geo.create({ level, parent_id: parent?.id, name: v.name, local_name: v.local_name || undefined, code: v.code || undefined }), {
    success: "Added",
    onSuccess: () => { setV({ name: "", local_name: "", code: "" }); qc.invalidateQueries({ queryKey: ["geo-units"] }); },
  });
  return (
    <Card title="Geography">
      <div className="row" style={{ marginBottom: 12 }}>
        <Button size="sm" variant="ghost" onClick={() => setPath([])}>All {me.terminology.state}s</Button>
        {path.map((u, i) => (
          <span key={u.id} className="row">› <Button size="sm" variant="ghost" onClick={() => setPath(path.slice(0, i + 1))}>{u.name}</Button></span>
        ))}
      </div>
      {level ? (
        <>
          <Table
            rows={units.data}
            empty={`No ${me.terminology[level].toLowerCase()} entries yet.`}
            onRowClick={GEO_LEVELS[path.length + 1] ? (u) => setPath([...path, u]) : undefined}
            columns={[
              { key: "n", header: me.terminology[level], render: (u) => u.name },
              { key: "l", header: "Local name", render: (u) => u.local_name ?? "" },
              { key: "c", header: "Code", render: (u) => u.code ?? "" },
              { key: "s", header: "", render: (u) => (u.tenant_id === null ? <Badge>shared</Badge> : "") },
            ]}
          />
          <form className="row" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}>
            <Input required placeholder={`New ${me.terminology[level].toLowerCase()}`} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} style={{ width: 220 }} />
            <Input placeholder="Local name" value={v.local_name} onChange={(e) => setV({ ...v, local_name: e.target.value })} style={{ width: 180 }} />
            <Input placeholder="Code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} style={{ width: 120 }} />
            <Button>Add</Button>
          </form>
        </>
      ) : <div className="muted">Lowest level reached.</div>}
    </Card>
  );
}

// ---- Settings ----

// ---- Audit ----

export function AuditAdmin() {
  const users = useUsers();
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list });
  const [f, setF] = useState({ entity_type: "", action: "", actor_id: "" });
  const [offset, setOffset] = useState(0);
  const query = { ...f, limit: 100, offset };
  const events = useQuery({ queryKey: ["audit", query], queryFn: () => api.audit(query) });
  const total = events.data?.total ?? 0;
  const branchMap = Object.fromEntries((branches.data ?? []).map((b) => [b.id, b.name]));
  const userMap = Object.fromEntries((users.data ?? []).map((u) => [u.id, u.display_name ?? u.email ?? "Team member"]));
  return (
    <Card title="Audit log">
      <div className="filter-toolbar" style={{ marginBottom: 14 }}>
        <div style={{ flex: "0 1 220px", minWidth: "180px" }}>
          <Input placeholder="Entity type (e.g. deal, document)" value={f.entity_type} onChange={(e) => { setOffset(0); setF({ ...f, entity_type: e.target.value }); }} />
        </div>
        <div style={{ flex: "0 1 220px", minWidth: "180px" }}>
          <Input placeholder="Action prefix (e.g. payment.)" value={f.action} onChange={(e) => { setOffset(0); setF({ ...f, action: e.target.value }); }} />
        </div>
        <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
          <Select value={f.actor_id} onChange={(e) => { setOffset(0); setF({ ...f, actor_id: e.target.value }); }} placeholder="Any user"
            options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? "Team member" }))} />
        </div>
      </div>
      <Table
        rows={events.data?.items}
        columns={[
          { key: "w", header: "When", render: (e) => <DateText value={e.occurred_at} time /> },
          { key: "u", header: "User", render: (e) => userName(users.data, e.actor_id) },
          { key: "a", header: "Action", render: (e) => <strong>{humanize(e.action.replace(/\./g, " "))}</strong> },
          { key: "e", header: "Entity", render: (e) => <span className="small">{humanize(e.entity_type)}</span> },
          {
            key: "d",
            header: "Details",
            render: (e) => (
              <AuditDetails
                changes={e.changes as Record<string, unknown>}
                metadata={e.metadata_ as Record<string, unknown>}
                branches={branchMap}
                users={userMap}
              />
            ),
          },
        ]}
      />
      <div className="row" style={{ marginTop: 12, justifyContent: "flex-end" }}>
        <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>Newer</Button>
        <span className="small muted">{total ? `${offset + 1}–${Math.min(offset + 100, total)} of ${total}` : "0"}</span>
        <Button size="sm" disabled={offset + 100 >= total} onClick={() => setOffset(offset + 100)}>Older</Button>
      </div>
    </Card>
  );
}

// ---- Tenants (system admin) ----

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
