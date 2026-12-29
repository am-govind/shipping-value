import { addMoney, P, formatMoney, formatMoneyCompact, subtractMoney, type SalesBroker, type SalesDemandNote, type SalesMilestone, type SalesReceipt, type SalesUnit } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  Badge,
  Button,
  Card,
  DateText,
  Field,
  Input,
  KV,
  Modal,
  MoneyText,
  Select,
  Stat,
  StatusBadge,
  Table,
  useAction,
} from "../../components/ui";
import { api, openAuthenticatedFile } from "../../lib/api";
import { useMe } from "../../lib/auth";
import { LocalDate } from "./LocalDate";

export function Billing({ canWrite, canApprove }: { canWrite: boolean; canApprove: boolean }) {
  const me = useMe();
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects });
  const leads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads });
  const notes = useQuery({ queryKey: ["sales", "demand-notes"], queryFn: api.sales.demandNotes });
  const [projectId, setProjectId] = useState("");
  const project = projectId || projects.data?.[0]?.id || "";
  const currentProject = projects.data?.find((p) => p.id === project);
  const units = useQuery({ queryKey: ["sales", "units", project], queryFn: () => api.sales.units(project), enabled: !!project });
  const milestones = useQuery({
    queryKey: ["sales", "milestones", project],
    queryFn: () => api.sales.milestones(project),
    enabled: !!project,
  });

  // Modal & selection states
  const [isMilestoneModalOpen, setIsMilestoneModalOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<SalesMilestone | null>(null);
  const [completingMilestone, setCompletingMilestone] = useState<SalesMilestone | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [noteTileModal, setNoteTileModal] = useState<"demanded" | "approved" | "awaiting" | "balance" | null>(null);
  const [billTileModal, setBillTileModal] = useState<"clp" | "milestones" | "billed" | "settlement" | null>(null);

  // Form states
  const [form, setForm] = useState({
    key: "",
    name: "",
    percentage: "",
    position: "0",
    trigger: "construction",
    due_date: "",
    scope: "project",
    unit_id: "",
    lead_id: "",
  });
  const [receiptForm, setReceiptForm] = useState({ amount: "", mode: "bank_transfer", reference: "" });

  // Demand note filter states
  const [noteSearch, setNoteSearch] = useState("");
  const [noteMilestoneFilter, setNoteMilestoneFilter] = useState("all");
  const [noteStatusFilter, setNoteStatusFilter] = useState("all");

  const selectedNote = notes.data?.find((note) => note.id === selectedNoteId);
  const projectNotes = (notes.data ?? []).filter((note) => note.project_id === project);
  const milestoneList = [...(milestones.data ?? [])].sort((a, b) => a.position - b.position);
  const milestoneScopeLabel = (item: SalesMilestone) => item.unit_id
    ? `Unit ${(units.data ?? []).find((unit) => unit.id === item.unit_id)?.unit_number ?? "(unavailable)"}`
    : item.lead_id
      ? `Person ${(leads.data ?? []).find((lead) => lead.id === item.lead_id)?.name ?? "(unavailable)"}`
      : "Project / property";

  const receipts = useQuery({
    queryKey: ["sales", "receipts", selectedNoteId],
    queryFn: () => api.sales.receipts(selectedNoteId!),
    enabled: !!selectedNoteId,
  });

  const saveMilestone = useAction(
    () => {
      const body = {
        ...form,
        unit_id: form.scope === "unit" ? form.unit_id || null : null,
        lead_id: form.scope === "person" ? form.lead_id || null : null,
        position: Number(form.position),
        due_date: form.due_date || null,
      };
      return editingMilestone
        ? api.sales.updateMilestone(project, editingMilestone.id, body)
        : api.sales.createMilestone(project, { ...body, due_date: form.due_date });
    },
    {
      invalidate: [["sales", "milestones", project], ["sales", "demand-notes"]],
      success: editingMilestone ? "Milestone updated successfully" : "Payment milestone created",
      onSuccess: () => {
        setIsMilestoneModalOpen(false);
        setEditingMilestone(null);
        setForm({ key: "", name: "", percentage: "", position: "0", trigger: "construction", due_date: "", scope: "project", unit_id: "", lead_id: "" });
      },
    },
  );

  const complete = useAction(
    (id: string) => api.sales.completeMilestone(id),
    {
      invalidate: [["sales", "demand-notes"], ["sales", "milestones", project]],
      success: "Milestone marked complete; demand notes issued for its configured scope",
      onSuccess: () => setCompletingMilestone(null),
    },
  );

  const receipt = useAction(
    () => api.sales.recordReceipt(selectedNoteId!, receiptForm),
    {
      invalidate: [["sales", "receipts", selectedNoteId], ["sales", "demand-notes"]],
      success: "Payment receipt recorded for review",
      onSuccess: () => setReceiptForm({ amount: "", mode: "bank_transfer", reference: "" }),
    },
  );

  const receiptDecision = useAction(
    ({ id, approve }: { id: string; approve: boolean }) => api.sales.decideReceipt(id, approve),
    {
      invalidate: [["sales", "receipts", selectedNoteId], ["sales", "demand-notes"]],
      success: "Receipt verification recorded",
    },
  );

  function openAddMilestone() {
    setEditingMilestone(null);
    const maxPos = milestoneList.reduce((max, m) => Math.max(max, m.position), 0);
    const nextPos = maxPos + 1;
    setForm({
      key: "",
      name: "",
      percentage: "",
      position: String(nextPos),
      trigger: "construction",
      due_date: "",
      scope: "project",
      unit_id: "",
      lead_id: "",
    });
    setIsMilestoneModalOpen(true);
  }

  function editMilestone(item: SalesMilestone) {
    setEditingMilestone(item);
    setForm({
      key: item.key,
      name: item.name,
      percentage: item.percentage,
      position: String(item.position),
      trigger: item.trigger,
      due_date: item.due_date ?? "",
      scope: item.unit_id ? "unit" : item.lead_id ? "person" : "project",
      unit_id: item.unit_id ?? "",
      lead_id: item.lead_id ?? "",
    });
    setIsMilestoneModalOpen(true);
  }

  // Financial & analytics computations
  const totalPercentage = milestoneList.filter((item) => !item.unit_id && !item.lead_id).reduce((sum, item) => sum + Number(item.percentage || 0), 0);
  const selectedScopePercentage = milestoneList
    .filter((item) => form.scope === "unit" ? item.unit_id === form.unit_id : form.scope === "person" ? item.lead_id === form.lead_id : !item.unit_id && !item.lead_id)
    .filter((item) => item.id !== editingMilestone?.id)
    .reduce((sum, item) => sum + Number(item.percentage || 0), 0);
  const completedMilestones = milestoneList.filter((m) => !!m.completed_at);
  const totalDemanded = projectNotes.reduce(
    (sum, n) => addMoney(sum, addMoney(n.principal_amount || "0", n.tax_amount || "0")),
    "0",
  );
  const paidNotes = projectNotes.filter((n) => n.status === "paid");
  const partiallyPaidNotes = projectNotes.filter((n) => n.status === "partially_paid");
  const dueNotes = projectNotes.filter((n) => n.status === "due");

  // Selected demand note computations
  const approvedAmount = (receipts.data ?? [])
    .filter((item) => item.status === "approved")
    .reduce((sum, item) => addMoney(sum, item.amount), "0");
  const awaitingReviewAmount = (receipts.data ?? [])
    .filter((item) => item.status === "recorded")
    .reduce((sum, item) => addMoney(sum, item.amount), "0");
  const totalDue = selectedNote
    ? addMoney(selectedNote.principal_amount, selectedNote.tax_amount)
    : "0";
  const balance = Math.max(0, Number(subtractMoney(totalDue, approvedAmount)));
  const maxRecordable = Math.max(0, Number(subtractMoney(String(balance), awaitingReviewAmount)));

  // Filtered buyer demand notes
  const searchLower = noteSearch.trim().toLowerCase();
  const filteredNotes = projectNotes.filter((note) => {
    if (searchLower) {
      const matchBuyer = note.buyer_name?.toLowerCase().includes(searchLower);
      const matchUnit = note.unit_number?.toLowerCase().includes(searchLower);
      if (!matchBuyer && !matchUnit) return false;
    }
    if (noteMilestoneFilter !== "all" && note.milestone_key !== noteMilestoneFilter) {
      return false;
    }
    if (noteStatusFilter !== "all" && note.status !== noteStatusFilter) {
      return false;
    }
    return true;
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Project Selector Bar & Actions */}
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 320px", minWidth: "260px" }}>
            <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "4px" }}>
              Active Project
            </label>
            <Select
              value={project}
              onChange={(e) => {
                setProjectId(e.target.value);
                setSelectedNoteId(null);
                setEditingMilestone(null);
              }}
              options={(projects.data ?? []).map((item) => ({
                value: item.id,
                label: `${item.code} · ${item.name}`,
              }))}
              placeholder="Select project"
            />
          </div>
          <div className="row" style={{ gap: "8px" }}>
            {canWrite && project && (
              <Button variant="primary" onClick={openAddMilestone}>
                + Add milestone
              </Button>
            )}
          </div>
        </div>
      </Card>

      {project && (
        <>
          {/* 2. CLP High-Level Executive KPI Overview */}
          <div className="grid grid-4">
            <Stat
              label="CLP Plan Allocation"
              value={`${totalPercentage.toFixed(1)}%`}
              tone={totalPercentage === 100 ? "success" : totalPercentage > 100 ? "danger" : "warning"}
              hint={
                totalPercentage === 100
                  ? "✓ 100% Fully Allocated"
                  : totalPercentage < 100
                    ? `${(100 - totalPercentage).toFixed(1)}% unallocated`
                    : `Exceeds 100% by ${(totalPercentage - 100).toFixed(1)}%`
              }
              onClick={() => setBillTileModal("clp")}
            />
            <Stat
              label="Milestones Progress"
              value={`${completedMilestones.length} of ${milestoneList.length}`}
              tone={completedMilestones.length === milestoneList.length && milestoneList.length > 0 ? "success" : "neutral"}
              hint={`${milestoneList.length - completedMilestones.length} stages pending trigger`}
              onClick={() => setBillTileModal("milestones")}
            />
            <Stat
              label="Demands Billed"
              value={formatMoneyCompact(totalDemanded)}
              tone="neutral"
              hint={`${projectNotes.length} demand notes issued`}
              onClick={() => setBillTileModal("billed")}
            />
            <Stat
              label="Settlement Status"
              value={`${paidNotes.length} / ${projectNotes.length}`}
              tone={paidNotes.length === projectNotes.length && projectNotes.length > 0 ? "success" : "neutral"}
              hint={`${dueNotes.length} due · ${partiallyPaidNotes.length} partial`}
              onClick={() => setBillTileModal("settlement")}
            />
          </div>

          {/* 3. Visual Construction-Linked Plan (CLP) Progress Stepper */}
          {milestoneList.length > 0 && (
            <Card title="Construction-linked timeline (CLP stages)">
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" }}>
                {milestoneList.map((m, idx) => (
                  <div
                    key={m.id}
                    style={{
                      border: m.completed_at ? "1.5px solid #10b981" : "1px solid var(--border)",
                      background: m.completed_at ? "rgba(16, 185, 129, 0.1)" : "var(--surface)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "11px", fontWeight: 700, color: m.completed_at ? "#10b981" : "var(--muted)", textTransform: "uppercase" }}>
                        Stage {idx + 1}
                      </span>
                      <span
                        style={{
                          fontSize: "12px",
                          fontWeight: 700,
                          background: m.completed_at ? "rgba(16, 185, 129, 0.18)" : "var(--muted-bg)",
                          color: m.completed_at ? "#10b981" : "var(--text-secondary)",
                          padding: "2px 8px",
                          borderRadius: "12px",
                        }}
                      >
                        {m.percentage}%
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: "13px", lineHeight: "1.3", color: "var(--text)" }}>
                      {m.name}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: "auto",
                        paddingTop: "6px",
                        borderTop: "1px dashed var(--border)",
                        fontSize: "11px",
                      }}
                    >
                      <span style={{ textTransform: "capitalize", color: "var(--muted)" }}>
                        {m.trigger === "booking" ? "⚡ Booking" : "🏗 On-site"}
                      </span>
                      {m.completed_at ? (
                        <span style={{ color: "#059669", fontWeight: 600 }}>✓ Demands Issued</span>
                      ) : (
                        <span style={{ color: "#d97706", fontWeight: 500 }}>Pending</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* 4. Payment Milestones Schedule Table */}
          <Card
            title="Payment milestones schedule"
            actions={
              canWrite && (
                <Button size="sm" variant="primary" onClick={openAddMilestone}>
                  + Add milestone
                </Button>
              )
            }
          >
            <Table
              rows={milestoneList}
              empty="No billing milestones configured for this project."
              columns={[
                {
                  key: "seq",
                  header: "#",
                  render: (_item, index) => (
                    <span style={{ fontWeight: 700, color: "var(--muted)", fontSize: "12px" }}>
                      #{index + 1}
                    </span>
                  ),
                },
                {
                  key: "name",
                  header: "Milestone",
                  render: (item) => (
                    <div>
                      <strong style={{ display: "block" }}>{item.name}</strong>
                      <span className="muted small mono">{item.key}</span>
                    </div>
                  ),
                },
                {
                  key: "scope",
                  header: "Applies to",
                  render: (item) => <span>{milestoneScopeLabel(item)}</span>,
                },
                {
                  key: "percent",
                  header: "Allocation",
                  render: (item) => (
                    <div style={{ minWidth: "90px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "3px" }}>
                        <strong>{item.percentage}%</strong>
                      </div>
                      <div className="progress" style={{ height: "6px" }}>
                        <div style={{ width: `${Math.min(100, Number(item.percentage))}%` }} />
                      </div>
                    </div>
                  ),
                },
                {
                  key: "trigger",
                  header: "Trigger",
                  render: (item) => (
                    <Badge tone={item.trigger === "booking" ? "info" : "neutral"}>
                      {item.trigger === "booking" ? "⚡ On Booking" : "🏗 Construction"}
                    </Badge>
                  ),
                },
                {
                  key: "date",
                  header: "Planned target",
                  render: (item) => <LocalDate value={item.due_date} />,
                },
                {
                  key: "state",
                  header: "Status & action",
                  render: (item) =>
                    item.completed_at ? (
                      <Badge tone="success">✓ Complete</Badge>
                    ) : canWrite && item.trigger === "construction" ? (
                      <Button size="sm" variant="primary" onClick={() => setCompletingMilestone(item)}>
                        Complete & Issue Demands
                      </Button>
                    ) : (
                      <Badge tone="warning">Pending</Badge>
                    ),
                },
                ...(canWrite
                  ? [
                      {
                        key: "actions",
                        header: "",
                        render: (item: SalesMilestone) => (
                          <Button size="sm" onClick={() => editMilestone(item)}>
                            Edit
                          </Button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </Card>

          {/* 5. Buyer Demand Notes Workspace */}
          <Card
            title={`Buyer demand notes (${filteredNotes.length})`}
            actions={
              projectNotes.length > 0 ? (
                <span className="muted small">
                  Total billed: <strong><MoneyText value={totalDemanded} /></strong>
                </span>
              ) : undefined
            }
          >
            <div className="stack" style={{ gap: "12px" }}>
              {/* Filter Toolbar */}
              <div
                style={{
                  display: "flex",
                  gap: "10px",
                  flexWrap: "wrap",
                  alignItems: "center",
                  background: "var(--muted-bg)",
                  padding: "10px 12px",
                  borderRadius: "8px",
                }}
              >
                <div style={{ flex: "1 1 220px", minWidth: "180px" }}>
                  <Input
                    placeholder="Search buyer name or unit number…"
                    value={noteSearch}
                    onChange={(e) => setNoteSearch(e.target.value)}
                  />
                </div>
                <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
                  <Select
                    value={noteMilestoneFilter}
                    onChange={(e) => setNoteMilestoneFilter(e.target.value)}
                    options={[
                      { value: "all", label: "All milestones" },
                      ...milestoneList.map((m) => ({ value: m.key, label: `${m.name} (${m.percentage}%)` })),
                    ]}
                  />
                </div>
                <div className="row" style={{ gap: "4px" }}>
                  {(["all", "due", "partially_paid", "paid"] as const).map((st) => (
                    <Button
                      key={st}
                      size="sm"
                      variant={noteStatusFilter === st ? "primary" : "default"}
                      onClick={() => setNoteStatusFilter(st)}
                    >
                      {st === "all"
                        ? `All (${projectNotes.length})`
                        : st === "due"
                          ? `Due (${dueNotes.length})`
                          : st === "partially_paid"
                            ? `Partial (${partiallyPaidNotes.length})`
                            : `Paid (${paidNotes.length})`}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Demand Notes Table */}
              <Table
                rows={filteredNotes}
                empty={
                  projectNotes.length === 0
                    ? "No demand notes issued yet for this project. Demand notes are automatically created upon booking or when a construction milestone is completed."
                    : "No demand notes match your filter criteria."
                }
                columns={[
                  {
                    key: "buyer",
                    header: "Buyer / unit",
                    render: (note) => (
                      <div>
                        <strong style={{ display: "block" }}>{note.buyer_name}</strong>
                        <span className="badge" style={{ fontSize: "11px", marginTop: "2px" }}>
                          Unit {note.unit_number}
                        </span>
                      </div>
                    ),
                  },
                  {
                    key: "desc",
                    header: "Milestone",
                    render: (note) => <span>{note.description}</span>,
                  },
                  {
                    key: "principal",
                    header: "Principal",
                    render: (note) => <MoneyText value={note.principal_amount} />,
                  },
                  {
                    key: "tax",
                    header: "GST Tax",
                    render: (note) => <MoneyText value={note.tax_amount} />,
                  },
                  {
                    key: "total",
                    header: "Total Due",
                    render: (note) => (
                      <strong>
                        <MoneyText value={addMoney(note.principal_amount, note.tax_amount)} />
                      </strong>
                    ),
                  },
                  {
                    key: "due",
                    header: "Payment due",
                    render: (note) => <LocalDate value={note.due_at} />,
                  },
                  {
                    key: "state",
                    header: "Status",
                    render: (note) => <StatusBadge status={note.status} />,
                  },
                  {
                    key: "receipts",
                    header: "",
                    render: (note) => (
                      <div className="row" style={{ gap: "6px" }}>
                        {me.features?.pdf_exports !== false && (
                          <button
                            className="btn btn-sm"
                            onClick={() => void openAuthenticatedFile(api.sales.demandNotePdfUrl(note.id), `demand-note-${note.id}.pdf`)}
                          >
                            PDF
                          </button>
                        )}
                        <Button
                          size="sm"
                          variant={note.status === "paid" ? "default" : "primary"}
                          onClick={() => setSelectedNoteId(note.id)}
                        >
                          Collections / Receipts
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          </Card>
        </>
      )}

      {/* MODAL 1: Add / Edit Milestone */}
      {isMilestoneModalOpen && (
        <Modal
          title={editingMilestone ? `Edit Milestone · ${editingMilestone.name}` : "Add billing milestone"}
          onClose={() => setIsMilestoneModalOpen(false)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              saveMilestone.mutate(undefined);
            }}
          >
            {editingMilestone?.has_demand_notes && (
              <div className="warn" role="status">
                Demand notes have already been issued for this milestone. Milestone key, percentage, and trigger are locked for ledger integrity; label and planned date changes will apply to future demand notes.
              </div>
            )}
            {!editingMilestone && (
              <div style={{ background: "var(--muted-bg)", padding: "10px 12px", borderRadius: "6px", fontSize: "13px" }}>
                Current {form.scope === "project" ? "project/property" : form.scope === "unit" ? "unit" : "person"} allocation: <strong>{selectedScopePercentage.toFixed(1)}%</strong> of 100%.{" "}
                {100 - selectedScopePercentage > 0 ? (
                  <span>(Remaining to allocate: <strong>{(100 - selectedScopePercentage).toFixed(1)}%</strong>)</span>
                ) : selectedScopePercentage === 100 ? (
                  <span style={{ color: "#059669" }}>✓ Plan is fully allocated</span>
                ) : (
                  <span style={{ color: "#dc2626" }}>⚠ Exceeds 100% by {(selectedScopePercentage - 100).toFixed(1)}%</span>
                )}
              </div>
            )}
            <div className="grid grid-2">
              <Field label="Milestone name" hint="e.g. 5th Floor Slab Casting or Possession">
                <Input
                  placeholder="e.g. 5th Floor Slab Casting"
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    if (!editingMilestone && (!form.key || form.key === form.name.toLowerCase().replace(/[^a-z0-9]/g, "_"))) {
                      setForm({ ...form, name, key: name.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 32) });
                    } else {
                      setForm({ ...form, name });
                    }
                  }}
                  required
                />
              </Field>
              <Field label="Key identifier" hint="Unique machine key">
                <Input
                  placeholder="e.g. slab_5"
                  value={form.key}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })}
                  required
                />
              </Field>
            </div>
            <div className="grid grid-3">
              <Field label="Milestone scope" hint="Project/property applies to all booked units and buyers">
                <Select
                  value={form.scope}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, scope: e.target.value, unit_id: "", lead_id: "" })}
                  options={[
                    { value: "project", label: "Project / property (all buyers)" },
                    { value: "unit", label: "Individual unit" },
                    { value: "person", label: "Individual person" },
                  ]}
                />
              </Field>
              {form.scope === "unit" && (
                <Field label="Unit">
                  <Select
                    value={form.unit_id}
                    onChange={(e) => setForm({ ...form, unit_id: e.target.value })}
                    options={(units.data ?? []).map((unit) => ({ value: unit.id, label: `${unit.unit_number} · ${unit.unit_type}` }))}
                    placeholder="Select unit"
                    required
                  />
                </Field>
              )}
              {form.scope === "person" && (
                <Field label="Person">
                  <Select
                    value={form.lead_id}
                    onChange={(e) => setForm({ ...form, lead_id: e.target.value })}
                    options={(leads.data ?? []).filter((lead) => !lead.project_id || lead.project_id === project).map((lead) => ({ value: lead.id, label: lead.name }))}
                    placeholder="Select person"
                    required
                  />
                </Field>
              )}
              <Field label="Allocation percentage (%)">
                <Input
                  type="number"
                  min="0.01"
                  max="100"
                  step="0.01"
                  placeholder="e.g. 10.00"
                  value={form.percentage}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, percentage: e.target.value })}
                  required
                />
              </Field>
              <Field label="Trigger type">
                <Select
                  value={form.trigger}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, trigger: e.target.value })}
                  options={[
                    { value: "construction", label: "Construction stage (on-site completion)" },
                    { value: "booking", label: "Booking stage (auto on booking)" },
                  ]}
                />
              </Field>
              <Field label="Sequence position">
                <Input
                  type="number"
                  step="1"
                  min="0"
                  value={form.position}
                  onChange={(e) => setForm({ ...form, position: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Target planned date" hint="Estimated target completion date">
              <Input
                type="date"
                value={form.due_date}
                onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                required={!editingMilestone}
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "8px", gap: "8px" }}>
              <Button type="button" onClick={() => setIsMilestoneModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" disabled={saveMilestone.isPending}>
                {saveMilestone.isPending ? "Saving…" : editingMilestone ? "Save changes" : "Create milestone"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: Confirm Milestone Completion & Demands Generation */}
      {completingMilestone && (
        <Modal
          title={`Complete milestone · ${completingMilestone.name}`}
          onClose={() => setCompletingMilestone(null)}
        >
          <div className="stack" style={{ gap: "14px" }}>
            <p style={{ margin: 0 }}>
              Completing <strong>{completingMilestone.name}</strong> ({completingMilestone.percentage}%) will issue demand notes for <strong>{milestoneScopeLabel(completingMilestone)}</strong> in <strong>{currentProject?.name}</strong>.
            </p>
            <div className="warn">
              Once demand notes are generated, the milestone percentage, trigger, and key are permanently locked to preserve accounting and ledger audit history.
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "12px", gap: "8px" }}>
              <Button onClick={() => setCompletingMilestone(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={complete.isPending}
                onClick={() => complete.mutate(completingMilestone.id)}
              >
                {complete.isPending ? "Generating demands…" : "Confirm & Issue Demands"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 3: Demand Note Collections & Receipt Details */}
      {selectedNote && (
        <Modal
          title={`Demand note · ${selectedNote.buyer_name} (Unit ${selectedNote.unit_number})`}
          onClose={() => setSelectedNoteId(null)}
          wide
        >
          <div className="stack" style={{ gap: "16px" }}>
            {/* Header info badge */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                background: "var(--muted-bg)",
                padding: "10px 14px",
                borderRadius: "8px",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <div>
                <span className="muted small">Milestone stage: </span>
                <strong>{selectedNote.description}</strong>
              </div>
              <div>
                <span className="muted small">Due date: </span>
                <LocalDate value={selectedNote.due_at} />
              </div>
              <div>
                <StatusBadge status={selectedNote.status} />
              </div>
            </div>

            {/* Financial Overview Cards */}
            <div className="grid grid-4">
              <Stat label="Total Demanded" value={<MoneyText value={totalDue} />} onClick={() => setNoteTileModal("demanded")} />
              <Stat label="Approved Collections" value={<MoneyText value={approvedAmount} />} tone="success" onClick={() => setNoteTileModal("approved")} />
              <Stat
                label="Awaiting Review"
                value={<MoneyText value={awaitingReviewAmount} />}
                tone={Number(awaitingReviewAmount) > 0 ? "warning" : undefined}
                hint={Number(awaitingReviewAmount) > 0 ? "Pending verification" : "No pending receipts"}
                onClick={() => setNoteTileModal("awaiting")}
              />
              <Stat
                label="Remaining Balance"
                value={<MoneyText value={balance.toFixed(2)} />}
                tone={balance === 0 ? "success" : "danger"}
                hint={balance === 0 ? "Fully settled" : "Outstanding due"}
                onClick={() => setNoteTileModal("balance")}
              />
            </div>

            {/* Record Payment Form */}
            {canWrite && selectedNote.status !== "paid" && (
              <Card title="Record payment receipt">
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    receipt.mutate(undefined);
                  }}
                >
                  <div className="grid grid-3">
                    <Field
                      label="Amount received (₹)"
                      hint={
                        maxRecordable > 0 ? (
                          <button
                            type="button"
                            style={{
                              border: "none",
                              background: "none",
                              color: "var(--primary)",
                              cursor: "pointer",
                              padding: 0,
                              textDecoration: "underline",
                              fontSize: "11px",
                            }}
                            onClick={() => setReceiptForm({ ...receiptForm, amount: maxRecordable.toFixed(2) })}
                          >
                            Fill remaining balance (₹{maxRecordable.toFixed(2)})
                          </button>
                        ) : (
                          "Unreviewed receipts cover remaining balance"
                        )
                      }
                    >
                      <Input
                        type="number"
                        min="0.01"
                        max={maxRecordable}
                        step="0.01"
                        placeholder="e.g. 500000"
                        value={receiptForm.amount}
                        onChange={(e) => setReceiptForm({ ...receiptForm, amount: e.target.value })}
                        required
                      />
                    </Field>
                    <Field label="Payment method">
                      <Select
                        value={receiptForm.mode}
                        onChange={(e) => setReceiptForm({ ...receiptForm, mode: e.target.value })}
                        options={[
                          { value: "bank_transfer", label: "Bank Transfer (NEFT/RTGS/IMPS)" },
                          { value: "cheque", label: "Cheque" },
                          { value: "upi", label: "UPI" },
                          { value: "cash", label: "Cash" },
                          { value: "other", label: "Other" },
                        ]}
                      />
                    </Field>
                    <Field label="UTR / Instrument reference">
                      <Input
                        placeholder="e.g. UTR192837482"
                        value={receiptForm.reference}
                        onChange={(e) => setReceiptForm({ ...receiptForm, reference: e.target.value })}
                        required
                      />
                    </Field>
                  </div>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button
                      variant="primary"
                      disabled={receipt.isPending || maxRecordable <= 0}
                    >
                      {receipt.isPending ? "Recording…" : "Submit receipt for verification"}
                    </Button>
                  </div>
                </form>
              </Card>
            )}

            {/* Receipts History & Approvals */}
            <Card title="Payment receipt history & verification">
              <Table
                rows={receipts.data}
                empty="No payment receipts submitted for this demand note."
                columns={[
                  {
                    key: "date",
                    header: "Recorded",
                    render: (item) => <DateText value={item.paid_at} time />,
                  },
                  {
                    key: "amount",
                    header: "Amount",
                    render: (item) => <MoneyText value={item.amount} />,
                  },
                  {
                    key: "mode",
                    header: "Method",
                    render: (item) => item.mode.replace(/_/g, " "),
                  },
                  {
                    key: "ref",
                    header: "Reference",
                    render: (item) => <span className="mono">{item.reference}</span>,
                  },
                  {
                    key: "status",
                    header: "Status",
                    render: (item) => <StatusBadge status={item.status} />,
                  },
                  ...(canApprove
                    ? [
                        {
                          key: "decision",
                          header: "Accounting Review",
                          render: (item: NonNullable<typeof receipts.data>[number]) =>
                            item.status === "recorded" ? (
                              <div className="row" style={{ gap: "6px" }}>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={receiptDecision.isPending}
                                  onClick={() => receiptDecision.mutate({ id: item.id, approve: true })}
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={receiptDecision.isPending}
                                  onClick={() => receiptDecision.mutate({ id: item.id, approve: false })}
                                >
                                  Reject
                                </Button>
                              </div>
                            ) : (
                              <span className="muted small">
                                {item.status === "approved" ? "Approved" : "Rejected"}
                              </span>
                            ),
                        },
                      ]
                    : []),
                ]}
              />
            </Card>
          </div>
        </Modal>
      )}
      {noteTileModal && selectedNote && (
        <Modal
          title={
            noteTileModal === "demanded"
              ? "Total demanded breakdown"
              : noteTileModal === "approved"
                ? "Approved collections"
                : noteTileModal === "awaiting"
                  ? "Receipts awaiting review"
                  : "Remaining balance"
          }
          onClose={() => setNoteTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <KV
              items={[
                ["Buyer", selectedNote.buyer_name],
                ["Unit", selectedNote.unit_number],
                ["Principal", <MoneyText value={selectedNote.principal_amount} />],
                ["Tax / GST", <MoneyText value={selectedNote.tax_amount} />],
                ["Total demanded", <MoneyText value={totalDue} />],
                ["Approved collections", <MoneyText value={approvedAmount} />],
                ["Awaiting review", <MoneyText value={awaitingReviewAmount} />],
                ["Remaining balance", <MoneyText value={balance.toFixed(2)} />],
              ]}
            />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setNoteTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
      {billTileModal && (
        <Modal
          title={
            billTileModal === "clp"
              ? "CLP plan allocation"
              : billTileModal === "milestones"
                ? "Construction milestones"
                : billTileModal === "billed"
                  ? "Issued demand notes"
                  : "Settlement status"
          }
          onClose={() => setBillTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {billTileModal === "clp" || billTileModal === "milestones" ? (
              <Table
                rows={milestoneList}
                empty="No milestones defined."
                columns={[
                  { key: "n", header: "Milestone", render: (m) => <strong>{m.name}</strong> },
                  { key: "p", header: "%", render: (m) => `${m.percentage}%` },
                  { key: "c", header: "Status", render: (m) => <Badge tone={m.completed_at ? "success" : "neutral"}>{m.completed_at ? "Completed" : "Pending"}</Badge> },
                ]}
              />
            ) : (
              <Table
                rows={projectNotes}
                empty="No demand notes issued."
                columns={[
                  { key: "b", header: "Buyer", render: (n) => <strong>{n.buyer_name}</strong> },
                  { key: "u", header: "Unit", render: (n) => n.unit_number },
                  { key: "amt", header: "Amount", render: (n) => <MoneyText value={addMoney(n.principal_amount, n.tax_amount)} /> },
                  { key: "st", header: "Status", render: (n) => <StatusBadge status={n.status} /> },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setBillTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
