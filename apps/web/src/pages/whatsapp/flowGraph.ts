import type { WhatsAppFlowEdge, WhatsAppFlowNode } from "@landcrm/domain";

export interface FlowGraphState {
  nodes: WhatsAppFlowNode[];
  edges: WhatsAppFlowEdge[];
}

export function rebuildSequentialEdges(list: WhatsAppFlowNode[]): WhatsAppFlowEdge[] {
  const out: WhatsAppFlowEdge[] = [];
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (a && b) out.push({ id: `e_${a.id}_${b.id}`, source: a.id, target: b.id });
  }
  return out;
}

export function createFlowNode(type: string, label: string, index: number): WhatsAppFlowNode {
  const id = `node_${Date.now().toString().slice(-5)}_${Math.floor(Math.random() * 1000)}`;
  const defaults: Record<string, unknown> = { label };
  if (type === "send_message" || type === "new_lead_message" || type === "reminder" || type === "template_message") {
    defaults.text =
      type === "reminder"
        ? "Reminder: Your site visit is scheduled!"
        : "Hello! Welcome to LandForge Realty. How can we help you?";
  } else if (type === "set_question") {
    defaults.prompt = "What is your preferred location or budget?";
    defaults.saveTo = "answer";
  } else if (type === "set_buttons") {
    defaults.prompt = "What are you looking for?";
    defaults.buttons = ["Buy", "Rent", "Site Visit"];
    defaults.saveTo = "intent";
  } else if (type === "set_list") {
    defaults.prompt = "Select a property type:";
    defaults.items = ["Residential Plot", "3 BHK Flat", "Commercial"];
    defaults.saveTo = "property_type";
  } else if (type === "ai_agent") {
    defaults.systemPrompt = "Answer project & pricing questions concisely and qualify buyer intent.";
  } else if (type === "crm_action") {
    defaults.action = "create_or_update_lead";
    defaults.note = "Save captured answers to CRM Lead";
  }
  return {
    id,
    type,
    position: { x: 80 + index * 240, y: 120 },
    data: defaults,
  };
}

export function insertFlowNode(
  nodes: WhatsAppFlowNode[],
  type: string,
  label: string,
  insertIndex = nodes.length,
): FlowGraphState & { insertedId: string } {
  const bounded = Math.max(0, Math.min(insertIndex, nodes.length));
  const node = createFlowNode(type, label, bounded);
  const nextNodes = [...nodes];
  nextNodes.splice(bounded, 0, node);
  return { nodes: nextNodes, edges: rebuildSequentialEdges(nextNodes), insertedId: node.id };
}

export function reorderFlowNodes(nodes: WhatsAppFlowNode[], fromIdx: number, toIdx: number): FlowGraphState {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= nodes.length || toIdx >= nodes.length) {
    return { nodes, edges: rebuildSequentialEdges(nodes) };
  }
  const copy = [...nodes];
  const [moved] = copy.splice(fromIdx, 1);
  if (!moved) return { nodes, edges: rebuildSequentialEdges(nodes) };
  copy.splice(toIdx, 0, moved);
  return { nodes: copy, edges: rebuildSequentialEdges(copy) };
}

export function moveFlowNode(nodes: WhatsAppFlowNode[], index: number, delta: -1 | 1): FlowGraphState {
  return reorderFlowNodes(nodes, index, index + delta);
}

export function removeFlowNode(nodes: WhatsAppFlowNode[], id: string): FlowGraphState {
  const nextNodes = nodes.filter((n) => n.id !== id);
  return { nodes: nextNodes, edges: rebuildSequentialEdges(nextNodes) };
}

export function updateFlowNodeData(
  nodes: WhatsAppFlowNode[],
  nodeId: string | null,
  patch: Record<string, unknown>,
): WhatsAppFlowNode[] {
  if (!nodeId) return nodes;
  return nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n));
}
