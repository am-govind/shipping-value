import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, Input, PageHeader, Table } from "../../components/ui";
import { api } from "../../lib/api";

const TABS = [
  { key: "", label: "All" },
  { key: "incoming", label: "Incoming" },
  { key: "lead_added", label: "Lead added" },
  { key: "reminder", label: "Reminder" },
  { key: "stage_nurture", label: "Stage nurture" },
];

export function AutomationsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState("");
  const [q, setQ] = useState("");

  const { data: flows = [], isLoading } = useQuery({
    queryKey: ["whatsapp", "flows", tab, q],
    queryFn: () => api.whatsapp.flows({ category: tab || undefined, q: q || undefined }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.whatsapp.createFlow({
        name: "New WhatsApp Chatflow",
        category: (tab || "incoming") as "incoming" | "lead_added" | "reminder" | "stage_nurture",
        trigger_type: "keyword_or_any",
        nodes: [
          {
            id: "node_1",
            type: "send_message",
            position: { x: 80, y: 120 },
            data: { label: "Send Message", text: "Hello! Welcome to LandForge CRM. How can we help you today?" },
          },
        ],
        edges: [],
      }),
    onSuccess: (flow) => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "flows"] });
      navigate(`/whatsapp/automations/${flow.id}`);
    },
  });

  const toggleMut = useMutation({
    mutationFn: (vars: { id: string; patch: Record<string, unknown> }) => api.whatsapp.updateFlow(vars.id, vars.patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["whatsapp", "flows"] }),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => api.whatsapp.deleteFlow(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["whatsapp", "flows"] }),
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="Automations"
        subtitle={`Your chatflows (${flows.length})`}
        actions={
          <div className="row" style={{ gap: "8px" }}>
            <Link to="/whatsapp/templates" className="btn">Browse templates</Link>
            <Button variant="primary" onClick={() => createMut.mutate()} disabled={createMut.isPending}>
              + Create automation
            </Button>
          </div>
        }
      />

      <Card>
        <div className="stack" style={{ gap: "12px" }}>
          <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
            {TABS.map((t) => (
              <Button key={t.key || "all"} variant={tab === t.key ? "primary" : "default"} onClick={() => setTab(t.key)}>
                {t.label}
              </Button>
            ))}
          </div>
          <Input placeholder="Search chatflows..." value={q} onChange={(e) => setQ(e.target.value)} />

          {isLoading ? (
            <p className="muted">Loading automations...</p>
          ) : (
            <Table
              columns={[
                {
                  key: "name",
                  header: "Chatflow Name",
                  render: (f) => (
                    <div className="stack" style={{ gap: "4px" }}>
                      <Badge tone="info">{f.category.replace("_", " ")}</Badge>
                      <Link to={`/whatsapp/automations/${f.id}`}><strong>{f.name}</strong></Link>
                      {f.description && <span className="muted" style={{ fontSize: "12px" }}>{f.description}</span>}
                    </div>
                  ),
                },
                {
                  key: "trigger",
                  header: "When It Runs",
                  render: (f) => (
                    <span style={{ fontSize: "12px" }}>
                      {f.trigger_type === "stage_enter" ? `Lead enters stage: ${String(f.trigger_config?.stage ?? "Any")}` : f.trigger_type}
                    </span>
                  ),
                },
                {
                  key: "runs",
                  header: "Runs",
                  render: (f) => (
                    <div className="row" style={{ gap: "4px" }}>
                      <Button
                        size="sm"
                        variant={f.run_mode === "every_time" ? "primary" : "default"}
                        onClick={() => toggleMut.mutate({ id: f.id, patch: { run_mode: "every_time" } })}
                      >
                        Every time
                      </Button>
                      <Button
                        size="sm"
                        variant={f.run_mode === "once" ? "primary" : "default"}
                        onClick={() => toggleMut.mutate({ id: f.id, patch: { run_mode: "once" } })}
                      >
                        Once
                      </Button>
                    </div>
                  ),
                },
                {
                  key: "analytics",
                  header: "Analytics",
                  render: (f) => (
                    <div className="stack" style={{ fontSize: "12px" }}>
                      <span><strong>{f.entered_count}</strong> entered</span>
                      <span><strong>{f.sent_count}</strong> sent</span>
                    </div>
                  ),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (f) => (
                    <Button
                      size="sm"
                      variant={f.is_active ? "primary" : "default"}
                      onClick={() => toggleMut.mutate({ id: f.id, patch: { is_active: !f.is_active } })}
                    >
                      {f.is_active ? "On" : "Off"}
                    </Button>
                  ),
                },
                {
                  key: "actions",
                  header: "Actions",
                  render: (f) => (
                    <div className="row" style={{ gap: "6px" }}>
                      <Link to={`/whatsapp/automations/${f.id}`} className="btn btn-sm">Edit</Link>
                      <Button size="sm" onClick={() => delMut.mutate(f.id)}>Delete</Button>
                    </div>
                  ),
                },
              ]}
              rows={flows}
              empty="No automation chatflows yet. Click '+ Create automation' to build one."
            />
          )}
        </div>
      </Card>
    </div>
  );
}
