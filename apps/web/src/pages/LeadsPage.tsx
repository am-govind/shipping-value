import { P } from "@landcrm/domain";
import type { LeadImportJob, SalesLead } from "@landcrm/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { userName, useUsers } from "../components/TasksPanel";
import {
  Badge,
  Button,
  Card,
  DateText,
  Field,
  Input,
  KV,
  Modal,
  PageHeader,
  Select,
  Stat,
  StatusBadge,
  Table,
  TextArea,
  useAction,
} from "../components/ui";
import { api } from "../lib/api";
import { useCan, useCapabilities, useMe } from "../lib/auth";

const LEAD_STATUSES = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
  { value: "converted", label: "Converted" },
  { value: "booked", label: "Booked" },
  { value: "lost", label: "Lost" },
];

const ACTIVITY_TYPES = [
  { value: "call", label: "Phone call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Meeting" },
  { value: "note", label: "Note" },
];

const CALL_OUTCOMES = [
  { value: "", label: "— Select outcome —" },
  { value: "connected", label: "Connected" },
  { value: "no_answer", label: "No answer" },
  { value: "busy", label: "Busy" },
  { value: "callback_requested", label: "Callback requested" },
  { value: "interested", label: "Interested" },
  { value: "site_visit_scheduled", label: "Site visit scheduled" },
  { value: "not_interested", label: "Not interested" },
  { value: "voicemail", label: "Voicemail" },
  { value: "other", label: "Other" },
];

function nowLocalInput() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function todayLocalDate() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toLocalOffsetIso(localValue: string): string {
  const d = new Date(localValue);
  const pad = (n: number) => String(n).padStart(2, "0");
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const tz = `${sign}${pad(Math.floor(absMin / 60))}:${pad(absMin % 60)}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${tz}`;
}

