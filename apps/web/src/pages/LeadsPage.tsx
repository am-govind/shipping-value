import { LEAD_PRIORITY_TONE, LEAD_STAGE_LABELS, LEAD_STAGES, type SalesLead } from "@landcrm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, TextArea } from "../components/ui";
import { api } from "../lib/api";

const STAGES = [{ key: "", label: "All" }, ...LEAD_STAGES];
const STAGE_LABEL = LEAD_STAGE_LABELS;
const PRIORITY_TONE = LEAD_PRIORITY_TONE;

const STICKY_IDX: CSSProperties = {
  position: "sticky",
  left: 0,
  zIndex: 2,
  background: "var(--surface, #fff)",
  minWidth: "48px",
  width: "48px",
  textAlign: "center",
};

const STICKY_NAME: CSSProperties = {
  position: "sticky",
  left: "48px",
  zIndex: 2,
  background: "var(--surface, #fff)",
  minWidth: "220px",
  boxShadow: "4px 0 8px -4px rgba(15, 23, 42, 0.12)",
};

export function LeadsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [stageTab, setStageTab] = useState("");
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [starredOnly, setStarredOnly] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [isWalkIn, setIsWalkIn] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importSource, setImportSource] = useState("direct");
  const [importProjectId, setImportProjectId] = useState("");
  const [form, setForm] = useState({
    name: "",
    phone: "",
    email: "",
    source: "direct",
    primary_source: "manual",
    priority: "low",
    city: "",
    budget: "",
    project_id: "",
    notes: "",
  });

  const [actionLead, setActionLead] = useState<SalesLead | null>(null);
  const [actionMode, setActionMode] = useState<"menu" | "call" | "remark">("menu");
  const [callForm, setCallForm] = useState({ direction: "outgoing", status: "dialed", duration_sec: "60", notes: "" });
  const [remarkForm, setRemarkForm] = useState({ activity_type: "note", summary: "", status: "", next_follow_up_at: "" });

  const { data: leads = [], isLoading } = useQuery({ queryKey: ["sales", "leads"], queryFn: () => api.sales.leads() });
  const { data: staff = [] } = useQuery({ queryKey: ["sales", "staff"], queryFn: () => api.sales.staff() });
  const { data: projects = [] } = useQuery({ queryKey: ["sales", "projects"], queryFn: () => api.sales.projects() });
  const { data: brokers = [] } = useQuery({ queryKey: ["sales", "brokers"], queryFn: () => api.sales.brokers() });
  const { data: importJobs = [] } = useQuery({
    queryKey: ["sales", "lead-imports"],
    queryFn: () => api.sales.leadImports(),
    enabled: importOpen,
    refetchInterval: importOpen ? 3000 : false,
  });

  const brokerMap = useMemo(() => new Map(brokers.map((b) => [b.id, b.name])), [brokers]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { "": leads.length };
    for (const l of leads) {
      map[l.status] = (map[l.status] ?? 0) + 1;
    }
    return map;
  }, [leads]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (stageTab && l.status !== stageTab) return false;
      if (priorityFilter && (l.priority ?? "low") !== priorityFilter) return false;
      if (starredOnly && !l.is_starred) return false;
      if (q) {
        const hay = [l.name, l.phone, l.email, l.city, ...(l.tags ?? [])].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, stageTab, priorityFilter, starredOnly, search]);

  const createMut = useMutation({
    mutationFn: () =>
      api.sales.createLead({
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        source: isWalkIn ? "walk_in" : form.source,
        primary_source: isWalkIn ? "walk_in" : form.primary_source,
        priority: form.priority,
        city: form.city.trim() || null,
        budget: form.budget.trim() || null,
        project_id: form.project_id || null,
        is_walk_in: isWalkIn,
        notes: form.notes.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
      setCreateOpen(false);
      setForm({ name: "", phone: "", email: "", source: "direct", primary_source: "manual", priority: "low", city: "", budget: "", project_id: "", notes: "" });
    },
  });

  const patchMut = useMutation({
    mutationFn: (vars: { id: string; body: Record<string, unknown> }) => api.sales.updateLead(vars.id, vars.body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sales", "leads"] }),
  });

  const logCallMut = useMutation({
    mutationFn: () =>
      api.sales.createCall({
        lead_id: actionLead!.id,
        lead_name: actionLead!.name,
        phone: actionLead!.phone || "unknown",
        direction: callForm.direction as "outgoing" | "incoming",
        status: callForm.status as "dialed" | "answered" | "not_answered" | "missed",
        duration_sec: Number(callForm.duration_sec) || 0,
        notes: callForm.notes.trim() || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
      qc.invalidateQueries({ queryKey: ["sales", "calls"] });
      setActionLead(null);
      setActionMode("menu");
      setCallForm({ direction: "outgoing", status: "dialed", duration_sec: "60", notes: "" });
    },
  });

  const addRemarkMut = useMutation({
    mutationFn: () =>
      api.sales.createLeadActivity(actionLead!.id, {
        activity_type: remarkForm.activity_type,
        summary: remarkForm.summary.trim(),
        status: remarkForm.status || null,
        next_follow_up_at: remarkForm.next_follow_up_at ? new Date(remarkForm.next_follow_up_at).toISOString() : null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
      setActionLead(null);
      setActionMode("menu");
      setRemarkForm({ activity_type: "note", summary: "", status: "", next_follow_up_at: "" });
    },
  });

  const startWaMut = useMutation({
    mutationFn: (l: SalesLead) => api.whatsapp.startConversation({ phone: l.phone!, contact_name: l.name, lead_id: l.id }),
    onSuccess: () => navigate("/whatsapp/chat"),
  });

  const importMut = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append("file", importFile!);
      fd.append("default_source", importSource);
      if (importProjectId) fd.append("project_id", importProjectId);
      return api.sales.importLeads(fd);
    },
    onSuccess: () => {
      setImportFile(null);
      qc.invalidateQueries({ queryKey: ["sales", "lead-imports"] });
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
    },
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="Leads"
        subtitle={`${leads.length} total leads across pipeline stages`}
        actions={
          <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
            <Button onClick={() => setImportOpen(true)} title="Bulk Upload (.csv / .xlsx)">
              ↑ Bulk Upload
            </Button>
            <Button
              onClick={() => {
                setIsWalkIn(false);
                setCreateOpen(true);
              }}
              variant="primary"
            >
              + Add Lead
            </Button>
            <Button
              onClick={() => {
                setIsWalkIn(true);
                setCreateOpen(true);
              }}
            >
              + Add walk-in info
            </Button>
          </div>
        }
      />

      <Card>
        <div className="stack" style={{ gap: "12px" }}>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ flex: "1 1 260px", minWidth: "200px" }}>
              <Input placeholder="Search name, phone, email, tags..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select
              value={priorityFilter}
              placeholder="All Priorities"
              onChange={(e) => setPriorityFilter(e.target.value)}
              options={["low", "medium", "high", "urgent"]}
              style={{ width: "155px", flexShrink: 0 }}
            />
            <Button variant={starredOnly ? "primary" : "default"} onClick={() => setStarredOnly((v) => !v)} style={{ flexShrink: 0 }}>
              {starredOnly ? "★ Starred Only" : "☆ Starred"}
            </Button>
          </div>

          <div className="row" style={{ gap: "6px", flexWrap: "wrap" }}>
            {STAGES.map((st) => (
              <Button
                key={st.key || "all"}
                size="sm"
                variant={stageTab === st.key ? "primary" : "default"}
                onClick={() => setStageTab(st.key)}
              >
                {st.label} ({counts[st.key] ?? 0})
              </Button>
            ))}
          </div>

          {isLoading ? (
            <p className="muted">Loading leads...</p>
          ) : filtered.length === 0 ? (
            <div className="empty">No leads match your current filters.</div>
          ) : (
            <div style={{ overflowX: "auto", width: "100%", border: "1px solid var(--border)", borderRadius: "10px" }}>
              <table className="table" style={{ minWidth: "1780px", borderCollapse: "separate", borderSpacing: 0 }}>
                <thead>
                  <tr>
                    <th style={STICKY_IDX}>#</th>
                    <th style={STICKY_NAME}>Name &amp; Contact</th>
                    <th style={{ minWidth: "165px" }}>Date &amp; Time</th>
                    <th style={{ minWidth: "70px", textAlign: "center" }}>Star</th>
                    <th style={{ minWidth: "165px" }}>Updated Date</th>
                    <th style={{ minWidth: "120px" }}>Priority</th>
                    <th style={{ minWidth: "200px" }}>Email</th>
                    <th style={{ minWidth: "110px" }}>Source</th>
                    <th style={{ minWidth: "120px" }}>Primary Source</th>
                    <th style={{ minWidth: "175px" }}>Staff</th>
                    <th style={{ minWidth: "160px" }}>Channel Partner</th>
                    <th style={{ minWidth: "240px" }}>Latest Remark</th>
                    <th style={{ minWidth: "140px" }}>Stage</th>
                    <th style={{ minWidth: "160px" }}>City &amp; Budget</th>
                    <th style={{ minWidth: "160px" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((l, i) => (
                    <tr key={l.id}>
                      <td style={STICKY_IDX}>{i + 1}</td>
                      <td style={STICKY_NAME}>
                        <div className="stack" style={{ gap: "2px" }}>
                          <Link to={`/leads/${l.id}`}><strong>{l.name}</strong></Link>
                          <div className="muted" style={{ fontSize: "12px" }}>{l.phone || "—"}</div>
                          {l.alt_phone && <div className="muted" style={{ fontSize: "11px" }}>Alt: {l.alt_phone}</div>}
                        </div>
                      </td>
                      <td className="muted" style={{ fontSize: "12px" }}>
                        {l.created_at ? new Date(l.created_at).toLocaleString() : "—"}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <button
                          type="button"
                          onClick={() => patchMut.mutate({ id: l.id, body: { is_starred: !l.is_starred } })}
                          style={{ border: "none", background: "none", cursor: "pointer", fontSize: "16px", color: l.is_starred ? "#f59e0b" : "var(--muted)" }}
                          title={l.is_starred ? "Unstar" : "Star"}
                        >
                          {l.is_starred ? "★" : "☆"}
                        </button>
                      </td>
                      <td className="muted" style={{ fontSize: "12px" }}>
                        {l.updated_at ? new Date(l.updated_at).toLocaleString() : "—"}
                      </td>
                      <td>
                        <Select
                          value={l.priority ?? "low"}
                          onChange={(e) => patchMut.mutate({ id: l.id, body: { priority: e.target.value } })}
                          options={["low", "medium", "high", "urgent"]}
                        />
                      </td>
                      <td style={{ fontSize: "13px" }}>{l.email || "—"}</td>
                      <td><Badge tone="info">{l.source}</Badge></td>
                      <td style={{ fontSize: "12px" }}>{l.primary_source ?? "manual"}</td>
                      <td>
                        <Select
                          value={l.assigned_to_id ?? ""}
                          placeholder="Assign staff..."
                          onChange={(e) => patchMut.mutate({ id: l.id, body: { assigned_to_id: e.target.value || null } })}
                          options={staff.map((s) => ({ value: s.id, label: s.display_name || s.email }))}
                        />
                      </td>
                      <td style={{ fontSize: "13px" }}>{l.broker_id ? (brokerMap.get(l.broker_id) ?? "Partner") : "—"}</td>
                      <td style={{ fontSize: "12px" }}>{l.latest_remark || l.notes || "—"}</td>
                      <td>
                        <Badge tone={PRIORITY_TONE[l.priority ?? "low"] ?? "neutral"}>
                          {STAGE_LABEL[l.status] ?? l.status}
                        </Badge>
                      </td>
                      <td style={{ fontSize: "12px" }}>
                        <div>{l.city || "—"}</div>
                        <div className="muted">{l.budget || ""}</div>
                      </td>
                      <td>
                        <div className="row" style={{ gap: "6px", justifyContent: "center" }}>
                          <Link to={`/leads/${l.id}`} className="btn btn-sm" title="Edit / View Lead">✎</Link>
                          <Button
                            size="sm"
                            variant="primary"
                            title="Quick Actions"
                            onClick={() => {
                              setActionLead(l);
                              setActionMode("menu");
                            }}
                          >
                            +
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {createOpen && (
        <Modal title={isWalkIn ? "Add Walk-in Lead Info" : "Add New Lead"} onClose={() => setCreateOpen(false)} wide>
          <div className="stack" style={{ gap: "12px" }}>
            <div className="grid grid-2">
              <Field label="Lead Name *">
                <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Nivesh Realty" />
              </Field>
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="+919876543210" />
              </Field>
              <Field label="Email">
                <Input value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="buyer@example.com" />
              </Field>
              <Field label="Priority">
                <Select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))} options={["low", "medium", "high", "urgent"]} />
              </Field>
              <Field label="City">
                <Input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} placeholder="Bengaluru / Raipur" />
              </Field>
              <Field label="Budget">
                <Input value={form.budget} onChange={(e) => setForm((f) => ({ ...f, budget: e.target.value }))} placeholder="₹80L - 1.2 Cr" />
              </Field>
              <Field label="Project">
                <Select
                  value={form.project_id}
                  placeholder="Select project (optional)"
                  onChange={(e) => setForm((f) => ({ ...f, project_id: e.target.value }))}
                  options={projects.map((p) => ({ value: p.id, label: p.name }))}
                />
              </Field>
              <Field label="Source">
                <Select value={form.source} onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))} options={["direct", "whatsapp", "website", "walk_in", "broker", "referral"]} />
              </Field>
            </div>
            <Field label="Initial Notes / Remark">
              <TextArea rows={3} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </Field>
            <Button variant="primary" disabled={!form.name.trim() || (!form.phone.trim() && !form.email.trim()) || createMut.isPending} onClick={() => createMut.mutate()}>
              {createMut.isPending ? "Saving..." : "Save Lead"}
            </Button>
          </div>
        </Modal>
      )}

      {importOpen && (
        <Modal title="Bulk Upload Leads (.csv / .xlsx)" onClose={() => setImportOpen(false)} wide>
          <div className="stack" style={{ gap: "14px" }}>
            <Field label="CSV or Excel file (columns: name, phone, email, source, notes)">
              <Input
                type="file"
                accept=".csv,.xlsx,.xls,.xml"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Default Source">
                <Select
                  value={importSource}
                  onChange={(e) => setImportSource(e.target.value)}
                  options={["direct", "whatsapp", "website", "walk_in", "broker", "referral"]}
                />
              </Field>
              <Field label="Project (optional)">
                <Select
                  value={importProjectId}
                  placeholder="No default project"
                  onChange={(e) => setImportProjectId(e.target.value)}
                  options={projects.map((p) => ({ value: p.id, label: p.name }))}
                />
              </Field>
            </div>
            <Button
              variant="primary"
              disabled={!importFile || importMut.isPending}
              onClick={() => importMut.mutate()}
            >
              {importMut.isPending ? "Uploading..." : "Upload & Import Leads"}
            </Button>

            {importJobs.length > 0 && (
              <div className="stack" style={{ gap: "6px", borderTop: "1px solid var(--border)", paddingTop: "12px" }}>
                <strong style={{ fontSize: "13px" }}>Recent Import Jobs</strong>
                {importJobs.slice(0, 5).map((j) => (
                  <div key={j.id} className="row" style={{ justifyContent: "space-between", fontSize: "12px", padding: "6px 8px", border: "1px solid var(--border)", borderRadius: "6px" }}>
                    <span><strong>{j.filename || "leads"}</strong> · {new Date(j.created_at).toLocaleString()}</span>
                    <span>
                      <Badge tone={j.status === "succeeded" ? "success" : j.status === "failed" ? "danger" : "info"}>{j.status}</Badge>
                      {j.result && ` (${j.result.created} created, ${j.result.skipped} skipped, ${j.result.failed} failed)`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}

      {actionLead && (
        <Modal
          title={`Quick Actions — ${actionLead.name}`}
          onClose={() => {
            setActionLead(null);
            setActionMode("menu");
          }}
        >
          {actionMode === "menu" && (
            <div className="stack" style={{ gap: "10px" }}>
              <Button variant="primary" onClick={() => setActionMode("call")}>
                Log Call
              </Button>
              <Button onClick={() => setActionMode("remark")}>
                Add Remark / Follow-up
              </Button>
              {actionLead.phone && (
                <Button onClick={() => startWaMut.mutate(actionLead)} disabled={startWaMut.isPending}>
                  Open WhatsApp Chat
                </Button>
              )}
              <Field label="Move Stage">
                <Select
                  value={actionLead.status}
                  onChange={(e) => {
                    patchMut.mutate({ id: actionLead.id, body: { status: e.target.value } });
                    setActionLead(null);
                  }}
                  options={STAGES.filter((s) => s.key).map((s) => ({ value: s.key, label: s.label }))}
                />
              </Field>
              <Link to={`/leads/${actionLead.id}`} className="btn" style={{ textAlign: "center" }}>
                Open Full Lead Details
              </Link>
            </div>
          )}

          {actionMode === "call" && (
            <div className="stack" style={{ gap: "12px" }}>
              <div className="grid grid-2">
                <Field label="Direction">
                  <Select value={callForm.direction} onChange={(e) => setCallForm((c) => ({ ...c, direction: e.target.value }))} options={["outgoing", "incoming"]} />
                </Field>
                <Field label="Status">
                  <Select value={callForm.status} onChange={(e) => setCallForm((c) => ({ ...c, status: e.target.value }))} options={["dialed", "answered", "not_answered", "missed"]} />
                </Field>
              </div>
              <Field label="Duration (seconds)">
                <Input type="number" value={callForm.duration_sec} onChange={(e) => setCallForm((c) => ({ ...c, duration_sec: e.target.value }))} />
              </Field>
              <Field label="Call Summary / Remark">
                <TextArea rows={3} value={callForm.notes} onChange={(e) => setCallForm((c) => ({ ...c, notes: e.target.value }))} />
              </Field>
              <div className="row" style={{ gap: "8px" }}>
                <Button onClick={() => setActionMode("menu")}>Back</Button>
                <Button variant="primary" disabled={logCallMut.isPending} onClick={() => logCallMut.mutate()}>
                  {logCallMut.isPending ? "Logging..." : "Save Call Log"}
                </Button>
              </div>
            </div>
          )}

          {actionMode === "remark" && (
            <div className="stack" style={{ gap: "12px" }}>
              <Field label="Type">
                <Select
                  value={remarkForm.activity_type}
                  onChange={(e) => setRemarkForm((f) => ({ ...f, activity_type: e.target.value }))}
                  options={["note", "call", "whatsapp", "meeting", "email", "share_brochure"]}
                />
              </Field>
              <Field label="Update Stage (optional)">
                <Select
                  value={remarkForm.status}
                  placeholder="Keep current stage"
                  onChange={(e) => setRemarkForm((f) => ({ ...f, status: e.target.value }))}
                  options={STAGES.filter((s) => s.key).map((s) => ({ value: s.key, label: s.label }))}
                />
              </Field>
              <Field label="Next Follow-Up (optional)">
                <Input type="datetime-local" value={remarkForm.next_follow_up_at} onChange={(e) => setRemarkForm((f) => ({ ...f, next_follow_up_at: e.target.value }))} />
              </Field>
              <Field label="Summary">
                <TextArea rows={3} value={remarkForm.summary} onChange={(e) => setRemarkForm((f) => ({ ...f, summary: e.target.value }))} />
              </Field>
              <div className="row" style={{ gap: "8px" }}>
                <Button onClick={() => setActionMode("menu")}>Back</Button>
                <Button variant="primary" disabled={!remarkForm.summary.trim() || addRemarkMut.isPending} onClick={() => addRemarkMut.mutate()}>
                  {addRemarkMut.isPending ? "Saving..." : "Save Remark"}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
