import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Stat, Table, TextArea } from "../components/ui";
import { api } from "../lib/api";

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function CallReportsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [staffId, setStaffId] = useState("");
  const [days, setDays] = useState("7");
  const [statusFilter, setStatusFilter] = useState("");
  const [uniqueOnly, setUniqueOnly] = useState(false);

  const [logOpen, setLogOpen] = useState(false);
  const [form, setForm] = useState({
    lead_id: "",
    phone: "",
    lead_name: "",
    direction: "outgoing",
    status: "dialed",
    duration_sec: "90",
    notes: "",
  });

  const { data: staff = [] } = useQuery({ queryKey: ["sales", "staff"], queryFn: () => api.sales.staff() });
  const { data: leads = [] } = useQuery({ queryKey: ["sales", "leads"], queryFn: () => api.sales.leads() });
  const { data: report, isLoading } = useQuery({
    queryKey: ["sales", "calls", search, staffId, days, statusFilter, uniqueOnly],
    queryFn: () =>
      api.sales.calls({
        q: search || undefined,
        staff_id: staffId || undefined,
        days: days ? Number(days) : undefined,
        status: statusFilter || undefined,
        unique_only: uniqueOnly,
      }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.sales.createCall({
        lead_id: form.lead_id || null,
        lead_name: form.lead_name.trim() || null,
        phone: form.phone.trim(),
        direction: form.direction as "outgoing" | "incoming",
        status: form.status as "dialed" | "answered" | "not_answered" | "missed",
        duration_sec: Number(form.duration_sec) || 0,
        notes: form.notes.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "calls"] });
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
      setLogOpen(false);
      setForm({ lead_id: "", phone: "", lead_name: "", direction: "outgoing", status: "dialed", duration_sec: "90", notes: "" });
    },
  });

  const summary = report?.summary;
  const logs = report?.logs ?? [];

  function exportCsv() {
    const header = "Lead Name,Phone,Duration(s),Timestamp,Direction,Status,Before Stage,Notes\n";
    const rows = logs.map((l) =>
      [l.lead_name ?? "", l.phone, l.duration_sec, l.occurred_at, l.direction, l.status, l.before_stage ?? "", (l.notes ?? "").replace(/,/g, " ")].join(","),
    );
    const blob = new Blob([header + rows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "call-reports.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="Call Reports"
        subtitle="Track team calling activity, durations, and lead conversion stages"
        actions={<Button variant="primary" onClick={() => setLogOpen(true)}>+ Log Call</Button>}
      />

      <Card>
        <div className="row" style={{ gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ flex: "1 1 240px" }}>
            <Input placeholder="Search lead name, phone, status..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select
            value={staffId}
            placeholder="All Staff"
            onChange={(e) => setStaffId(e.target.value)}
            options={staff.map((s) => ({ value: s.id, label: s.display_name || s.email }))}
          />
          <Select
            value={days}
            onChange={(e) => setDays(e.target.value)}
            options={[
              { value: "7", label: "Last 7 Days" },
              { value: "30", label: "Last 30 Days" },
              { value: "0", label: "All Time" },
            ]}
          />
        </div>
      </Card>

      <div className="grid grid-3">
        <Stat label="Total Conversation Calls" value={summary?.conversation_calls ?? 0} hint="Answered + Dialed calls" />
        <Stat label="Total Call Duration" value={formatDuration(summary?.total_duration_sec ?? 0)} hint="All calls combined" />
        <Stat label="Avg Conversation Duration" value={formatDuration(summary?.avg_duration_sec ?? 0)} hint="Per call average" />
      </div>

      <Card>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <div className="muted" style={{ fontSize: "12px" }}>First Call Time</div>
            <strong>{summary?.first_call_at ? new Date(summary.first_call_at).toLocaleString() : "—"}</strong>
          </div>
          <div>
            <div className="muted" style={{ fontSize: "12px" }}>Last Call Time</div>
            <strong>{summary?.last_call_at ? new Date(summary.last_call_at).toLocaleString() : "—"}</strong>
          </div>
          <div className="row" style={{ gap: "8px", alignItems: "center" }}>
            <Select
              value={statusFilter}
              placeholder="All Calls"
              onChange={(e) => setStatusFilter(e.target.value)}
              options={["dialed", "answered", "not_answered", "missed"]}
            />
            <label className="row" style={{ gap: "6px", fontSize: "13px" }}>
              <input type="checkbox" checked={uniqueOnly} onChange={(e) => setUniqueOnly(e.target.checked)} />
              Unique called numbers
            </label>
            <Button onClick={exportCsv}>Export CSV</Button>
          </div>
        </div>
      </Card>

      <Card title={`Call Logs (${summary?.total_calls ?? 0} calls · ${summary?.unique_numbers ?? 0} unique numbers)`}>
        {isLoading ? (
          <p className="muted">Loading call logs...</p>
        ) : (
          <Table
            columns={[
              { key: "idx", header: "S.No", render: (_r, i) => i + 1 },
              {
                key: "lead",
                header: "Lead Name",
                render: (r) => r.lead_id ? <Link to={`/leads/${r.lead_id}`}><strong>{r.lead_name || r.phone}</strong></Link> : <strong>{r.lead_name || "Unknown"}</strong>,
              },
              { key: "phone", header: "Phone Number", render: (r) => r.phone },
              { key: "dur", header: "Duration", render: (r) => formatDuration(r.duration_sec) },
              { key: "ts", header: "Timestamp", render: (r) => new Date(r.occurred_at).toLocaleString() },
              { key: "dir", header: "Direction", render: (r) => <Badge>{r.direction === "outgoing" ? "↗ Outgoing" : "↙ Incoming"}</Badge> },
              {
                key: "status",
                header: "Status",
                render: (r) => <Badge tone={r.status === "answered" || r.status === "dialed" ? "success" : "neutral"}>{r.status}</Badge>,
              },
              { key: "before", header: "Before Call", render: (r) => r.before_stage ? <Badge tone="info">{r.before_stage}</Badge> : "—" },
              { key: "staff", header: "Staff", render: (r) => r.staff_name || "—" },
            ]}
            rows={logs}
            empty="No call logs recorded yet."
          />
        )}
      </Card>

      {logOpen && (
        <Modal title="Log Call" onClose={() => setLogOpen(false)}>
          <div className="stack" style={{ gap: "12px" }}>
            <Field label="Link to Lead (optional)">
              <Select
                value={form.lead_id}
                placeholder="Select lead..."
                onChange={(e) => {
                  const chosen = leads.find((l) => l.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    lead_id: e.target.value,
                    phone: chosen?.phone ?? f.phone,
                    lead_name: chosen?.name ?? f.lead_name,
                  }));
                }}
                options={leads.map((l) => ({ value: l.id, label: `${l.name} (${l.phone || "no phone"})` }))}
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Phone Number *">
                <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="+919876543210" />
              </Field>
              <Field label="Lead / Contact Name">
                <Input value={form.lead_name} onChange={(e) => setForm((f) => ({ ...f, lead_name: e.target.value }))} />
              </Field>
              <Field label="Direction">
                <Select value={form.direction} onChange={(e) => setForm((f) => ({ ...f, direction: e.target.value }))} options={["outgoing", "incoming"]} />
              </Field>
              <Field label="Status">
                <Select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} options={["dialed", "answered", "not_answered", "missed"]} />
              </Field>
            </div>
            <Field label="Duration (seconds)">
              <Input type="number" value={form.duration_sec} onChange={(e) => setForm((f) => ({ ...f, duration_sec: e.target.value }))} />
            </Field>
            <Field label="Notes">
              <TextArea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </Field>
            <Button variant="primary" disabled={!form.phone.trim() || createMut.isPending} onClick={() => createMut.mutate()}>
              {createMut.isPending ? "Saving..." : "Save Call Log"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
