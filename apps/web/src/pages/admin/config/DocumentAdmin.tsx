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

