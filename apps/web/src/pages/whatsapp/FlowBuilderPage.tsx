import type { WhatsAppFlowEdge, WhatsAppFlowNode } from "@landcrm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Badge, Button, Card, Field, Input, Modal, Select, TextArea } from "../../components/ui";
import { api } from "../../lib/api";
import {
  insertFlowNode,
  moveFlowNode,
  removeFlowNode,
  reorderFlowNodes,
  updateFlowNodeData,
} from "./flowGraph";

const PALETTE_GROUPS = [
  {
    title: "MESSAGES",
    color: "#16a34a",
    items: [
      { type: "send_message", label: "Send Message" },
      { type: "template_message", label: "Template" },
      { type: "new_lead_message", label: "New Lead" },
      { type: "reminder", label: "Reminder" },
    ],
  },
  {
    title: "ASK",
    color: "#d97706",
    items: [
      { type: "set_question", label: "Set Question" },
      { type: "set_buttons", label: "Set Buttons" },
      { type: "set_list", label: "Set List" },
    ],
  },
  {
    title: "AI & CRM",
    color: "#4f46e5",
    items: [
      { type: "ai_agent", label: "AI Agent" },
      { type: "crm_action", label: "CRM Action" },
    ],
  },
];

const NODE_ACCENT: Record<string, string> = {
  send_message: "#16a34a",
  template_message: "#16a34a",
  new_lead_message: "#16a34a",
  reminder: "#16a34a",
  set_question: "#d97706",
  set_buttons: "#d97706",
  set_list: "#d97706",
  ai_agent: "#7c3aed",
  crm_action: "#2563eb",
};

const PRESETS: Record<string, string> = {
  enquiry_bot:
    "1. Greet the customer warmly with our business name.\n2. Ask what they are looking for with buttons: Buy, Rent, Site visit.\n3. Ask their preferred location (typed answer).\n4. Ask their budget (typed answer).\n5. Ask their name.\n6. Save everything to CRM as a lead.\n7. Thank them and say our team will call shortly.",
  site_visit_booking:
    "1. Welcome to Prime Realty! Let's get your site visit scheduled quickly.\n2. Ask preferred location or project name.\n3. Ask approximate budget range.\n4. Ask preferred date and time for the site visit.\n5. Confirm slot with buttons: Yes, confirm!, No, change time, Ask Agent.\n6. Book site visit and save to CRM.",
  ai_sales_agent:
    "1. Greet the buyer and introduce our AI assistant.\n2. Let AI Agent answer questions and qualify budget & location.\n3. Save lead to CRM and schedule follow-up.",
  qualify_and_update:
    "1. Ask property type with buttons: Residential, Commercial.\n2. Ask budget range.\n3. Save lead to CRM, add remark, and move stage to Qualified.",
};

