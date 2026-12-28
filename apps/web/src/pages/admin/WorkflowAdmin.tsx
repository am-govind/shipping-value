import { LAND_TYPES, P, type WorkflowActivation, type WorkflowTemplate } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Badge, Button, Card, DateText, Field, Input, Modal, Select, Stat, StatusBadge, Table, TextArea, useAction } from "../../components/ui";
import { api } from "../../lib/api";
import { useMe } from "../../lib/auth";

function LandTypePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="row">
      {LAND_TYPES.map((t) => (
        <label key={t} className="row small">
          <input type="checkbox" checked={value.includes(t)} onChange={(e) => onChange(e.target.checked ? [...value, t] : value.filter((x) => x !== t))} />
          {t.replace(/_/g, " ")}
        </label>
      ))}
    </div>
  );
}

export function WorkflowAdmin() {
  const me = useMe();
  const templates = useQuery({ queryKey: ["workflow-templates"], queryFn: api.workflows.templates });
  const activations = useQuery({ queryKey: ["workflow-activations"], queryFn: api.workflows.activations });
  const [activating, setActivating] = useState(false);
  const [configuring, setConfiguring] = useState<WorkflowActivation | null>(null);
  const [tileModal, setTileModal] = useState<"active" | "versions" | "stages" | null>(null);
  const inv = [["workflow-activations"], ["pipeline"]];
  const toggle = useAction((a: WorkflowActivation) => api.workflows.updateActivation(a.id, { is_active: !a.is_active }), { invalidate: inv });
  const makeDefault = useAction((a: WorkflowActivation) => api.workflows.updateActivation(a.id, { is_default: true }), { invalidate: inv });
  const tName = (id: string) => templates.data?.find((t) => t.id === id)?.name ?? "Workflow";

  const actList = activations.data ?? [];
  const tplList = templates.data ?? [];
  const activeCount = actList.filter((a) => a.is_active).length;
  const defaultAct = actList.find((a) => a.is_default && a.is_active) ?? actList.find((a) => a.is_active);
  const publishedVersions = tplList.reduce((sum, t) => sum + t.versions.filter((v) => v.status === "published").length, 0);

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <div className="grid grid-3">
        <Stat label="Active Workflows" value={activeCount} tone={activeCount > 0 ? "success" : "warning"} hint={defaultAct ? `Default: ${tName(defaultAct.template_version.template_id)} v${defaultAct.template_version.version}` : "No default set"} onClick={() => setTileModal("active")} />
        <Stat label="Published Versions" value={publishedVersions} tone="info" hint={`Across ${tplList.length} template(s)`} onClick={() => setTileModal("versions")} />
        <Stat label="Default Stage Count" value={defaultAct?.template_version.stages.length ?? 0} hint="Stages in default pipeline" onClick={() => setTileModal("stages")} />
      </div>

      <Card title="Active workflows" actions={<Button variant="primary" onClick={() => setActivating(true)}>+ Activate workflow</Button>}>
        <p className="section-lead">
          Workflows are published centrally and versioned. You can rename stages, change SLA targets, and hide optional checklist items. Existing deals stay on the version they started with.
        </p>
        <Table
          rows={activations.isLoading ? undefined : actList}
          empty="No workflow activated. Deals cannot be started until one is."
          columns={[
            {
              key: "n",
              header: "Workflow",
              render: (a) => (
                <div className="stack" style={{ gap: 6 }}>
                  <span className="row" style={{ gap: 8 }}>
                    <strong>{tName(a.template_version.template_id)} v{a.template_version.version}</strong>
                    {a.is_default && <Badge tone="info">default</Badge>}
                  </span>
                  <div style={{ display: "flex", height: 5, width: 180, borderRadius: 999, overflow: "hidden", gap: 1, background: "var(--muted-bg)" }}>
                    {a.template_version.stages.map((st) => (
                      <div key={st.key} title={st.name} style={{ flex: 1, background: st.color ?? "var(--primary)" }} />
                    ))}
                  </div>
                </div>
              ),
            },
            { key: "l", header: "Land types", render: (a) => (a.land_types.length ? a.land_types.map((lt) => lt.replace(/_/g, " ")).join(", ") : "All land types") },
            { key: "s", header: "Stages", render: (a) => <Badge tone="neutral">{a.template_version.stages.length} stages</Badge> },
            { key: "st", header: "Status", render: (a) => (a.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>) },
            {
              key: "x",
              header: "",
              align: "right",
              render: (a) => (
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <Button size="sm" onClick={() => setConfiguring(a)}>Configure</Button>
                  {!a.is_default && a.is_active && <Button size="sm" onClick={() => makeDefault.mutate(a)}>Make default</Button>}
                  <Button size="sm" variant={a.is_active ? "danger" : "default"} onClick={() => toggle.mutate(a)}>{a.is_active ? "Deactivate" : "Reactivate"}</Button>
                </div>
              ),
            },
          ]}
        />
      </Card>
      {(me.is_system_admin || (me.permissions.includes(P.WORKFLOW_CONFIGURE) && me.features?.custom_workflows !== false)) && (
        <TemplateAuthoring templates={tplList} isSystemAdmin={me.is_system_admin} tenantId={me.tenant_id} />
      )}
      {activating && <ActivateDialog templates={tplList} onClose={() => setActivating(false)} />}
      {configuring && <ConfigureDialog activation={configuring} onClose={() => setConfiguring(null)} />}
      {tileModal && (
        <Modal
          title={
            tileModal === "active"
              ? "Active workflows"
              : tileModal === "versions"
                ? "Published workflow versions"
                : "Default pipeline stages"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {tileModal === "active" && (
              <Table
                rows={actList.filter((a) => a.is_active)}
                empty="No active workflows."
                columns={[
                  { key: "n", header: "Workflow", render: (a) => <strong>{tName(a.template_version.template_id)} v{a.template_version.version}</strong> },
                  { key: "s", header: "Stages", render: (a) => a.template_version.stages.length },
                  { key: "d", header: "Default", render: (a) => (a.is_default ? <Badge tone="success">Default</Badge> : "—") },
                ]}
              />
            )}
            {tileModal === "versions" && (
              <Table
                rows={tplList.flatMap((t) =>
                  t.versions
                    .filter((v) => v.status === "published")
                    .map((v) => ({ id: v.id, name: t.name, version: v.version, status: v.status })),
                )}
                empty="No published versions."
                columns={[
                  { key: "n", header: "Template", render: (v) => <strong>{v.name}</strong> },
                  { key: "v", header: "Version", render: (v) => `v${v.version}` },
                  { key: "s", header: "Status", render: (v) => <StatusBadge status={v.status} /> },
                ]}
              />
            )}
            {tileModal === "stages" && (
              <Table
                rows={defaultAct?.template_version.stages ?? []}
                empty="No default workflow configured."
                columns={[
                  { key: "p", header: "#", render: (s) => s.position + 1 },
                  { key: "n", header: "Stage", render: (s) => <strong>{defaultAct?.config?.stage_labels?.[s.key] ?? s.name}</strong> },
                  { key: "sla", header: "SLA (days)", render: (s) => defaultAct?.config?.sla_days?.[s.key] ?? s.sla_days ?? "—" },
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

function ActivateDialog({ templates, onClose }: { templates: WorkflowTemplate[]; onClose: () => void }) {
  const [versionId, setVersionId] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [landTypes, setLandTypes] = useState<string[]>([]);
  const options = templates.flatMap((t) => t.versions.filter((v) => v.status === "published").map((v) => ({ value: v.id, label: `${t.name} v${v.version}` })));
  const save = useAction(() => api.workflows.activate({ template_version_id: versionId, is_default: isDefault, land_types: landTypes, config: {} }), {
    invalidate: [["workflow-activations"]],
    success: "Workflow activated",
    onSuccess: onClose,
  });
  return (
    <Modal title="Activate workflow" onClose={onClose}>
      <div className="stack">
        <Field label="Published version"><Select value={versionId} onChange={(e) => setVersionId(e.target.value)} placeholder="Choose…" options={options} /></Field>
        <Field label="Use for land types" hint="Leave empty to allow all land types"><LandTypePicker value={landTypes} onChange={setLandTypes} /></Field>
        <label className="row"><input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} /> Make this the default workflow</label>
        <div className="row"><Button variant="primary" disabled={!versionId || save.isPending} onClick={() => save.mutate(undefined)}>Activate</Button></div>
      </div>
    </Modal>
  );
}

function ConfigureDialog({ activation, onClose }: { activation: WorkflowActivation; onClose: () => void }) {
  const cfg = activation.config;
  const [labels, setLabels] = useState<Record<string, string>>(cfg.stage_labels ?? {});
  const [slas, setSlas] = useState<Record<string, string>>(Object.fromEntries(Object.entries(cfg.sla_days ?? {}).map(([k, v]) => [k, String(v)])));
  const [hidden, setHidden] = useState<string[]>(cfg.hidden_optional_items ?? []);
  const [landTypes, setLandTypes] = useState<string[]>(activation.land_types);
  const save = useAction(
    () =>
      api.workflows.updateActivation(activation.id, {
        land_types: landTypes,
        config: {
          stage_labels: Object.fromEntries(Object.entries(labels).filter(([, v]) => v.trim())),
          sla_days: Object.fromEntries(Object.entries(slas).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])),
          hidden_optional_items: hidden,
        },
      }),
    { invalidate: [["workflow-activations"], ["pipeline"]], success: "Configuration saved", onSuccess: onClose },
  );
  return (
    <Modal title="Configure workflow" onClose={onClose} wide>
      <div className="stack">
        <Field label="Land types"><LandTypePicker value={landTypes} onChange={setLandTypes} /></Field>
        <Table
          rows={activation.template_version.stages}
          columns={[
            { key: "n", header: "Stage", render: (s) => <div>{s.name}<div className="muted small mono">{s.key}</div></div> },
            { key: "l", header: "Display label", render: (s) => <Input placeholder={s.name} value={labels[s.key] ?? ""} onChange={(e) => setLabels({ ...labels, [s.key]: e.target.value })} /> },
            { key: "sla", header: "SLA days", render: (s) => <Input type="number" min={0} placeholder={s.sla_days?.toString() ?? "—"} value={slas[s.key] ?? ""} onChange={(e) => setSlas({ ...slas, [s.key]: e.target.value })} style={{ width: 90 }} /> },
            {
              key: "c",
              header: "Optional checklist items (tick to hide)",
              render: (s) => {
                const optional = s.checklist.filter((c) => !c.is_required);
                if (!optional.length) return <span className="muted small">None optional</span>;
                return (
                  <div className="stack small">
                    {optional.map((c) => {
                      const ref = `${s.key}.${c.key}`;
                      return (
                        <label key={ref} className="row">
                          <input type="checkbox" checked={hidden.includes(ref)} onChange={(e) => setHidden(e.target.checked ? [...hidden, ref] : hidden.filter((h) => h !== ref))} />
                          {c.label}
                        </label>
                      );
                    })}
                  </div>
                );
              },
            },
          ]}
        />
        <div className="row"><Button variant="primary" disabled={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

const STAGE_CATEGORIES = [
  "lead",
  "screening",
  "diligence",
  "valuation",
  "negotiation",
  "agreement",
  "payment",
  "closing",
  "closed",
] as const;

interface DraftChecklistItem {
  key: string;
  label: string;
  is_required: boolean;
  document_class_key?: string;
}

interface DraftStage {
  key: string;
  name: string;
  description?: string;
  category: string;
  color: string;
  is_terminal: boolean;
  is_skippable: boolean;
  sla_days: string;
  checklist: DraftChecklistItem[];
}

function slugKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
}

const DEFAULT_DRAFT_STAGES: DraftStage[] = [
  {
    key: "lead",
    name: "Lead",
    category: "lead",
    color: "#64748b",
    is_terminal: false,
    is_skippable: true,
    sla_days: "7",
    checklist: [{ key: "owner_contacted", label: "Owner contacted", is_required: true }],
  },
  {
    key: "closed",
    name: "Closed",
    category: "closing",
    color: "#16a34a",
    is_terminal: true,
    is_skippable: false,
    sla_days: "",
    checklist: [],
  },
];

function serializeStages(stages: DraftStage[]) {
  return stages.map((s) => ({
    key: s.key.trim(),
    name: s.name.trim(),
    description: s.description?.trim() || undefined,
    category: s.category,
    color: s.color || undefined,
    is_terminal: s.is_terminal,
    is_skippable: s.is_skippable,
    sla_days: s.sla_days.trim() ? Number(s.sla_days) : undefined,
    checklist: s.checklist.map((c) => ({
      key: c.key.trim(),
      label: c.label.trim(),
      is_required: c.is_required,
      document_class_key: c.document_class_key?.trim() || undefined,
    })),
  }));
}

function TemplateAuthoring({
  templates,
  isSystemAdmin,
  tenantId,
}: {
  templates: WorkflowTemplate[];
  isSystemAdmin: boolean;
  tenantId: string | null;
}) {
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<{ templateId: string; versionId?: string; stages: DraftStage[]; notes: string } | null>(null);
  const [jsonMode, setJsonMode] = useState(false);
  const [rawJson, setRawJson] = useState("");
  const [tpl, setTpl] = useState({ key: "", name: "", description: "" });
  const inv = [["workflow-templates"]];
  const createTemplate = useAction(() => api.workflows.admin.createTemplate({ ...tpl, description: tpl.description || undefined }), {
    invalidate: inv,
    success: "Template created",
    onSuccess: () => {
      setCreating(false);
      setTpl({ key: "", name: "", description: "" });
    },
  });
  const saveDraft = useAction(
    () => {
      const stagesPayload = jsonMode ? JSON.parse(rawJson) : serializeStages(draft!.stages);
      const body = { notes: draft!.notes || undefined, stages: stagesPayload };
      return draft!.versionId ? api.workflows.admin.updateDraft(draft!.versionId, body) : api.workflows.admin.createVersion(draft!.templateId, body);
    },
    {
      invalidate: inv,
      success: "Draft saved",
      onSuccess: () => {
        setDraft(null);
        setJsonMode(false);
      },
    },
  );
  const publish = useAction(api.workflows.admin.publish, { invalidate: inv, success: "Published" });
  const retire = useAction(api.workflows.admin.retire, { invalidate: inv, success: "Retired" });

  async function openDraft(templateId: string, fromVersionId?: string, editVersionId?: string) {
    let stages: DraftStage[] = DEFAULT_DRAFT_STAGES.map((s) => ({ ...s, checklist: s.checklist.map((c) => ({ ...c })) }));
    const source = editVersionId ?? fromVersionId;
    if (source) {
      const v = await api.workflows.version(source);
      stages = v.stages.map((s) => ({
        key: s.key,
        name: s.name,
        description: s.description ?? undefined,
        category: s.category,
        color: s.color ?? "#64748b",
        is_terminal: s.is_terminal,
        is_skippable: s.is_skippable,
        sla_days: s.sla_days != null ? String(s.sla_days) : "",
        checklist: s.checklist.map((c) => ({
          key: c.key,
          label: c.label,
          is_required: c.is_required,
          document_class_key: c.document_class_key ?? undefined,
        })),
      }));
    }
    setJsonMode(false);
    setRawJson(JSON.stringify(serializeStages(stages), null, 2));
    setDraft({ templateId, versionId: editVersionId, stages, notes: "" });
  }

  function updateStage(idx: number, patch: Partial<DraftStage>) {
    if (!draft) return;
    setDraft({ ...draft, stages: draft.stages.map((s, i) => (i === idx ? { ...s, ...patch } : s)) });
  }

  function moveStage(idx: number, dir: -1 | 1) {
    if (!draft) return;
    const next = [...draft.stages];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target]!, next[idx]!];
    setDraft({ ...draft, stages: next });
  }

  function removeStage(idx: number) {
    if (!draft || draft.stages.length <= 1) return;
    setDraft({ ...draft, stages: draft.stages.filter((_, i) => i !== idx) });
  }

  function addStage() {
    if (!draft) return;
    const idx = draft.stages.length + 1;
    const newStage: DraftStage = {
      key: `stage_${idx}`,
      name: `Stage ${idx}`,
      category: "diligence",
      color: "#2563eb",
      is_terminal: false,
      is_skippable: true,
      sla_days: "7",
      checklist: [],
    };
    setDraft({ ...draft, stages: [...draft.stages, newStage] });
  }

  return (
    <Card title="Template publishing" actions={<Button onClick={() => setCreating(true)}>New template</Button>}>
      <div className="stack">
        {templates.map((t) => {
          const latestPublished = [...t.versions].filter((v) => v.status === "published").sort((a, b) => b.version - a.version)[0];
          const canManage = isSystemAdmin || (t.tenant_id !== null && t.tenant_id === tenantId);
          return (
            <Card
              key={t.id}
              title={
                <span className="row" style={{ gap: 8 }}>
                  <span>{t.name}</span>
                  <span className="muted small mono">{t.key}</span>
                  <Badge tone={t.tenant_id ? "info" : "neutral"}>{t.tenant_id ? "Company" : "System"}</Badge>
                </span>
              }
              actions={canManage ? <Button size="sm" onClick={() => openDraft(t.id, latestPublished?.id)}>New version</Button> : undefined}
            >
              <Table
                rows={[...t.versions].sort((a, b) => b.version - a.version)}
                columns={[
                  { key: "v", header: "Version", render: (v) => `v${v.version}` },
                  { key: "s", header: "Status", render: (v) => <StatusBadge status={v.status} /> },
                  { key: "p", header: "Published", render: (v) => <DateText value={v.published_at} /> },
                  {
                    key: "x",
                    header: "",
                    render: (v) =>
                      canManage ? (
                        <div className="row">
                          {v.status === "draft" && <Button size="sm" onClick={() => openDraft(t.id, undefined, v.id)}>Edit</Button>}
                          {v.status === "draft" && <Button size="sm" variant="primary" onClick={() => publish.mutate(v.id)}>Publish</Button>}
                          {v.status === "published" && <Button size="sm" variant="danger" onClick={() => retire.mutate(v.id)}>Retire</Button>}
                        </div>
                      ) : (
                        <span className="muted small">System managed</span>
                      ),
                  },
                ]}
              />
            </Card>
          );
        })}
      </div>
      {creating && (
        <Modal title="New workflow template" onClose={() => setCreating(false)}>
          <div className="stack">
            <Field label="Key"><Input value={tpl.key} onChange={(e) => setTpl({ ...tpl, key: e.target.value })} placeholder="e.g. agricultural_purchase" /></Field>
            <Field label="Name"><Input value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} /></Field>
            <Field label="Description"><TextArea value={tpl.description} onChange={(e) => setTpl({ ...tpl, description: e.target.value })} /></Field>
            <div className="row"><Button variant="primary" disabled={!tpl.key || !tpl.name} onClick={() => createTemplate.mutate(undefined)}>Create</Button></div>
          </div>
        </Modal>
      )}
      {draft && (
        <Modal title={draft.versionId ? "Edit draft version" : "New draft version"} onClose={() => setDraft(null)} wide>
          <div className="stack" style={{ gap: 14 }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <span className="muted small">
                Configure pipeline stages in order. Published versions are immutable; publishing creates the next version number.
              </span>
              <Button
                size="sm"
                onClick={() => {
                  if (!jsonMode) {
                    setRawJson(JSON.stringify(serializeStages(draft.stages), null, 2));
                    setJsonMode(true);
                  } else {
                    try {
                      const parsed = JSON.parse(rawJson) as Array<Record<string, unknown>>;
                      if (Array.isArray(parsed)) {
                        setDraft({
                          ...draft,
                          stages: parsed.map((s) => ({
                            key: String(s.key ?? ""),
                            name: String(s.name ?? ""),
                            description: s.description ? String(s.description) : undefined,
                            category: String(s.category ?? "lead"),
                            color: String(s.color ?? "#64748b"),
                            is_terminal: Boolean(s.is_terminal),
                            is_skippable: s.is_skippable !== false,
                            sla_days: s.sla_days != null ? String(s.sla_days) : "",
                            checklist: Array.isArray(s.checklist)
                              ? s.checklist.map((c: Record<string, unknown>) => ({
                                  key: String(c.key ?? ""),
                                  label: String(c.label ?? ""),
                                  is_required: c.is_required !== false,
                                  document_class_key: c.document_class_key ? String(c.document_class_key) : undefined,
                                }))
                              : [],
                          })),
                        });
                      }
                    } catch {
                      // keep existing fields if JSON is invalid
                    }
                    setJsonMode(false);
                  }
                }}
              >
                {jsonMode ? "Switch to fields" : "Edit as JSON"}
              </Button>
            </div>

            {jsonMode ? (
              <TextArea rows={18} className="mono" value={rawJson} onChange={(e) => setRawJson(e.target.value)} />
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                {draft.stages.map((s, idx) => (
                  <Card
                    key={idx}
                    title={
                      <span className="row" style={{ gap: 8, alignItems: "center" }}>
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            background: s.color || "#64748b",
                            display: "inline-block",
                          }}
                        />
                        <span>Stage {idx + 1}: {s.name || "Untitled"}</span>
                        {s.is_terminal && <Badge tone="success">Terminal</Badge>}
                      </span>
                    }
                    actions={
                      <div className="row" style={{ gap: 4 }}>
                        <Button size="sm" disabled={idx === 0} onClick={() => moveStage(idx, -1)} title="Move up">↑</Button>
                        <Button size="sm" disabled={idx === draft.stages.length - 1} onClick={() => moveStage(idx, 1)} title="Move down">↓</Button>
                        <Button size="sm" variant="danger" disabled={draft.stages.length <= 1} onClick={() => removeStage(idx)}>Remove</Button>
                      </div>
                    }
                  >
                    <div className="stack" style={{ gap: 12 }}>
                      <div className="grid grid-4">
                        <Field label="Stage name">
                          <Input
                            value={s.name}
                            onChange={(e) => {
                              const name = e.target.value;
                              const auto = !s.key || s.key === slugKey(s.name) || s.key.startsWith("stage_");
                              updateStage(idx, { name, ...(auto ? { key: slugKey(name) || s.key } : {}) });
                            }}
                            placeholder="e.g. Site Visit"
                          />
                        </Field>
                        <Field label="Stage key">
                          <Input value={s.key} onChange={(e) => updateStage(idx, { key: e.target.value })} placeholder="site_visit" />
                        </Field>
                        <Field label="Category">
                          <Select
                            value={s.category}
                            onChange={(e) => updateStage(idx, { category: e.target.value })}
                            options={STAGE_CATEGORIES.map((c) => ({ value: c, label: c.charAt(0).toUpperCase() + c.slice(1) }))}
                          />
                        </Field>
                        <Field label="SLA (days)">
                          <Input
                            type="number"
                            min={1}
                            placeholder="Optional"
                            value={s.sla_days}
                            onChange={(e) => updateStage(idx, { sla_days: e.target.value })}
                          />
                        </Field>
                      </div>

                      <div className="row" style={{ gap: 18, alignItems: "center", flexWrap: "wrap" }}>
                        <label className="row small" style={{ gap: 6 }}>
                          <span>Color</span>
                          <input
                            type="color"
                            value={s.color || "#64748b"}
                            onChange={(e) => updateStage(idx, { color: e.target.value })}
                            style={{ width: 28, height: 24, border: "1px solid var(--border)", borderRadius: 4, padding: 0, cursor: "pointer" }}
                          />
                        </label>
                        <label className="row small" style={{ gap: 6 }}>
                          <input
                            type="checkbox"
                            checked={s.is_skippable}
                            onChange={(e) => updateStage(idx, { is_skippable: e.target.checked })}
                          />
                          Skippable
                        </label>
                        <label className="row small" style={{ gap: 6 }}>
                          <input
                            type="checkbox"
                            checked={s.is_terminal}
                            onChange={(e) => updateStage(idx, { is_terminal: e.target.checked })}
                          />
                          Terminal stage (final closed stage)
                        </label>
                      </div>

                      <div className="stack" style={{ gap: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                          <span className="small" style={{ fontWeight: 600 }}>Checklist items ({s.checklist.length})</span>
                          <Button
                            size="sm"
                            onClick={() =>
                              updateStage(idx, {
                                checklist: [
                                  ...s.checklist,
                                  { key: `item_${s.checklist.length + 1}`, label: "", is_required: true },
                                ],
                              })
                            }
                          >
                            + Add checklist item
                          </Button>
                        </div>
                        {s.checklist.map((c, cIdx) => (
                          <div key={cIdx} className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                            <div style={{ flex: "1 1 200px" }}>
                              <Input
                                placeholder="Checklist item label"
                                value={c.label}
                                onChange={(e) => {
                                  const label = e.target.value;
                                  const auto = !c.key || c.key === slugKey(c.label) || c.key.startsWith("item_");
                                  updateStage(idx, {
                                    checklist: s.checklist.map((item, j) =>
                                      j === cIdx ? { ...item, label, ...(auto ? { key: slugKey(label) || item.key } : {}) } : item,
                                    ),
                                  });
                                }}
                              />
                            </div>
                            <div style={{ flex: "0 1 160px" }}>
                              <Input
                                placeholder="Key"
                                value={c.key}
                                onChange={(e) =>
                                  updateStage(idx, {
                                    checklist: s.checklist.map((item, j) => (j === cIdx ? { ...item, key: e.target.value } : item)),
                                  })
                                }
                              />
                            </div>
                            <label className="row small" style={{ gap: 4 }}>
                              <input
                                type="checkbox"
                                checked={c.is_required}
                                onChange={(e) =>
                                  updateStage(idx, {
                                    checklist: s.checklist.map((item, j) => (j === cIdx ? { ...item, is_required: e.target.checked } : item)),
                                  })
                                }
                              />
                              Required
                            </label>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() =>
                                updateStage(idx, {
                                  checklist: s.checklist.filter((_, j) => j !== cIdx),
                                })
                              }
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </Card>
                ))}
                <div>
                  <Button onClick={addStage}>+ Add stage</Button>
                </div>
              </div>
            )}

            <Field label="Release notes">
              <Input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Summary of changes in this version" />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <Button onClick={() => setDraft(null)}>Cancel</Button>
              <Button variant="primary" disabled={saveDraft.isPending} onClick={() => saveDraft.mutate(undefined)}>
                {saveDraft.isPending ? "Saving…" : "Save draft"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Card>
  );
}