export function LeadsPage() {
  const allowed = useCan();
  const me = useMe();
  const caps = useCapabilities();
  const users = useUsers();
  const qc = useQueryClient();

  const canRead = allowed(P.SALES_READ);
  const canWrite = allowed(P.SALES_WRITE);
  const canViewAssignees = allowed(P.SALES_APPROVE);
  const canAssign = !me.is_system_admin && canViewAssignees;
  const isSalesperson = caps.salesSurface === "inventory";

  const leads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads, enabled: canRead });
  const brokers = useQuery({ queryKey: ["sales", "brokers"], queryFn: api.sales.brokers, enabled: canRead });
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects, enabled: canRead });

  const branchId = me.active_branch_id ?? me.branch_id;
  const branchSalespeople = useQuery({
    queryKey: ["branch-salespeople", branchId],
    queryFn: () => api.branches.salespeople(branchId!),
    enabled: canViewAssignees && !!branchId && allowed(P.BRANCH_READ),
  });
  const tenantMembers = useQuery({
    queryKey: ["members"],
    queryFn: api.tenant.members,
    enabled: canViewAssignees && allowed(P.USER_MANAGE),
  });

  const assignableUsers = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const sp of branchSalespeople.data ?? []) {
      map.set(sp.id, { id: sp.id, label: sp.display_name ?? sp.email ?? sp.id });
    }
    if (map.size === 0) {
      for (const m of tenantMembers.data ?? []) {
        if (!m.is_active) continue;
        if (m.role_keys.includes("salesperson") || m.role_keys.includes("broker") || m.role_keys.includes("sales")) {
          map.set(m.user.id, { id: m.user.id, label: m.user.display_name ?? m.user.email ?? m.user.id });
        }
      }
    }
    if (map.size === 0) {
      for (const u of users.data ?? []) {
        map.set(u.id, { id: u.id, label: u.display_name ?? u.email ?? u.id });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [branchSalespeople.data, tenantMembers.data, users.data]);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    source: "direct",
    broker_id: "",
    project_id: "",
    assigned_to_id: "",
    notes: "",
  });

  const [selectedLead, setSelectedLead] = useState<SalesLead | null>(null);
  const [tileModal, setTileModal] = useState<"all" | "qualified" | "unassigned" | "direct" | "broker" | "imports" | null>(null);
  const [selectedImportJob, setSelectedImportJob] = useState<LeadImportJob | null>(null);
  const [assigningLead, setAssigningLead] = useState<SalesLead | null>(null);
  const [assigneeId, setAssigneeId] = useState("");
  const [editStatus, setEditStatus] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editAssignee, setEditAssignee] = useState("");
  const [editProject, setEditProject] = useState("");

  const [activityForm, setActivityForm] = useState({
    activity_type: "call",
    occurred_at: nowLocalInput(),
    outcome: "",
    summary: "",
    next_follow_up_at: "",
    status: "",
  });

  const leadActivities = useQuery({
    queryKey: ["sales", "lead-activities", selectedLead?.id],
    queryFn: () => api.sales.leadActivities(selectedLead!.id),
    enabled: !!selectedLead && canRead,
  });

  const logActivity = useAction(
    async () => {
      if (!selectedLead) throw new Error("No lead selected");
      return api.sales.createLeadActivity(selectedLead.id, {
        activity_type: activityForm.activity_type,
        occurred_at: activityForm.occurred_at ? toLocalOffsetIso(activityForm.occurred_at) : undefined,
        outcome: activityForm.outcome || null,
        summary: activityForm.summary,
        next_follow_up_at: activityForm.next_follow_up_at
          ? new Date(activityForm.next_follow_up_at).toISOString()
          : null,
        status: activityForm.status || null,
      });
    },
    {
      invalidate: [["sales", "leads"], ["sales", "lead-activities", selectedLead?.id]],
      success: "Call update logged",
      onSuccess: () => {
        if (activityForm.status && selectedLead) {
          setSelectedLead({ ...selectedLead, status: activityForm.status });
          setEditStatus(activityForm.status);
        }
        setActivityForm({
          activity_type: "call",
          occurred_at: nowLocalInput(),
          outcome: "",
          summary: "",
          next_follow_up_at: "",
          status: "",
        });
      },
    },
  );

  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");

  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importDefaults, setImportDefaults] = useState({
    default_source: "direct",
    project_id: "",
    assigned_to_id: "",
  });
  const [activeImportId, setActiveImportId] = useState<string | null>(null);

  const importHistory = useQuery({
    queryKey: ["sales", "lead-imports"],
    queryFn: api.sales.leadImports,
    enabled: canRead,
  });

  const activeImport = useQuery({
    queryKey: ["sales", "lead-import", activeImportId],
    queryFn: () => api.sales.leadImport(activeImportId!),
    enabled: importOpen && !!activeImportId,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && ["queued", "running", "retrying"].includes(status) ? 1500 : false;
    },
  });

  useEffect(() => {
    if (activeImport.data?.status === "succeeded") {
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
      qc.invalidateQueries({ queryKey: ["sales", "lead-imports"] });
    } else if (activeImport.data?.status === "failed") {
      qc.invalidateQueries({ queryKey: ["sales", "lead-imports"] });
    }
  }, [activeImport.data?.status, qc]);

  const startImport = useAction(
    async () => {
      if (!importFile) throw new Error("Choose a .csv or .xlsx file first");
      const fd = new FormData();
      fd.append("file", importFile);
      fd.append("default_source", importDefaults.default_source);
      if (importDefaults.project_id) fd.append("project_id", importDefaults.project_id);
      if (importDefaults.assigned_to_id) fd.append("assigned_to_id", importDefaults.assigned_to_id);
      return api.sales.importLeads(fd);
    },
    {
      invalidate: [["sales", "lead-imports"]],
      success: "Lead import queued in background",
      onSuccess: (job: LeadImportJob) => {
        setActiveImportId(job.id);
        setImportFile(null);
      },
    },
  );

  const create = useAction(
    () =>
      api.sales.createLead({
        ...form,
        broker_id: form.broker_id || null,
        project_id: form.project_id || null,
        assigned_to_id: form.assigned_to_id || null,
        notes: form.notes || null,
      }),
    {
      invalidate: [["sales", "leads"]],
      success: "Lead created",
      onSuccess: () => {
        setCreateOpen(false);
        setForm({ name: "", email: "", phone: "", source: "direct", broker_id: "", project_id: "", assigned_to_id: "", notes: "" });
      },
    },
  );

  const assignLead = useAction(
    () => api.sales.updateLead(assigningLead!.id, { assigned_to_id: assigneeId || null }),
    {
      invalidate: [["sales", "leads"]],
      success: assigneeId ? "Lead assigned" : "Lead unassigned",
      onSuccess: () => {
        setAssigningLead(null);
        setAssigneeId("");
      },
    },
  );

  const updateLeadDetails = useAction(
    () =>
      api.sales.updateLead(selectedLead!.id, {
        status: editStatus || undefined,
        project_id: editProject || null,
        notes: editNotes,
        ...(canAssign ? { assigned_to_id: editAssignee || null } : {}),
      }),
    {
      invalidate: [["sales", "leads"], ["sales", "lead-activities", selectedLead?.id]],
      success: "Lead updated",
      onSuccess: (updated) => {
        if (updated) setSelectedLead(updated);
      },
    },
  );

  if (!canRead) {
    return <PageHeader title="Leads" subtitle="You do not have access to buyer leads." />;
  }

  const allLeads = leads.data ?? [];
  const unassignedCount = allLeads.filter((l) => !l.assigned_to_id).length;
  const qualifiedCount = allLeads.filter((l) => ["qualified", "converted", "booked"].includes(l.status)).length;
  const brokerCount = allLeads.filter((l) => !!l.broker_id).length;

  const filteredLeads = allLeads.filter((l) => {
    if (search) {
      const q = search.toLowerCase();
      const match =
        l.name?.toLowerCase().includes(q) ||
        l.email?.toLowerCase().includes(q) ||
        l.phone?.toLowerCase().includes(q);
      if (!match) return false;
    }
    if (sourceFilter !== "all" && l.source !== sourceFilter) return false;
    if (statusFilter !== "all" && l.status !== statusFilter) return false;
    if (assigneeFilter === "unassigned" && l.assigned_to_id) return false;
    if (assigneeFilter !== "all" && assigneeFilter !== "unassigned" && l.assigned_to_id !== assigneeFilter) return false;
    return true;
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Leads"
        subtitle={
          isSalesperson
            ? "Buyer leads assigned to you. Click a lead to view details, update follow-up status, or add notes."
            : "Capture buyer inquiries, track channel-partner attribution, and assign leads to your branch salespeople."
        }
        actions={
          canWrite && (
            <div className="row" style={{ gap: "8px" }}>
              <Button
                onClick={() => {
                  setActiveImportId(null);
                  setImportFile(null);
                  setImportOpen(true);
                }}
              >
                Import CSV / Excel
              </Button>
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                + Capture lead
              </Button>
            </div>
          )
        }
      />

      <div className="grid grid-5">
        <Stat label={isSalesperson ? "My leads" : "Total leads"} value={allLeads.length} tone="neutral" hint="Active buyer pipeline" onClick={() => setTileModal("all")} />
        <Stat label="Qualified / Booked" value={qualifiedCount} tone="success" hint="Progressed leads" onClick={() => setTileModal("qualified")} />
        {canViewAssignees ? (
          <Stat
            label="Unassigned"
            value={unassignedCount}
            tone={unassignedCount > 0 ? "warning" : "success"}
            hint="Waiting for rep assignment"
            onClick={() => setTileModal("unassigned")}
          />
        ) : (
          <Stat label="Direct inquiries" value={allLeads.length - brokerCount} tone="info" hint="Walk-ins, portal & direct" onClick={() => setTileModal("direct")} />
        )}
        <Stat label="Channel attributed" value={brokerCount} tone="info" hint="Referred by partner brokers" onClick={() => setTileModal("broker")} />
        <Stat
          label="Lead imports"
          value={(importHistory.data ?? []).length}
          tone="neutral"
          hint="CSV / Excel import runs"
          onClick={() => {
            setSelectedImportJob(null);
            setTileModal("imports");
          }}
        />
      </div>

      <Card title={`Buyer leads (${filteredLeads.length})`}>
        <div className="stack" style={{ gap: "12px" }}>
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 220px", minWidth: "180px" }}>
              <Input
                placeholder="Search buyer name, phone, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div style={{ flex: "0 1 160px", minWidth: "140px" }}>
              <Select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                options={[
                  { value: "all", label: "All sources" },
                  { value: "direct", label: "Direct" },
                  { value: "portal", label: "Real Estate Portal" },
                  { value: "walk_in", label: "Site Walk-in" },
                  { value: "broker", label: "Broker Referral" },
                  { value: "referral", label: "Referral" },
                ]}
              />
            </div>
            {canViewAssignees && (
              <div style={{ flex: "0 1 180px", minWidth: "150px" }}>
                <Select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  options={[
                    { value: "all", label: "All assignees" },
                    { value: "unassigned", label: "Unassigned only" },
                    ...assignableUsers.map((u) => ({ value: u.id, label: u.label })),
                  ]}
                />
              </div>
            )}
            <div className="row" style={{ gap: "4px", flexWrap: "wrap" }}>
              {(["all", "new", "contacted", "qualified", "booked", "lost"] as const).map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={statusFilter === st ? "primary" : "default"}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all" ? `All (${allLeads.length})` : `${st.charAt(0).toUpperCase() + st.slice(1)} (${allLeads.filter((l) => l.status === st).length})`}
                </Button>
              ))}
            </div>
          </div>

          <Table
            rows={leads.isLoading ? undefined : filteredLeads}
            empty="No leads match your filter criteria."
            onRowClick={(l) => {
              setSelectedLead(l);
              setEditStatus(l.status);
              setEditNotes(l.notes ?? "");
              setEditAssignee(l.assigned_to_id ?? "");
              setEditProject(l.project_id ?? "");
              setActivityForm({
                activity_type: "call",
                occurred_at: nowLocalInput(),
                outcome: "",
                summary: "",
                next_follow_up_at: "",
                status: "",
              });
            }}
            columns={[
              {
                key: "name",
                header: "Buyer",
                render: (l) => (
                  <div>
                    <strong style={{ display: "block" }}>{l.name}</strong>
                    <span className="muted small">{[l.phone, l.email].filter(Boolean).join(" · ") || "—"}</span>
                  </div>
                ),
              },
              {
                key: "project",
                header: "Project",
                render: (l) => projects.data?.find((p) => p.id === l.project_id)?.name ?? "—",
              },
              {
                key: "source",
                header: "Source",
                render: (l) => <Badge tone="info">{l.source.replace(/_/g, " ")}</Badge>,
              },
              {
                key: "assigned",
                header: "Assigned To",
                render: (l) =>
                  l.assigned_to_id ? (
                    <span>{userName(users.data, l.assigned_to_id)}</span>
                  ) : (
                    <Badge tone="warning">Unassigned</Badge>
                  ),
              },
              {
                key: "broker",
                header: "Channel Partner",
                render: (l) => {
                  const b = brokers.data?.find((item) => item.id === l.broker_id);
                  return b ? (
                    <div>
                      <strong>{b.name}</strong>
                      {b.referral_code && <div className="muted small mono">{b.referral_code}</div>}
                    </div>
                  ) : (
                    <span className="muted">—</span>
                  );
                },
              },
              {
                key: "status",
                header: "Status",
                render: (l) => <StatusBadge status={l.status} />,
              },
              {
                key: "actions",
                header: "",
                render: (l) =>
                  canAssign ? (
                    <div className="row" style={{ gap: 6, justifyContent: "flex-end" }} onClick={(e) => e.stopPropagation()}>
                      <Button
                        size="sm"
                        onClick={() => {
                          setAssigningLead(l);
                          setAssigneeId(l.assigned_to_id ?? "");
                        }}
                      >
                        {l.assigned_to_id ? "Reassign" : "Assign"}
                      </Button>
                    </div>
                  ) : null,
              },
            ]}
          />
        </div>
      </Card>

      {/* Capture Lead Modal */}
      {createOpen && (
        <Modal title="Capture new buyer lead" onClose={() => setCreateOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(undefined);
            }}
          >
            <Field label="Buyer full name">
              <Input
                placeholder="e.g. Ramesh Patel"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Phone number">
                <Input
                  placeholder="e.g. +91 98765 43210"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </Field>
              <Field label="Email address">
                <Input
                  type="email"
                  placeholder="e.g. ramesh@example.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid grid-2">
              <Field label="Lead source">
                <Select
                  value={form.source}
                  onChange={(e) => setForm({ ...form, source: e.target.value })}
                  options={[
                    { value: "direct", label: "Direct" },
                    { value: "portal", label: "Portal" },
                    { value: "walk_in", label: "Walk-in" },
                    { value: "broker", label: "Broker" },
                    { value: "referral", label: "Referral" },
                  ]}
                />
              </Field>
              <Field label="Project interest">
                <Select
                  value={form.project_id}
                  onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                  options={(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
                  placeholder="Select project"
                />
              </Field>
            </div>
            <div className={canAssign ? "grid grid-2" : ""}>
              <Field label="Channel partner (optional)">
                <Select
                  value={form.broker_id}
                  onChange={(e) => setForm({ ...form, broker_id: e.target.value })}
                  options={(brokers.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
                  placeholder="Attributed broker"
                />
              </Field>
              {canAssign && (
                <Field label="Assign to salesperson (optional)">
                  <Select
                    value={form.assigned_to_id}
                    onChange={(e) => setForm({ ...form, assigned_to_id: e.target.value })}
                    options={assignableUsers.map((u) => ({ value: u.id, label: u.label }))}
                    placeholder="Unassigned"
                  />
                </Field>
              )}
            </div>
            <Field label="Notes (optional)">
              <TextArea
                placeholder="Requirements, budget, preferred unit type…"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
              <Button type="button" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={create.isPending}>
                {create.isPending ? "Saving…" : "Save lead"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Assign Lead Modal */}
      {assigningLead && (
        <Modal title={`Assign lead · ${assigningLead.name}`} onClose={() => setAssigningLead(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              assignLead.mutate(undefined);
            }}
          >
            <Field label="Assign to salesperson" hint="Only the assigned salesperson will see this lead in their queue.">
              <Select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                options={assignableUsers.map((u) => ({ value: u.id, label: u.label }))}
                placeholder="Unassigned"
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
              <Button type="button" onClick={() => setAssigningLead(null)}>Cancel</Button>
              <Button variant="primary" disabled={assignLead.isPending}>
                {assignLead.isPending ? "Saving…" : "Save assignment"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Lead Info & Status Modal */}
      {selectedLead && (
        <Modal title={selectedLead.name} onClose={() => setSelectedLead(null)} wide>
          <div className="stack" style={{ gap: 16 }}>
            <div className="grid grid-2" style={{ gap: 20, alignItems: "start" }}>
              <div className="stack" style={{ gap: 14 }}>
                <KV
                  items={[
                    ["Status", <StatusBadge status={selectedLead.status} />],
                    ["Phone", selectedLead.phone ? <a href={`tel:${selectedLead.phone}`}>{selectedLead.phone}</a> : null],
                    ["Email", selectedLead.email ? <a href={`mailto:${selectedLead.email}`}>{selectedLead.email}</a> : null],
                    ["Project", projects.data?.find((p) => p.id === selectedLead.project_id)?.name ?? "—"],
                    ["Assigned to", selectedLead.assigned_to_id ? userName(users.data, selectedLead.assigned_to_id) : "Unassigned"],
                    ["Source", <span style={{ textTransform: "capitalize" }}>{selectedLead.source.replaceAll("_", " ")}</span>],
                    ["Attribution expires", <DateText value={selectedLead.attribution_expires_at} />],
                  ]}
                />
                {canWrite && (
                  <form
                    className="stack"
                    style={{ paddingTop: 10, borderTop: "1px solid var(--border)" }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      updateLeadDetails.mutate(undefined);
                    }}
                  >
                    <Field label="Update status">
                      <Select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} options={LEAD_STATUSES} />
                    </Field>
                    <Field label="Project interest">
                      <Select
                        value={editProject}
                        onChange={(e) => setEditProject(e.target.value)}
                        options={(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                        placeholder="— None —"
                      />
                    </Field>
                    {canAssign && (
                      <Field label="Assign to">
                        <Select
                          value={editAssignee}
                          onChange={(e) => setEditAssignee(e.target.value)}
                          options={assignableUsers.map((u) => ({ value: u.id, label: u.label }))}
                          placeholder="Unassigned"
                        />
                      </Field>
                    )}
                    <Field label="Follow-up notes">
                      <TextArea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} placeholder="Call summary, site visit feedback…" />
                    </Field>
                    <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={
                          updateLeadDetails.isPending ||
                          (editStatus === selectedLead.status &&
                            editProject === (selectedLead.project_id ?? "") &&
                            editNotes.trim() === (selectedLead.notes ?? "").trim() &&
                            (!canAssign || editAssignee === (selectedLead.assigned_to_id ?? "")))
                        }
                      >
                        {updateLeadDetails.isPending ? "Saving…" : "Save changes"}
                      </Button>
                    </div>
                  </form>
                )}
              </div>

              {canWrite && (
                <form
                  className="stack"
                  style={{
                    gap: "10px",
                    padding: "14px",
                    borderRadius: "10px",
                    border: "1px solid var(--border)",
                    background: "var(--surface-subtle)",
                  }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    logActivity.mutate(undefined);
                  }}
                >
                  <strong className="small">Log call / interaction</strong>
                  <div className="grid grid-2">
                    <Field label="Channel">
                      <Select
                        value={activityForm.activity_type}
                        onChange={(e) => setActivityForm({ ...activityForm, activity_type: e.target.value })}
                        options={ACTIVITY_TYPES}
                      />
                    </Field>
                    <Field label="When placed">
                      <Input
                        type="datetime-local"
                        min={todayLocalDate()}
                        max={nowLocalInput()}
                        value={activityForm.occurred_at}
                        onChange={(e) => setActivityForm({ ...activityForm, occurred_at: e.target.value })}
                        required
                      />
                    </Field>
                  </div>
                  <div className="grid grid-2">
                    <Field label="Call outcome (optional)">
                      <Select
                        value={activityForm.outcome}
                        onChange={(e) => setActivityForm({ ...activityForm, outcome: e.target.value })}
                        options={CALL_OUTCOMES}
                      />
                    </Field>
                    <Field label="Update status (optional)">
                      <Select
                        value={activityForm.status}
                        onChange={(e) => setActivityForm({ ...activityForm, status: e.target.value })}
                        options={[{ value: "", label: "— Keep current —" }, ...LEAD_STATUSES]}
                      />
                    </Field>
                  </div>
                  <Field label="Call update / notes">
                    <TextArea
                      value={activityForm.summary}
                      onChange={(e) => setActivityForm({ ...activityForm, summary: e.target.value })}
                      placeholder="What happened on this call? Next steps, budget discussed…"
                      required
                    />
                  </Field>
                  <Field label="Next follow-up (optional)">
                    <Input
                      type="datetime-local"
                      value={activityForm.next_follow_up_at}
                      onChange={(e) => setActivityForm({ ...activityForm, next_follow_up_at: e.target.value })}
                    />
                  </Field>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button type="submit" variant="primary" disabled={logActivity.isPending || !activityForm.summary.trim()}>
                      {logActivity.isPending ? "Logging…" : "Log call update"}
                    </Button>
                  </div>
                </form>
              )}
            </div>

            <div className="stack" style={{ gap: "8px", paddingTop: 12, borderTop: "1px solid var(--border)" }}>
              <strong className="small">Call &amp; update history ({leadActivities.data?.length ?? 0})</strong>
              {leadActivities.isLoading ? (
                <span className="muted small">Loading history…</span>
              ) : (leadActivities.data ?? []).length === 0 ? (
                <span className="muted small">No calls or updates logged yet.</span>
              ) : (
                <div className="stack" style={{ gap: "8px", maxHeight: "260px", overflowY: "auto" }}>
                  {(leadActivities.data ?? []).map((act) => (
                    <div
                      key={act.id}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: "1px solid var(--border)",
                        background: "var(--surface-subtle)",
                      }}
                    >
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <Badge>{act.activity_type.replaceAll("_", " ")}</Badge>
                          {act.outcome && <Badge>{act.outcome.replaceAll("_", " ")}</Badge>}
                          {act.status_after && <StatusBadge status={act.status_after} />}
                        </div>
                        <span className="muted small">
                          <DateText value={act.occurred_at} />
                          {act.created_by_name ? ` · ${act.created_by_name}` : ""}
                        </span>
                      </div>
                      <div style={{ marginTop: "6px", whiteSpace: "pre-wrap", fontSize: "13px" }}>{act.summary}</div>
                      {act.next_follow_up_at && (
                        <div className="muted small" style={{ marginTop: "4px" }}>
                          Next follow-up: <DateText value={act.next_follow_up_at} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
      {tileModal === "imports" && (
        <Modal
          title="Lead imports history"
          wide
          onClose={() => {
            setTileModal(null);
            setSelectedImportJob(null);
          }}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={importHistory.isLoading ? undefined : (importHistory.data ?? [])}
              empty="No lead imports have been run yet."
              onRowClick={(job) => setSelectedImportJob((prev) => (prev?.id === job.id ? null : job))}
              columns={[
                { key: "filename", header: "File", render: (job) => <strong>{job.filename ?? "leads.csv"}</strong> },
                { key: "status", header: "Status", render: (job) => <StatusBadge status={job.status} /> },
                { key: "total", header: "Extracted", render: (job) => job.result?.total_rows ?? "—" },
                { key: "created", header: "Created", render: (job) => job.result?.created ?? "—" },
                { key: "skipped", header: "Skipped", render: (job) => job.result?.skipped ?? "—" },
                { key: "failed", header: "Failed", render: (job) => job.result?.failed ?? "—" },
                {
                  key: "run_at",
                  header: "Run time",
                  render: (job) => <DateText value={job.finished_at ?? job.started_at ?? job.created_at} time />,
                },
              ]}
            />
            {selectedImportJob && (selectedImportJob.last_error || (selectedImportJob.result?.errors.length ?? 0) > 0) && (
              <Card title={`Import details: ${selectedImportJob.filename ?? selectedImportJob.id}`}>
                <div className="stack" style={{ gap: 10 }}>
                  {selectedImportJob.last_error && (
                    <div className="small" style={{ color: "var(--danger, #b91c1c)" }}>
                      {selectedImportJob.last_error}
                    </div>
                  )}
                  {(selectedImportJob.result?.errors.length ?? 0) > 0 && (
                    <Table
                      rows={selectedImportJob.result?.errors ?? []}
                      empty="No row errors."
                      columns={[
                        { key: "row", header: "Row", render: (err) => `#${err.row}` },
                        { key: "kind", header: "Type", render: (err) => <Badge>{err.kind}</Badge> },
                        { key: "reason", header: "Details", render: (err) => err.reason },
                      ]}
                    />
                  )}
                </div>
              </Card>
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button
                onClick={() => {
                  setTileModal(null);
                  setSelectedImportJob(null);
                }}
              >
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {tileModal && tileModal !== "imports" && (
        <Modal
          title={
            tileModal === "all"
              ? isSalesperson ? "My leads" : "All leads"
              : tileModal === "qualified"
                ? "Qualified / Booked leads"
                : tileModal === "unassigned"
                  ? "Unassigned leads"
                  : tileModal === "direct"
                    ? "Direct inquiries"
                    : "Channel-attributed leads"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? allLeads
                  : tileModal === "qualified"
                    ? allLeads.filter((l) => ["qualified", "reserved", "booked"].includes(l.status))
                    : tileModal === "unassigned"
                      ? allLeads.filter((l) => !l.assigned_to_id)
                      : tileModal === "direct"
                        ? allLeads.filter((l) => !l.broker_id)
                        : allLeads.filter((l) => !!l.broker_id)
              }
              empty="No matching leads."
              columns={[
                { key: "name", header: "Buyer", render: (l) => <strong>{l.name}</strong> },
                { key: "phone", header: "Phone", render: (l) => l.phone ?? "—" },
                { key: "source", header: "Source", render: (l) => l.source.replaceAll("_", " ") },
                { key: "status", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
              ]}
            />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
      {importOpen && (
        <Modal
          title="Import leads from CSV / Excel"
          onClose={() => {
            setImportOpen(false);
            setActiveImportId(null);
          }}
        >
          <div className="stack" style={{ gap: "14px" }}>
            <span className="muted small">
              Upload a <code>.csv</code>, <code>.xlsx</code>, or Excel XML (<code>.xls</code>/<code>.xml</code>) file.
              Supported columns: <code>name</code> / <code>full_name</code> (required),{" "}
              <code>email</code> / <code>email_address</code>, <code>phone</code> / <code>phone_number</code>,{" "}
              <code>source</code> / <code>platform</code>, <code>project_code</code>,{" "}
              <code>broker_referral_code</code>, <code>notes</code>.
            </span>

            <form
              className="stack"
              style={{ gap: "12px" }}
              onSubmit={(e) => {
                e.preventDefault();
                startImport.mutate(undefined);
              }}
            >
              <Field label="Spreadsheet file (.csv, .xlsx, .xls, .xml)">
                <input
                  type="file"
                  accept=".csv,.xlsx,.xlsm,.xls,.xml"
                  onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                  required
                />
              </Field>
              <div className="grid grid-2">
                <Field label="Default source">
                  <Select
                    value={importDefaults.default_source}
                    onChange={(e) => setImportDefaults({ ...importDefaults, default_source: e.target.value })}
                    options={[
                      { value: "direct", label: "Direct" },
                      { value: "portal", label: "Real Estate Portal" },
                      { value: "walk_in", label: "Site Walk-in" },
                      { value: "broker", label: "Broker Referral" },
                      { value: "referral", label: "Referral" },
                    ]}
                  />
                </Field>
                <Field label="Default project (optional)">
                  <Select
                    value={importDefaults.project_id}
                    onChange={(e) => setImportDefaults({ ...importDefaults, project_id: e.target.value })}
                    options={[
                      { value: "", label: "— None —" },
                      ...(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.code})` })),
                    ]}
                  />
                </Field>
              </div>
              {canAssign && (
                <Field label="Default assignee (optional)">
                  <Select
                    value={importDefaults.assigned_to_id}
                    onChange={(e) => setImportDefaults({ ...importDefaults, assigned_to_id: e.target.value })}
                    options={[
                      { value: "", label: "— Unassigned —" },
                      ...assignableUsers.map((u) => ({ value: u.id, label: u.label })),
                    ]}
                  />
                </Field>
              )}
              <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
                <Button
                  type="button"
                  onClick={() => {
                    setImportOpen(false);
                    setActiveImportId(null);
                  }}
                >
                  Close
                </Button>
                <Button type="submit" variant="primary" disabled={!importFile || startImport.isPending}>
                  {startImport.isPending ? "Uploading…" : "Queue import"}
                </Button>
              </div>
            </form>

            {activeImport.data && (
              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                  background:
                    activeImport.data.status === "succeeded"
                      ? "rgba(22, 163, 74, 0.08)"
                      : activeImport.data.status === "failed"
                        ? "rgba(220, 38, 38, 0.08)"
                        : "var(--surface-subtle)",
                }}
              >
                {activeImport.data.status === "succeeded" ? (
                  <div className="small" style={{ color: "var(--success, #15803d)", fontWeight: 500 }}>
                    Import complete: {activeImport.data.result?.created ?? 0} lead
                    {(activeImport.data.result?.created ?? 0) === 1 ? "" : "s"} created
                    {activeImport.data.filename ? ` from ${activeImport.data.filename}` : ""}
                    {activeImport.data.result
                      ? ` (${activeImport.data.result.total_rows} rows, ${activeImport.data.result.skipped} skipped, ${activeImport.data.result.failed} failed).`
                      : "."}
                  </div>
                ) : activeImport.data.status === "failed" ? (
                  <div className="small" style={{ color: "var(--danger, #b91c1c)", fontWeight: 500 }}>
                    Import failed{activeImport.data.last_error ? `: ${activeImport.data.last_error}` : "."}
                  </div>
                ) : (
                  <div className="small muted">
                    Processing {activeImport.data.filename ?? "import"}… ({activeImport.data.status})
                  </div>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
