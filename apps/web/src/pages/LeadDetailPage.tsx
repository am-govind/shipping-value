import { formatLeadStage, LEAD_STAGES } from "@landcrm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { Badge, Button, Card, Field, Input, Modal, Select, Table } from "../components/ui";
import { LeadActionPanel } from "../features/leads/LeadActionPanel";
import { api } from "../lib/api";

const ALL_PIN_FIELDS = [
  { key: "stage", label: "Stage" },
  { key: "budget", label: "Budget" },
  { key: "project", label: "Project" },
  { key: "city", label: "City" },
  { key: "bhk_config", label: "BHK / Configuration" },
  { key: "property_type", label: "Property Type" },
];

export function LeadDetailPage() {
  const { leadId } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [tab, setTab] = useState<"remarks" | "requirements" | "projects" | "journey">("remarks");
  const [remarkSearch, setRemarkSearch] = useState("");
  const [remarkModal, setRemarkModal] = useState(false);
  const [pinModal, setPinModal] = useState(false);

  const [reqForm, setReqForm] = useState({
    tags: [] as string[],
    tagInput: "",
    listing_type: "",
    construction_status: "",
    property_type: "",
    bhk_config: "",
    budget: "",
    city: "",
  });

  const { data: lead, isLoading } = useQuery({
    queryKey: ["sales", "lead", leadId],
    queryFn: () => api.sales.lead(leadId!),
    enabled: Boolean(leadId),
  });
  const { data: activities = [] } = useQuery({
    queryKey: ["sales", "lead-activities", leadId],
    queryFn: () => api.sales.leadActivities(leadId!),
    enabled: Boolean(leadId),
  });
  const { data: staff = [] } = useQuery({ queryKey: ["sales", "staff"], queryFn: () => api.sales.staff() });
  const { data: projects = [] } = useQuery({ queryKey: ["sales", "projects"], queryFn: () => api.sales.projects() });

  useEffect(() => {
    if (lead) {
      setReqForm({
        tags: lead.tags ?? [],
        tagInput: "",
        listing_type: lead.listing_type ?? "",
        construction_status: lead.construction_status ?? "",
        property_type: lead.property_type ?? "",
        bhk_config: lead.bhk_config ?? "",
        budget: lead.budget ?? "",
        city: lead.city ?? "",
      });
    }
  }, [lead]);

  const patchMut = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.sales.updateLead(leadId!, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales", "lead", leadId] });
      qc.invalidateQueries({ queryKey: ["sales", "leads"] });
      qc.invalidateQueries({ queryKey: ["sales", "lead-activities", leadId] });
    },
  });

  if (isLoading || !lead) {
    return <Card><p className="muted">Loading lead...</p></Card>;
  }

  const pinned = lead.pinned_fields ?? ["stage", "budget", "project", "city"];
  const projectName = projects.find((p) => p.id === lead.project_id)?.name ?? "None";
  const filteredActivities = activities.filter((a) =>
    !remarkSearch.trim() || a.summary.toLowerCase().includes(remarkSearch.trim().toLowerCase()),
  );

  const matchingProjects = projects.map((p) => {
    let score = 50;
    if (lead.project_id && p.id === lead.project_id) score += 40;
    if (lead.property_type && p.project_type.toLowerCase() === lead.property_type.toLowerCase()) score += 10;
    return { ...p, match: Math.min(100, score) };
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* Clean, spacious header */}
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
        <div className="row" style={{ gap: "14px", alignItems: "center" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "50%",
              background: "var(--primary-soft)",
              border: "1px solid var(--primary-border)",
              color: "var(--primary)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 700,
              fontSize: "15px",
              flexShrink: 0,
            }}
          >
            {lead.name
              .split(" ")
              .filter(Boolean)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase())
              .join("") || "L"}
          </div>
          <div className="stack" style={{ gap: "4px" }}>
            <div className="row" style={{ gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, letterSpacing: "-0.02em" }}>{lead.name}</h1>
              <Badge tone="info">
                {formatLeadStage(lead.status)}
              </Badge>
            </div>
            <div className="row muted" style={{ fontSize: "13px", gap: "10px", flexWrap: "wrap" }}>
              {lead.phone ? (
                <a href={`tel:${lead.phone}`} style={{ color: "inherit", textDecoration: "none" }}>
                  {lead.phone}
                </a>
              ) : (
                <span>No phone</span>
              )}
              <span>·</span>
              {lead.email ? (
                <a href={`mailto:${lead.email}`} style={{ color: "inherit", textDecoration: "none" }}>
                  {lead.email}
                </a>
              ) : (
                <span>No email</span>
              )}
            </div>
          </div>
        </div>

        <div className="row" style={{ gap: "8px", alignItems: "center", flexShrink: 0 }}>
          <Button size="sm" onClick={() => navigate("/leads")}>← Back</Button>
          {lead.phone && (
            <Button
              size="sm"
              onClick={async () => {
                await api.whatsapp.startConversation({ phone: lead.phone!, contact_name: lead.name, lead_id: lead.id });
                navigate("/whatsapp/chat");
              }}
            >
              WhatsApp
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => setRemarkModal(true)}>+ Add Remark</Button>
        </div>
      </div>

      {/* 2-Column Workspace: Left Overview Sidebar + Right Main Tabs */}
      <div style={{ display: "grid", gridTemplateColumns: "300px minmax(0, 1fr)", gap: "20px", alignItems: "start" }}>
        {/* Left Sidebar: Lead Overview */}
        <Card
          title="Lead Overview"
          actions={
            <Button size="sm" variant="ghost" onClick={() => setPinModal(true)}>
              Edit fields
            </Button>
          }
        >
          <div className="stack" style={{ gap: "14px" }}>
            {pinned.includes("stage") && (
              <Field label="Stage">
                <Select
                  value={lead.status}
                  onChange={(e) => patchMut.mutate({ status: e.target.value })}
                  options={LEAD_STAGES.map((s) => ({ value: s.key, label: s.label }))}
                />
              </Field>
            )}

            <Field label="Priority">
              <Select
                value={lead.priority ?? "low"}
                onChange={(e) => patchMut.mutate({ priority: e.target.value })}
                options={[
                  { value: "low", label: "Low" },
                  { value: "medium", label: "Medium" },
                  { value: "high", label: "High" },
                ]}
              />
            </Field>

            <Field label="Primary Staff">
              <Select
                value={lead.assigned_to_id ?? ""}
                placeholder="Unassigned"
                onChange={(e) => patchMut.mutate({ assigned_to_id: e.target.value || null })}
                options={staff.map((s) => ({ value: s.id, label: s.display_name || s.email }))}
              />
            </Field>

            <Field label="Secondary Staff">
              <Select
                value={lead.secondary_staff_id ?? ""}
                placeholder="Unassigned"
                onChange={(e) => patchMut.mutate({ secondary_staff_id: e.target.value || null })}
                options={staff.map((s) => ({ value: s.id, label: s.display_name || s.email }))}
              />
            </Field>

            <div style={{ borderTop: "1px solid var(--border)", paddingTop: "12px" }} className="stack">
              <div className="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
                <span className="muted">Source</span>
                <span>{lead.source}</span>
              </div>
              <div className="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
                <span className="muted">Primary Source</span>
                <span>{lead.primary_source ?? "manual"}</span>
              </div>
              {pinned.includes("budget") && (
                <div className="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
                  <span className="muted">Budget</span>
                  <span>{lead.budget || "—"}</span>
                </div>
              )}
              {pinned.includes("project") && (
                <div className="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
                  <span className="muted">Project</span>
                  <span>{projectName}</span>
                </div>
              )}
              {pinned.includes("city") && (
                <div className="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
                  <span className="muted">City</span>
                  <span>{lead.city || "—"}</span>
                </div>
              )}
              {pinned.includes("bhk_config") && (
                <div className="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
                  <span className="muted">BHK</span>
                  <span>{lead.bhk_config || "—"}</span>
                </div>
              )}
              {pinned.includes("property_type") && (
                <div className="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
                  <span className="muted">Property Type</span>
                  <span>{lead.property_type || "—"}</span>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* Right Workspace: Tabs + Content */}
        <div className="stack" style={{ gap: "16px", minWidth: 0 }}>
          <div className="row" style={{ gap: "8px", borderBottom: "1px solid var(--border)", paddingBottom: "10px" }}>
            <Button size="sm" variant={tab === "remarks" ? "primary" : "ghost"} onClick={() => setTab("remarks")}>Remarks ({activities.length})</Button>
            <Button size="sm" variant={tab === "requirements" ? "primary" : "ghost"} onClick={() => setTab("requirements")}>Requirements</Button>
            <Button size="sm" variant={tab === "projects" ? "primary" : "ghost"} onClick={() => setTab("projects")}>Matching Projects ({matchingProjects.length})</Button>
            <Button size="sm" variant={tab === "journey" ? "primary" : "ghost"} onClick={() => setTab("journey")}>Lead Journey</Button>
          </div>

          {tab === "remarks" && (
            <Card
              title="Remarks & Activity Log"
              actions={
                <Input
                  placeholder="Search remarks..."
                  value={remarkSearch}
                  onChange={(e) => setRemarkSearch(e.target.value)}
                  style={{ width: "240px" }}
                />
              }
            >
              <div className="stack" style={{ gap: "12px" }}>
            <Table
              columns={[
                { key: "date", header: "Create Date", render: (a) => new Date(a.occurred_at).toLocaleString() },
                { key: "by", header: "Created By", render: (a) => a.created_by_name || "System" },
                { key: "type", header: "Remark Status", render: (a) => <Badge tone="info">{a.activity_type}</Badge> },
                { key: "sched", header: "Scheduled", render: (a) => a.next_follow_up_at ? new Date(a.next_follow_up_at).toLocaleString() : "—" },
                { key: "sum", header: "Summary", render: (a) => a.summary },
                { key: "stage", header: "Stage After", render: (a) => a.status_after || "—" },
              ]}
              rows={filteredActivities}
              empty="No remarks logged yet."
            />
          </div>
        </Card>
      )}

      {tab === "requirements" && (
        <Card
          title="Buyer Requirements"
          actions={
            <Button
              variant="primary"
              disabled={patchMut.isPending}
              onClick={() =>
                patchMut.mutate({
                  tags: reqForm.tags,
                  listing_type: reqForm.listing_type || null,
                  construction_status: reqForm.construction_status || null,
                  property_type: reqForm.property_type || null,
                  bhk_config: reqForm.bhk_config || null,
                  budget: reqForm.budget || null,
                  city: reqForm.city || null,
                })
              }
            >
              {patchMut.isPending ? "Saving..." : "Save Changes"}
            </Button>
          }
        >
          <div className="stack" style={{ gap: "14px" }}>
            <div>
              <div className="field-label" style={{ marginBottom: "6px" }}>Tags</div>
              <div className="row" style={{ gap: "6px", flexWrap: "wrap", marginBottom: "8px" }}>
                {reqForm.tags.map((t) => (
                  <Badge key={t} tone="info">
                    {t}{" "}
                    <button
                      type="button"
                      onClick={() => setReqForm((r) => ({ ...r, tags: r.tags.filter((x) => x !== t) }))}
                      style={{ border: "none", background: "none", cursor: "pointer", marginLeft: "4px" }}
                    >
                      ×
                    </button>
                  </Badge>
                ))}
              </div>
              <div className="row" style={{ gap: "8px" }}>
                <Input
                  placeholder="Add tag and click Add..."
                  value={reqForm.tagInput}
                  onChange={(e) => setReqForm((r) => ({ ...r, tagInput: e.target.value }))}
                />
                <Button
                  onClick={() => {
                    const t = reqForm.tagInput.trim();
                    if (t && !reqForm.tags.includes(t)) {
                      setReqForm((r) => ({ ...r, tags: [...r.tags, t], tagInput: "" }));
                    }
                  }}
                >
                  Add Tag
                </Button>
              </div>
            </div>

            <div className="grid grid-2">
              <Field label="Listing Type">
                <Select value={reqForm.listing_type} placeholder="Select..." onChange={(e) => setReqForm((r) => ({ ...r, listing_type: e.target.value }))} options={["buy", "rent"]} />
              </Field>
              <Field label="Construction Status">
                <Select value={reqForm.construction_status} placeholder="Select..." onChange={(e) => setReqForm((r) => ({ ...r, construction_status: e.target.value }))} options={["under_construction", "ready_to_move"]} />
              </Field>
              <Field label="Property Type">
                <Select value={reqForm.property_type} placeholder="Select..." onChange={(e) => setReqForm((r) => ({ ...r, property_type: e.target.value }))} options={["residential", "commercial", "plot", "villa"]} />
              </Field>
              <Field label="BHK / Configuration">
                <Select value={reqForm.bhk_config} placeholder="Select..." onChange={(e) => setReqForm((r) => ({ ...r, bhk_config: e.target.value }))} options={["1 BHK", "2 BHK", "3 BHK", "4+ BHK", "Plot"]} />
              </Field>
              <Field label="Budget">
                <Input value={reqForm.budget} onChange={(e) => setReqForm((r) => ({ ...r, budget: e.target.value }))} placeholder="₹80L - 1.2 Cr" />
              </Field>
              <Field label="Preferred City">
                <Input value={reqForm.city} onChange={(e) => setReqForm((r) => ({ ...r, city: e.target.value }))} placeholder="Bengaluru" />
              </Field>
            </div>
          </div>
        </Card>
      )}

      {tab === "projects" && (
        <Card title="Matching Projects">
          <Table
            columns={[
              { key: "idx", header: "#", render: (_p, i) => i + 1 },
              { key: "name", header: "Project", render: (p) => <strong>{p.name}</strong> },
              { key: "loc", header: "Location", render: (p) => p.address || "—" },
              { key: "type", header: "Type", render: (p) => <Badge tone="info">{p.project_type}</Badge> },
              { key: "status", header: "Status", render: (p) => p.status },
              { key: "match", header: "Match", render: (p) => <Badge tone="success">{p.match}%</Badge> },
            ]}
            rows={matchingProjects}
            empty="No projects available."
          />
        </Card>
      )}

      {tab === "journey" && (
        <Card title="Lead Journey">
          <div className="stack" style={{ gap: "10px" }}>
            {activities.map((a) => (
              <div key={a.id} style={{ padding: "10px", border: "1px solid var(--border)", borderLeft: "3px solid var(--primary)", background: "var(--surface-subtle)", color: "var(--text)", borderRadius: "6px" }}>
                <div className="row" style={{ justifyContent: "space-between", fontSize: "12px" }}>
                  <strong>{a.activity_type.toUpperCase()}</strong>
                  <span className="muted">{new Date(a.occurred_at).toLocaleString()}</span>
                </div>
                <div style={{ fontSize: "13px", marginTop: "4px" }}>{a.summary}</div>
              </div>
            ))}
            {activities.length === 0 && <p className="muted">No journey events yet.</p>}
          </div>
        </Card>
      )}
        </div>
      </div>

      {remarkModal && <LeadActionPanel lead={lead} initialMode="remark" onClose={() => setRemarkModal(false)} />}

      {pinModal && (
        <Modal title="Pin fields to Lead Header" onClose={() => setPinModal(false)}>
          <div className="stack" style={{ gap: "10px" }}>
            {ALL_PIN_FIELDS.map((pf) => (
              <label key={pf.key} className="row" style={{ gap: "8px", alignItems: "center", fontSize: "14px" }}>
                <input
                  type="checkbox"
                  checked={pinned.includes(pf.key)}
                  onChange={(e) => {
                    const next = e.target.checked ? [...pinned, pf.key] : pinned.filter((x) => x !== pf.key);
                    patchMut.mutate({ pinned_fields: next });
                  }}
                />
                <span>{pf.label}</span>
              </label>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
