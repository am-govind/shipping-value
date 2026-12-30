import { type IntegrationItem } from "@landcrm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table } from "../components/ui";
import { api } from "../lib/api";

const PROVIDER_BADGE: Record<string, string> = {
  meta_ads: "#2563eb",
  whatsapp: "#16a34a",
  housing: "#9333ea",
  "99acres": "#0284c7",
  magicbricks: "#dc2626",
  addressbox: "#d97706",
  olx: "#0f766e",
};

export function IntegrationsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<IntegrationItem | null>(null);
  const [modalTab, setModalTab] = useState<"setup" | "logs">("setup");
  const [creds, setCreds] = useState<Record<string, string>>({});
  const [branchId, setBranchId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api.integrations.list(),
  });
  const { data: branches = [] } = useQuery({ queryKey: ["branches"], queryFn: () => api.branches.list() });
  const { data: projects = [] } = useQuery({ queryKey: ["sales", "projects"], queryFn: () => api.sales.projects() });
  const { data: staff = [] } = useQuery({ queryKey: ["sales", "staff"], queryFn: () => api.sales.staff() });

  const logsQ = useQuery({
    queryKey: ["integrations", "logs", selected?.provider],
    queryFn: () => api.integrations.logs(selected!.provider),
    enabled: Boolean(selected && modalTab === "logs"),
  });

  const saveMut = useMutation({
    mutationFn: () =>
      api.integrations.update(selected!.provider, {
        is_active: isActive,
        credentials: creds,
        default_branch_id: branchId || null,
        default_project_id: projectId || null,
        default_assignee_id: assigneeId || null,
      }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["integrations"] });
      setSelected(updated);
      setCreds({});
    },
  });

  const regenMut = useMutation({
    mutationFn: () => api.integrations.update(selected!.provider, { regenerate_secret: true }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["integrations"] });
      setSelected(updated);
    },
  });

  const testMut = useMutation({
    mutationFn: () => api.integrations.test(selected!.provider),
    onSuccess: (res) => {
      setTestNotice(res.message);
      qc.invalidateQueries({ queryKey: ["integrations"] });
      qc.invalidateQueries({ queryKey: ["integrations", "logs", selected?.provider] });
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
    },
  });

  const openConfigure = (item: IntegrationItem) => {
    if (item.provider === "whatsapp") {
      navigate("/whatsapp/profile");
      return;
    }
    setSelected(item);
    setModalTab("setup");
    setCreds({});
    setBranchId(item.default_branch_id ?? "");
    setProjectId(item.default_project_id ?? "");
    setAssigneeId(item.default_assignee_id ?? "");
    setIsActive(item.is_active);
    setTestNotice(null);
  };

  return (
    <div className="stack" style={{ gap: "18px" }}>
      <PageHeader
        title="Integrations"
        subtitle="Connect Meta Lead Ads, WhatsApp Business, and property portals directly into your Leads pipeline."
      />

      {isLoading ? (
        <p className="muted">Loading integrations...</p>
      ) : (
        <div className="grid grid-3" style={{ gap: "16px", alignItems: "stretch" }}>
          {items.map((item) => {
            const color = PROVIDER_BADGE[item.provider] ?? "var(--primary)";
            const shortName = item.provider === "meta_ads" ? "Meta Lead Ads" : item.name;
            return (
              <div
                key={item.provider}
                className="card"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  height: "100%",
                  padding: "18px",
                }}
              >
                <div className="stack" style={{ gap: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                    <div style={{ display: "flex", gap: "10px", alignItems: "center", minWidth: 0, flex: 1 }}>
                      <span
                        style={{
                          width: "34px",
                          height: "34px",
                          borderRadius: "8px",
                          background: `${color}15`,
                          border: `1px solid ${color}35`,
                          color,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: 700,
                          fontSize: "12px",
                          flexShrink: 0,
                        }}
                      >
                        {shortName.slice(0, 2).toUpperCase()}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: "14px", display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {shortName}
                        </strong>
                        <span className="muted" style={{ fontSize: "11px" }}>{item.category} · {item.method}</span>
                      </div>
                    </div>
                    <span style={{ flexShrink: 0 }}>
                      <Badge tone={item.status === "connected" ? "success" : item.status === "error" ? "danger" : "neutral"}>
                        {item.status}
                      </Badge>
                    </span>
                  </div>

                  <p className="muted" style={{ fontSize: "12.5px", margin: 0, lineHeight: 1.5 }}>
                    {item.description}
                  </p>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "10px",
                    marginTop: "16px",
                    paddingTop: "12px",
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <div className="muted" style={{ fontSize: "12px" }}>
                    <strong style={{ color: "var(--text)" }}>{item.leads_captured}</strong> leads
                    {" · "}
                    {item.last_synced_at ? new Date(item.last_synced_at).toLocaleDateString() : "Not synced"}
                  </div>
                  <Button size="sm" variant="primary" onClick={() => openConfigure(item)}>
                    {item.provider === "whatsapp" ? "Manage" : "Configure"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selected && (
        <Modal title={selected.name} onClose={() => setSelected(null)} wide>
          <div className="stack" style={{ gap: "14px" }}>
            <div className="row" style={{ gap: "8px", borderBottom: "1px solid var(--border)", paddingBottom: "10px" }}>
              <Button size="sm" variant={modalTab === "setup" ? "primary" : "ghost"} onClick={() => setModalTab("setup")}>
                Setup &amp; Routing
              </Button>
              <Button size="sm" variant={modalTab === "logs" ? "primary" : "ghost"} onClick={() => setModalTab("logs")}>
                Test &amp; Sync Logs
              </Button>
            </div>

            {modalTab === "setup" ? (
              <div className="stack" style={{ gap: "14px" }}>
                <div style={{ padding: "12px", borderRadius: "10px", background: "var(--surface-subtle)", border: "1px solid var(--border)" }} className="stack">
                  <strong style={{ fontSize: "12px" }}>Webhook Ingestion Endpoint</strong>
                  <Field label="Webhook URL (paste into portal / Meta App)">
                    <Input readOnly value={selected.webhook_url} onClick={(e) => e.currentTarget.select()} />
                  </Field>
                  <div className="row" style={{ gap: "8px", alignItems: "flex-end" }}>
                    <div style={{ flex: 1 }}>
                      <Field label={selected.provider === "meta_ads" ? "Webhook Verify Token" : "X-Webhook-Secret Header"}>
                        <Input readOnly value={selected.webhook_secret} onClick={(e) => e.currentTarget.select()} />
                      </Field>
                    </div>
                    <Button size="sm" onClick={() => regenMut.mutate()} disabled={regenMut.isPending}>
                      Regenerate
                    </Button>
                  </div>
                </div>

                {selected.credential_fields.length > 0 && (
                  <div className="grid grid-2" style={{ gap: "10px" }}>
                    {selected.credential_fields.map((cf) => (
                      <Field key={cf.key} label={`${cf.label}${selected.has_credentials ? " (leave blank to keep)" : ""}`}>
                        <Input
                          type={cf.type}
                          placeholder={cf.placeholder}
                          value={creds[cf.key] ?? ""}
                          onChange={(e) => setCreds((prev) => ({ ...prev, [cf.key]: e.target.value }))}
                        />
                      </Field>
                    ))}
                  </div>
                )}

                <div className="grid grid-3" style={{ gap: "10px" }}>
                  <Field label="Default Branch">
                    <Select
                      value={branchId}
                      placeholder="No default branch"
                      onChange={(e) => setBranchId(e.target.value)}
                      options={branches.map((b) => ({ value: b.id, label: b.name }))}
                    />
                  </Field>
                  <Field label="Default Project">
                    <Select
                      value={projectId}
                      placeholder="No default project"
                      onChange={(e) => setProjectId(e.target.value)}
                      options={projects.map((p) => ({ value: p.id, label: p.name }))}
                    />
                  </Field>
                  <Field label="Auto-Assign Staff">
                    <Select
                      value={assigneeId}
                      placeholder="Unassigned"
                      onChange={(e) => setAssigneeId(e.target.value)}
                      options={staff.map((s) => ({ value: s.id, label: s.display_name || s.email }))}
                    />
                  </Field>
                </div>

                <label className="row" style={{ gap: "8px", alignItems: "center", fontSize: "13px" }}>
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                  Enable inbound lead capture for {selected.name}
                </label>

                <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
                  <Button onClick={() => setSelected(null)}>Close</Button>
                  <Button variant="primary" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
                    {saveMut.isPending ? "Saving..." : "Save Integration"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="stack" style={{ gap: "12px" }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span className="muted" style={{ fontSize: "12px" }}>
                    Send a simulated lead through {selected.name} to verify routing and deduplication.
                  </span>
                  <Button size="sm" variant="primary" onClick={() => testMut.mutate()} disabled={testMut.isPending}>
                    {testMut.isPending ? "Testing..." : "Send Test Lead"}
                  </Button>
                </div>
                {testNotice && (
                  <div style={{ padding: "8px 12px", borderRadius: "8px", background: "var(--primary-soft)", border: "1px solid var(--primary-border)", fontSize: "12px" }}>
                    {testNotice}
                  </div>
                )}
                <Table
                  columns={[
                    { key: "time", header: "Time", render: (l) => new Date(l.created_at).toLocaleString() },
                    { key: "dir", header: "Direction", render: (l) => l.direction },
                    { key: "status", header: "Status", render: (l) => <Badge tone={l.status === "success" ? "success" : l.status === "duplicate" ? "warning" : "danger"}>{l.status}</Badge> },
                    { key: "preview", header: "Payload / Error", render: (l) => <span className="muted" style={{ fontSize: "12px" }}>{l.error || l.payload_preview || "—"}</span> },
                  ]}
                  rows={logsQ.data ?? []}
                  empty="No webhook or test logs yet."
                />
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