export function FlowBuilderPage() {
  const { flowId } = useParams();
  const qc = useQueryClient();

  const { data: flow } = useQuery({
    queryKey: ["whatsapp", "flow", flowId],
    queryFn: () => api.whatsapp.getFlow(flowId!),
    enabled: Boolean(flowId),
  });

  const [name, setName] = useState("");
  const [nodes, setNodes] = useState<WhatsAppFlowNode[]>([]);
  const [edges, setEdges] = useState<WhatsAppFlowEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [textModalOpen, setTextModalOpen] = useState(false);
  const [canvasModalOpen, setCanvasModalOpen] = useState(false);
  const [dragStepIdx, setDragStepIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [wizardStep, setWizardStep] = useState<"describe" | "review">("describe");
  const [flowText, setFlowText] = useState(PRESETS.enquiry_bot ?? "");
  const [generatedPreview, setGeneratedPreview] = useState<{
    name: string;
    nodes: WhatsAppFlowNode[];
    edges: WhatsAppFlowEdge[];
    summary: string;
  } | null>(null);

  const [simMessages, setSimMessages] = useState<{ from: "bot" | "user"; text: string; buttons?: string[]; items?: string[] }[]>([]);
  const [simInput, setSimInput] = useState("");
  const [simState, setSimState] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (flow) {
      setName(flow.name);
      setNodes(flow.nodes ?? []);
      setEdges(flow.edges ?? []);
      setSelectedNodeId((flow.nodes ?? [])[0]?.id ?? null);
    }
  }, [flow]);

  const saveMut = useMutation({
    mutationFn: () => api.whatsapp.updateFlow(flowId!, { name, nodes, edges }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["whatsapp", "flow", flowId] }),
  });

  const genMut = useMutation({
    mutationFn: () => api.whatsapp.generateFlow(flowText),
    onSuccess: (res) => {
      setGeneratedPreview(res);
      setWizardStep("review");
    },
  });

  const simMut = useMutation({
    mutationFn: async (msg: string) => {
      // Save latest canvas changes before starting a fresh simulation
      if (msg === "" && Object.keys(simState).length === 0) {
        await api.whatsapp.updateFlow(flowId!, { name, nodes, edges });
      }
      return api.whatsapp.simulateFlow(flowId!, msg, simState);
    },
    onSuccess: (res, msg) => {
      setSimMessages((prev) => [
        ...prev,
        ...(msg ? [{ from: "user" as const, text: msg }] : []),
        ...res.replies.map((r) => ({ from: "bot" as const, text: r.text, buttons: r.buttons, items: r.items })),
      ]);
      setSimState(res.session_state);
    },
  });

  function addNode(type: string, label: string) {
    const next = insertFlowNode(nodes, type, label);
    setNodes(next.nodes);
    setEdges(next.edges);
    setSelectedNodeId(next.insertedId);
  }

  function insertNodeAt(type: string, label: string, insertIndex: number) {
    const next = insertFlowNode(nodes, type, label, insertIndex);
    setNodes(next.nodes);
    setEdges(next.edges);
    setSelectedNodeId(next.insertedId);
  }

  function reorderNode(fromIdx: number, toIdx: number) {
    const next = reorderFlowNodes(nodes, fromIdx, toIdx);
    setNodes(next.nodes);
    setEdges(next.edges);
  }

  function moveNode(index: number, delta: -1 | 1) {
    const next = moveFlowNode(nodes, index, delta);
    setNodes(next.nodes);
    setEdges(next.edges);
  }

  function updateNodeData(patch: Record<string, unknown>) {
    setNodes((prev) => updateFlowNodeData(prev, selectedNodeId, patch));
  }

  function removeNode(id: string) {
    const next = removeFlowNode(nodes, id);
    setNodes(next.nodes);
    setEdges(next.edges);
    if (selectedNodeId === id) setSelectedNodeId(next.nodes[0]?.id ?? null);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ name, nodes, edges }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name.toLowerCase().replace(/\s+/g, "_") || "flow"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  return (
    <div className="stack" style={{ gap: "14px" }}>
      {/* Top Toolbar */}
      <div className="card" style={{ padding: "10px 14px" }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div className="row" style={{ gap: "10px", alignItems: "center", flex: "1 1 300px" }}>
            <Link to="/whatsapp/automations" className="btn btn-sm">← Back</Link>
            <Input value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: "300px", fontWeight: 600 }} />
            <Badge tone={flow?.is_active ? "success" : "neutral"}>{flow?.is_active ? "Active" : "Draft"}</Badge>
          </div>
          <div className="row" style={{ gap: "8px" }}>
            <Button size="sm" onClick={() => { setWizardStep("describe"); setTextModalOpen(true); }}>Create from text</Button>
            <Button size="sm" onClick={exportJson}>Export JSON</Button>
            <Button size="sm" variant="primary" onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
              {saveMut.isPending ? "Saving..." : "Save Flow"}
            </Button>
          </div>
        </div>
      </div>

      {/* 3-Column Builder Workspace */}
      <div style={{ display: "grid", gridTemplateColumns: "210px minmax(0, 1fr) 300px", gap: "16px", alignItems: "start" }}>
        {/* Left Blocks Palette */}
        <Card title="Blocks">
          <div className="stack" style={{ gap: "14px" }}>
            {PALETTE_GROUPS.map((grp) => (
              <div key={grp.title} className="stack" style={{ gap: "6px" }}>
                <div className="muted" style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.06em" }}>{grp.title}</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                  {grp.items.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-block-type", item.type);
                        e.dataTransfer.setData("application/x-block-label", item.label);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => addNode(item.type, item.label)}
                      style={{
                        padding: "8px 6px",
                        borderRadius: "8px",
                        border: "1px solid var(--border)",
                        borderTop: `3px solid ${grp.color}`,
                        background: "var(--surface)",
                        fontSize: "11px",
                        fontWeight: 600,
                        cursor: "grab",
                        textAlign: "center",
                        color: "var(--text)",
                      }}
                    >
                      + {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Center Flow Canvas + Node Inspector */}
        <div className="stack" style={{ gap: "14px", minWidth: 0 }}>
          <Card
            title={`Flow Steps (${nodes.length})`}
            actions={
              <Button size="sm" onClick={() => setCanvasModalOpen(true)}>
                ⤢ Expand Canvas
              </Button>
            }
          >
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const bType = e.dataTransfer.getData("application/x-block-type");
                const bLabel = e.dataTransfer.getData("application/x-block-label");
                if (bType) {
                  addNode(bType, bLabel || bType);
                }
                setDragStepIdx(null);
                setDragOverIdx(null);
              }}
              style={{
                backgroundImage: "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
                backgroundSize: "24px 24px",
                backgroundColor: "var(--surface-subtle)",
                border: "1px solid var(--border)",
                borderRadius: "12px",
                padding: "18px",
                minHeight: "240px",
                maxHeight: "380px",
                overflowY: "auto",
              }}
            >
              {nodes.length === 0 ? (
                <p className="muted" style={{ textAlign: "center", marginTop: "68px" }}>
                  Drag any block here or click a block on the left to build your automation.
                </p>
              ) : (
                <div className="stack" style={{ gap: "0px" }}>
                  {nodes.map((n, idx) => {
                    const accent = NODE_ACCENT[n.type] ?? "#4f46e5";
                    const isSelected = n.id === selectedNodeId;
                    const isDropTarget = dragOverIdx === idx && dragStepIdx !== idx;
                    const buttons = Array.isArray(n.data?.buttons) ? (n.data.buttons as string[]) : [];
                    const variable = n.data?.variable ? String(n.data.variable) : "";
                    return (
                      <div key={n.id} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                        <div
                          draggable
                          onDragStart={(e) => {
                            setDragStepIdx(idx);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverIdx(idx);
                          }}
                          onDragLeave={() => setDragOverIdx(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const bType = e.dataTransfer.getData("application/x-block-type");
                            const bLabel = e.dataTransfer.getData("application/x-block-label");
                            if (bType) {
                              insertNodeAt(bType, bLabel || bType, idx);
                            } else if (dragStepIdx !== null) {
                              reorderNode(dragStepIdx, idx);
                            }
                            setDragStepIdx(null);
                            setDragOverIdx(null);
                          }}
                          onDragEnd={() => {
                            setDragStepIdx(null);
                            setDragOverIdx(null);
                          }}
                          onClick={() => setSelectedNodeId(n.id)}
                          style={{
                            width: "100%",
                            padding: "12px 14px",
                            borderRadius: "12px",
                            border: isDropTarget
                              ? "2px dashed var(--primary)"
                              : isSelected
                                ? "1px solid var(--primary)"
                                : "1px solid var(--border)",
                            borderLeft: `4px solid ${accent}`,
                            background: "var(--surface)",
                            cursor: "grab",
                            opacity: dragStepIdx === idx ? 0.55 : 1,
                            boxShadow: isSelected
                              ? "0 0 0 3px var(--primary-soft), 0 6px 16px rgba(15, 23, 42, 0.08)"
                              : "0 1px 3px rgba(15, 23, 42, 0.04)",
                            transition: "box-shadow 0.15s ease, border-color 0.15s ease",
                          }}
                        >
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                            <div className="row" style={{ gap: "8px", alignItems: "center" }}>
                              <span
                                style={{
                                  width: "20px",
                                  height: "20px",
                                  borderRadius: "50%",
                                  background: `${accent}20`,
                                  color: accent,
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                {idx + 1}
                              </span>
                              <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--text)" }}>
                                {String(n.data?.label ?? n.type)}
                              </span>
                              {variable && (
                                <Badge tone="neutral">{`→ {{${variable}}}`}</Badge>
                              )}
                            </div>
                            <div className="row" style={{ gap: "2px" }} onClick={(e) => e.stopPropagation()}>
                              <Button size="sm" variant="ghost" disabled={idx === 0} onClick={() => moveNode(idx, -1)} title="Move Up">↑</Button>
                              <Button size="sm" variant="ghost" disabled={idx === nodes.length - 1} onClick={() => moveNode(idx, 1)} title="Move Down">↓</Button>
                              <Button size="sm" variant="ghost" onClick={() => removeNode(n.id)} title="Remove">×</Button>
                            </div>
                          </div>

                          <div
                            style={{
                              fontSize: "13px",
                              color: "var(--text-secondary)",
                              lineHeight: 1.45,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {String(n.data?.text ?? n.data?.prompt ?? n.data?.systemPrompt ?? n.data?.note ?? n.type)}
                          </div>

                          {buttons.length > 0 && (
                            <div className="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                              {buttons.map((b) => (
                                <span
                                  key={b}
                                  style={{
                                    fontSize: "11px",
                                    padding: "2px 8px",
                                    borderRadius: "999px",
                                    background: "var(--surface-subtle)",
                                    border: "1px solid var(--border)",
                                    color: "var(--text-secondary)",
                                  }}
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {idx < nodes.length - 1 && (
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "2px 0" }}>
                            <div style={{ width: "2px", height: "16px", background: "var(--border-strong)" }} />
                            <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "var(--primary)", marginTop: "-2px" }} />
                            <div style={{ width: "2px", height: "10px", background: "var(--border-strong)" }} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>

          {selectedNode && (
            <Card title={`Edit Step: ${String(selectedNode.data?.label ?? selectedNode.type)}`}>
              <div className="stack" style={{ gap: "10px" }}>
                {(selectedNode.type === "send_message" ||
                  selectedNode.type === "new_lead_message" ||
                  selectedNode.type === "reminder" ||
                  selectedNode.type === "template_message") && (
                  <Field label="Message Text">
                    <TextArea
                      rows={3}
                      value={String(selectedNode.data?.text ?? "")}
                      onChange={(e) => updateNodeData({ text: e.target.value })}
                    />
                  </Field>
                )}

                {selectedNode.type.startsWith("set_") && (
                  <>
                    <Field label="Question / Prompt">
                      <TextArea
                        rows={2}
                        value={String(selectedNode.data?.prompt ?? "")}
                        onChange={(e) => updateNodeData({ prompt: e.target.value })}
                      />
                    </Field>
                    <Field label="Save Reply To Variable">
                      <Input
                        value={String(selectedNode.data?.saveTo ?? "")}
                        onChange={(e) => updateNodeData({ saveTo: e.target.value })}
                      />
                    </Field>
                    {selectedNode.type === "set_buttons" && (
                      <Field label="Buttons (comma-separated, max 3)">
                        <Input
                          value={Array.isArray(selectedNode.data?.buttons) ? (selectedNode.data.buttons as string[]).join(", ") : ""}
                          onChange={(e) =>
                            updateNodeData({ buttons: e.target.value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3) })
                          }
                        />
                      </Field>
                    )}
                    {selectedNode.type === "set_list" && (
                      <Field label="List Options (comma-separated, max 10)">
                        <Input
                          value={Array.isArray(selectedNode.data?.items) ? (selectedNode.data.items as string[]).join(", ") : ""}
                          onChange={(e) =>
                            updateNodeData({ items: e.target.value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10) })
                          }
                        />
                      </Field>
                    )}
                  </>
                )}

                {selectedNode.type === "ai_agent" && (
                  <Field label="AI Agent Instructions">
                    <TextArea
                      rows={3}
                      value={String(selectedNode.data?.systemPrompt ?? "")}
                      onChange={(e) => updateNodeData({ systemPrompt: e.target.value })}
                    />
                  </Field>
                )}

                {selectedNode.type === "crm_action" && (
                  <div className="stack" style={{ gap: "10px" }}>
                    <Field label="CRM Action">
                      <Select
                        value={String(selectedNode.data?.action ?? "create_or_update_lead")}
                        onChange={(e) => updateNodeData({ action: e.target.value })}
                        options={[
                          { value: "create_or_update_lead", label: "Save / Update Lead in CRM" },
                          { value: "schedule_follow_up", label: "Schedule Follow-up Call" },
                          { value: "book_site_visit", label: "Book Site Visit" },
                        ]}
                      />
                    </Field>
                    <Field label="Action Note / Remark">
                      <Input
                        value={String(selectedNode.data?.note ?? "")}
                        onChange={(e) => updateNodeData({ note: e.target.value })}
                      />
                    </Field>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>

        {/* Right iPhone Live Preview */}
        <div className="stack" style={{ gap: "10px", alignItems: "center", position: "sticky", top: "16px" }}>
          <div className="row" style={{ width: "282px", justifyContent: "space-between", alignItems: "center" }}>
            <strong style={{ fontSize: "14px" }}>Live Preview</strong>
            <Button
              size="sm"
              onClick={() => {
                setSimMessages([]);
                setSimState({});
                simMut.mutate("");
              }}
            >
              ↻ Test Flow
            </Button>
          </div>

          {/* iPhone Frame (9:19.5 aspect ratio: 282 x 576) */}
          <div
            style={{
              width: "282px",
              height: "576px",
              borderRadius: "40px",
              border: "8px solid #18181b",
              background: "var(--surface-subtle)",
              boxShadow: "0 20px 40px rgba(15, 23, 42, 0.18)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              position: "relative",
            }}
          >
            {/* Status Bar + Dynamic Island */}
            <div style={{ background: "#075e54", padding: "8px 16px 4px", display: "flex", justifyContent: "space-between", alignItems: "center", color: "#fff", fontSize: "10px", fontWeight: 600 }}>
              <span>9:41</span>
              <div style={{ width: "68px", height: "16px", background: "#000", borderRadius: "999px" }} />
              <span>5G</span>
            </div>

            {/* WhatsApp Header */}
            <div style={{ background: "#075e54", color: "#fff", padding: "8px 14px 10px", display: "flex", alignItems: "center", gap: "8px" }}>
              <div style={{ width: "28px", height: "28px", borderRadius: "50%", background: "#25d366", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "12px" }}>
                LF
              </div>
              <div>
                <div style={{ fontSize: "12px", fontWeight: 700 }}>LandForge Realty</div>
                <div style={{ fontSize: "10px", opacity: 0.85 }}>WhatsApp Business · Online</div>
              </div>
            </div>

            {/* Messages Area */}
            <div className="stack" style={{ flex: 1, gap: "8px", padding: "12px", overflowY: "auto" }}>
              {simMessages.length === 0 && (
                <div style={{ background: "var(--surface)", border: "1px solid var(--border)", padding: "10px 12px", borderRadius: "10px", fontSize: "12px", color: "var(--text-secondary)", textAlign: "center", marginTop: "40px" }}>
                  Click <strong>↻ Test Flow</strong> above to simulate your chatflow in real time.
                </div>
              )}
              {simMessages.map((m, i) => (
                <div
                  key={i}
                  style={{
                    alignSelf: m.from === "user" ? "flex-end" : "flex-start",
                    background: m.from === "user" ? "rgba(22, 163, 74, 0.2)" : "var(--surface)",
                    border: "1px solid var(--border)",
                    padding: "8px 10px",
                    borderRadius: m.from === "user" ? "10px 2px 10px 10px" : "2px 10px 10px 10px",
                    maxWidth: "85%",
                    fontSize: "12px",
                    color: "var(--text)",
                    boxShadow: "0 1px 2px rgba(0,0,0,0.08)",
                  }}
                >
                  <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>
                  {m.buttons && m.buttons.length > 0 && (
                    <div className="stack" style={{ gap: "4px", marginTop: "6px" }}>
                      {m.buttons.map((b) => (
                        <Button key={b} size="sm" onClick={() => simMut.mutate(b)}>
                          {b}
                        </Button>
                      ))}
                    </div>
                  )}
                  {m.items && m.items.length > 0 && (
                    <div className="stack" style={{ gap: "4px", marginTop: "6px" }}>
                      {m.items.map((it) => (
                        <Button key={it} size="sm" onClick={() => simMut.mutate(it)}>
                          {it}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Bottom Input Bar */}
            <div style={{ padding: "8px 10px 14px", background: "var(--muted-bg)", borderTop: "1px solid var(--border)", display: "flex", gap: "6px", alignItems: "center" }}>
              <Input
                placeholder="Message"
                value={simInput}
                onChange={(e) => setSimInput(e.target.value)}
                style={{ borderRadius: "999px", fontSize: "12px", padding: "6px 12px" }}
              />
              <Button
                variant="primary"
                size="sm"
                style={{ borderRadius: "999px", flexShrink: 0 }}
                onClick={() => {
                  const txt = simInput.trim();
                  if (!txt) return;
                  setSimInput("");
                  simMut.mutate(txt);
                }}
              >
                Send
              </Button>
            </div>
          </div>
        </div>
      </div>

      {textModalOpen && (
        <Modal title="Create flow from text" onClose={() => setTextModalOpen(false)} wide>
          {wizardStep === "describe" ? (
            <div className="stack" style={{ gap: "12px" }}>
              <div className="row" style={{ gap: "6px", flexWrap: "wrap" }}>
                {Object.entries(PRESETS).map(([k, v]) => (
                  <Button key={k} size="sm" onClick={() => setFlowText(v)}>{k.replace(/_/g, " ")}</Button>
                ))}
              </div>
              <Field label="Your flow description">
                <TextArea rows={8} value={flowText} onChange={(e) => setFlowText(e.target.value)} />
              </Field>
              <Button variant="primary" onClick={() => genMut.mutate()} disabled={genMut.isPending}>
                {genMut.isPending ? "Generating..." : "Generate Flow"}
              </Button>
            </div>
          ) : (
            <div className="stack" style={{ gap: "12px" }}>
              <p><strong>{generatedPreview?.summary}</strong></p>
              <div className="stack" style={{ gap: "6px", maxHeight: "240px", overflowY: "auto" }}>
                {generatedPreview?.nodes.map((n, i) => (
                  <div key={n.id} style={{ padding: "8px", border: "1px solid var(--border)", borderRadius: "6px", fontSize: "12px" }}>
                    <strong>Step {i + 1}: {String(n.data?.label ?? n.type)}</strong> — {String(n.data?.text ?? n.data?.prompt ?? n.data?.note ?? "")}
                  </div>
                ))}
              </div>
              <div className="row" style={{ gap: "8px" }}>
                <Button onClick={() => setWizardStep("describe")}>Back</Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    if (generatedPreview) {
                      setName(generatedPreview.name);
                      setNodes(generatedPreview.nodes);
                      setEdges(generatedPreview.edges);
                      setSelectedNodeId(generatedPreview.nodes[0]?.id ?? null);
                    }
                    setTextModalOpen(false);
                  }}
                >
                  Apply to Canvas
                </Button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Expanded Flow Canvas Studio Modal */}
      {canvasModalOpen && (
        <Modal
          title={`Flow Canvas Studio · ${name || "Untitled Flow"}`}
          onClose={() => setCanvasModalOpen(false)}
          wide
        >
          <div style={{ display: "grid", gridTemplateColumns: "200px minmax(0, 1fr) 300px", gap: "16px", height: "72vh", minHeight: "480px" }}>
            {/* Palette */}
            <div style={{ overflowY: "auto", paddingRight: "6px" }} className="stack">
              <div className="muted" style={{ fontSize: "11px", fontWeight: 700 }}>DRAG OR CLICK BLOCKS</div>
              {PALETTE_GROUPS.map((grp) => (
                <div key={grp.title} className="stack" style={{ gap: "6px" }}>
                  <div className="muted" style={{ fontSize: "10px", fontWeight: 700 }}>{grp.title}</div>
                  {grp.items.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-block-type", item.type);
                        e.dataTransfer.setData("application/x-block-label", item.label);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => addNode(item.type, item.label)}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "8px",
                        border: "1px solid var(--border)",
                        borderLeft: `3px solid ${grp.color}`,
                        background: "var(--surface)",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "grab",
                        textAlign: "left",
                        color: "var(--text)",
                      }}
                    >
                      + {item.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>

            {/* Spacious Blueprint Canvas */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const bType = e.dataTransfer.getData("application/x-block-type");
                const bLabel = e.dataTransfer.getData("application/x-block-label");
                if (bType) addNode(bType, bLabel || bType);
                setDragStepIdx(null);
                setDragOverIdx(null);
              }}
              style={{
                overflowY: "auto",
                padding: "24px",
                borderRadius: "14px",
                border: "1px solid var(--border)",
                backgroundImage: "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
                backgroundSize: "28px 28px",
                backgroundColor: "var(--surface-subtle)",
              }}
            >
              {nodes.length === 0 ? (
                <p className="muted" style={{ textAlign: "center", marginTop: "140px" }}>
                  Drag any block from the left onto this canvas to start building.
                </p>
              ) : (
                <div style={{ maxWidth: "460px", margin: "0 auto" }}>
                  {nodes.map((n, idx) => {
                    const accent = NODE_ACCENT[n.type] ?? "#4f46e5";
                    const isSelected = n.id === selectedNodeId;
                    const isDropTarget = dragOverIdx === idx && dragStepIdx !== idx;
                    return (
                      <div key={n.id} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                        <div
                          draggable
                          onDragStart={(e) => {
                            setDragStepIdx(idx);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverIdx(idx);
                          }}
                          onDragLeave={() => setDragOverIdx(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const bType = e.dataTransfer.getData("application/x-block-type");
                            const bLabel = e.dataTransfer.getData("application/x-block-label");
                            if (bType) {
                              insertNodeAt(bType, bLabel || bType, idx);
                            } else if (dragStepIdx !== null) {
                              reorderNode(dragStepIdx, idx);
                            }
                            setDragStepIdx(null);
                            setDragOverIdx(null);
                          }}
                          onDragEnd={() => {
                            setDragStepIdx(null);
                            setDragOverIdx(null);
                          }}
                          onClick={() => setSelectedNodeId(n.id)}
                          style={{
                            width: "100%",
                            padding: "12px 14px",
                            borderRadius: "12px",
                            border: isDropTarget
                              ? "2px dashed var(--primary)"
                              : isSelected
                                ? "1px solid var(--primary)"
                                : "1px solid var(--border)",
                            borderLeft: `4px solid ${accent}`,
                            background: "var(--surface)",
                            cursor: "grab",
                            boxShadow: isSelected
                              ? "0 0 0 3px var(--primary-soft), 0 6px 16px rgba(15, 23, 42, 0.08)"
                              : "0 2px 6px rgba(15, 23, 42, 0.05)",
                          }}
                        >
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                            <div className="row" style={{ gap: "8px", alignItems: "center" }}>
                              <span
                                style={{
                                  width: "20px",
                                  height: "20px",
                                  borderRadius: "50%",
                                  background: `${accent}20`,
                                  color: accent,
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                {idx + 1}
                              </span>
                              <strong style={{ fontSize: "12px" }}>{String(n.data?.label ?? n.type)}</strong>
                            </div>
                            <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); removeNode(n.id); }}>×</Button>
                          </div>
                          <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                            {String(n.data?.text ?? n.data?.prompt ?? n.data?.systemPrompt ?? n.data?.note ?? n.type)}
                          </div>
                        </div>
                        {idx < nodes.length - 1 && (
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "2px 0" }}>
                            <div style={{ width: "2px", height: "16px", background: "var(--border-strong)" }} />
                            <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "var(--primary)", marginTop: "-2px" }} />
                            <div style={{ width: "2px", height: "10px", background: "var(--border-strong)" }} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Step Inspector */}
            <div style={{ overflowY: "auto", borderLeft: "1px solid var(--border)", paddingLeft: "14px" }} className="stack">
              {selectedNode ? (
                <>
                  <strong style={{ fontSize: "14px" }}>Edit: {String(selectedNode.data?.label ?? selectedNode.type)}</strong>
                  {(selectedNode.type === "send_message" ||
                    selectedNode.type === "new_lead_message" ||
                    selectedNode.type === "reminder" ||
                    selectedNode.type === "template_message") && (
                    <Field label="Message Text">
                      <TextArea
                        rows={4}
                        value={String(selectedNode.data?.text ?? "")}
                        onChange={(e) => updateNodeData({ text: e.target.value })}
                      />
                    </Field>
                  )}
                  {selectedNode.type.startsWith("set_") && (
                    <Field label="Question / Prompt">
                      <TextArea
                        rows={3}
                        value={String(selectedNode.data?.prompt ?? "")}
                        onChange={(e) => updateNodeData({ prompt: e.target.value })}
                      />
                    </Field>
                  )}
                  {selectedNode.type === "ai_agent" && (
                    <Field label="AI System Prompt">
                      <TextArea
                        rows={4}
                        value={String(selectedNode.data?.systemPrompt ?? "")}
                        onChange={(e) => updateNodeData({ systemPrompt: e.target.value })}
                      />
                    </Field>
                  )}
                  <div className="row" style={{ gap: "8px", marginTop: "auto" }}>
                    <Button variant="primary" onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
                      {saveMut.isPending ? "Saving..." : "Save Flow"}
                    </Button>
                    <Button onClick={() => setCanvasModalOpen(false)}>Done</Button>
                  </div>
                </>
              ) : (
                <p className="muted">Select a step on the canvas to edit its properties.</p>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
