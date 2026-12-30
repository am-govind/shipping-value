"""Visual WhatsApp chatflow execution engine and text-to-flow generator."""

from __future__ import annotations

import re
import uuid


PRESET_DESCRIPTIONS: dict[str, tuple[str, str]] = {
    "enquiry_bot": (
        "Real Estate Enquiry Bot",
        "1. Greet the customer warmly with our business name.\n"
        "2. Ask what they are looking for with buttons: Buy, Rent, Site visit.\n"
        "3. Ask their preferred location (typed answer).\n"
        "4. Ask their budget (typed answer).\n"
        "5. Ask their name.\n"
        "6. Save everything to CRM as a lead.\n"
        "7. Thank them and say our team will call shortly.",
    ),
    "site_visit_booking": (
        "Real Estate Site Visit Booking Bot",
        "1. Welcome to Prime Realty! Let's get your site visit scheduled quickly.\n"
        "2. Ask preferred location or project name (save to location).\n"
        "3. Ask approximate budget range (save to budget).\n"
        "4. Ask preferred date and time for the site visit (save to visit_datetime).\n"
        "5. Confirm slot with buttons: Yes, confirm!, No, change time, Ask Agent.\n"
        "6. Save to CRM and book site visit.",
    ),
    "ai_sales_agent": (
        "AI Real Estate Sales Agent",
        "1. Greet the buyer and introduce our AI assistant.\n"
        "2. Let AI Agent qualify property requirements and answer project questions.\n"
        "3. Save lead and schedule follow-up.",
    ),
    "qualify_and_update": (
        "Qualify & Update CRM",
        "1. Ask if they are looking for Residential or Commercial with buttons.\n"
        "2. Ask budget range.\n"
        "3. Save lead to CRM, add remark, and move stage to Qualified.",
    ),
}


def generate_flow_from_text(description: str, preset: str | None = None) -> dict:
    """Convert a natural-language flow description into visual nodes & edges."""
    if preset and preset in PRESET_DESCRIPTIONS and len(description.strip()) < 10:
        flow_name, description = PRESET_DESCRIPTIONS[preset]
    else:
        flow_name = PRESET_DESCRIPTIONS[preset][0] if preset in PRESET_DESCRIPTIONS else "Custom WhatsApp Automation"

    lines = [re.sub(r"^\d+[\).\s]+", "", ln.strip()) for ln in description.splitlines() if ln.strip()]
    if not lines:
        lines = ["Greet the customer warmly.", "Ask how we can help today.", "Save lead to CRM."]

    nodes: list[dict] = []
    edges: list[dict] = []
    x = 80
    y = 140
    prev_id: str | None = None

    for idx, line in enumerate(lines):
        low = line.lower()
        nid = f"node_{idx + 1}"
        if "button" in low:
            # Extract options after ':' if present
            opts = ["Buy", "Rent", "Site Visit"]
            if ":" in line:
                tail = line.split(":", 1)[1]
                parsed = [o.strip(" .") for o in re.split(r"[,/]", tail) if o.strip(" .")]
                if parsed:
                    opts = parsed[:3]
            node = {
                "id": nid,
                "type": "set_buttons",
                "position": {"x": x, "y": y},
                "data": {
                    "label": "Set Buttons",
                    "prompt": line.split(":", 1)[0].strip(),
                    "buttons": opts[:3],
                    "saveTo": "selection",
                },
            }
        elif "list" in low:
            node = {
                "id": nid,
                "type": "set_list",
                "position": {"x": x, "y": y},
                "data": {
                    "label": "Set List",
                    "prompt": line,
                    "items": ["Residential Plot", "Villa", "Commercial Space"],
                    "saveTo": "property_type",
                },
            }
        elif "ai agent" in low or "ai assistant" in low:
            node = {
                "id": nid,
                "type": "ai_agent",
                "position": {"x": x, "y": y},
                "data": {
                    "label": "AI Agent",
                    "systemPrompt": "Answer property & pricing questions concisely and qualify buyer intent.",
                },
            }
        elif any(k in low for k in ("save", "crm", "remark", "follow-up", "follow up", "site visit", "move stage", "assign")):
            node = {
                "id": nid,
                "type": "crm_action",
                "position": {"x": x, "y": y},
                "data": {
                    "label": "CRM Action",
                    "action": "create_or_update_lead",
                    "note": line,
                },
            }
        elif any(k in low for k in ("ask", "question", "budget", "location", "name", "date", "time", "typed")):
            var_name = "answer"
            for candidate in ("location", "budget", "name", "visit_datetime", "phone", "email"):
                if candidate.replace("_", " ") in low or candidate in low:
                    var_name = candidate
                    break
            node = {
                "id": nid,
                "type": "set_question",
                "position": {"x": x, "y": y},
                "data": {
                    "label": "Set Question",
                    "prompt": line,
                    "saveTo": var_name,
                },
            }
        else:
            node = {
                "id": nid,
                "type": "send_message",
                "position": {"x": x, "y": y},
                "data": {
                    "label": "Send Message",
                    "text": line,
                },
            }

        nodes.append(node)
        if prev_id is not None:
            edges.append({"id": f"edge_{prev_id}_{nid}", "source": prev_id, "target": nid})
        prev_id = nid
        x += 280

    return {
        "name": flow_name,
        "nodes": nodes,
        "edges": edges,
        "summary": f"Generated {len(nodes)} steps and {len(edges)} connections",
    }


def _render_vars(text: str, variables: dict) -> str:
    def _sub(match):
        key = match.group(1).strip()
        return str(variables.get(key, match.group(0)))

    return re.sub(r"\{\{([^}]+)\}\}", _sub, text or "")


def simulate_flow_step(nodes: list[dict], edges: list[dict], *, user_message: str = "", session_state: dict | None = None) -> dict:
    """Advance a flow graph one interactive turn for Live Preview or webhook execution."""
    state = dict(session_state or {})
    variables = dict(state.get("variables") or {})
    node_map = {n["id"]: n for n in nodes if "id" in n}
    next_map: dict[str, str] = {}
    for e in edges:
        if e.get("source") and e.get("target") and e["source"] not in next_map:
            next_map[e["source"]] = e["target"]

    current_id = state.get("current_node_id")
    if not nodes:
        return {"replies": [], "waiting_for_reply": False, "completed": True, "session_state": state}

    # If waiting on a question/buttons/list node, store user's reply and advance
    if current_id and current_id in node_map and state.get("waiting_for_reply"):
        cur = node_map[current_id]
        save_to = (cur.get("data") or {}).get("saveTo") or "reply"
        if user_message:
            variables[save_to] = user_message
        current_id = next_map.get(current_id)
    elif not current_id:
        current_id = nodes[0]["id"]

    replies: list[dict] = []
    crm_actions: list[dict] = []
    waiting = False
    steps = 0

    while current_id and current_id in node_map and steps < 25:
        steps += 1
        node = node_map[current_id]
        ntype = node.get("type", "send_message")
        data = node.get("data") or {}

        if ntype in ("send_message", "new_lead_message", "reminder", "template_message"):
            text = _render_vars(str(data.get("text") or data.get("prompt") or "Hello!"), variables)
            replies.append({"type": "text", "text": text, "node_id": current_id})
            current_id = next_map.get(current_id)
        elif ntype == "ai_agent":
            replies.append({
                "type": "text",
                "text": f"AI Assistant: Thanks for sharing! Our team has noted your preferences ({', '.join(f'{k}: {v}' for k, v in variables.items()) or 'general enquiry'}).",
                "node_id": current_id,
            })
            current_id = next_map.get(current_id)
        elif ntype == "crm_action":
            crm_actions.append({"action": data.get("action", "create_or_update_lead"), "note": data.get("note"), "variables": dict(variables)})
            current_id = next_map.get(current_id)
        elif ntype in ("set_question", "set_buttons", "set_list"):
            prompt = _render_vars(str(data.get("prompt") or data.get("text") or "Please reply:"), variables)
            reply_obj: dict = {"type": ntype, "text": prompt, "node_id": current_id}
            if ntype == "set_buttons":
                reply_obj["buttons"] = list(data.get("buttons") or [])
            elif ntype == "set_list":
                reply_obj["items"] = list(data.get("items") or [])
            replies.append(reply_obj)
            waiting = True
            break
        else:
            current_id = next_map.get(current_id)

    completed = not waiting and current_id is None
    new_state = {
        "current_node_id": current_id,
        "waiting_for_reply": waiting,
        "variables": variables,
        "completed": completed,
        "trace_id": state.get("trace_id") or uuid.uuid4().hex[:8],
    }
    return {
        "replies": replies,
        "crm_actions": crm_actions,
        "waiting_for_reply": waiting,
        "completed": completed,
        "session_state": new_state,
    }


def advance_inbound_flow(db, acc, conv, text_body: str, gateway) -> None:
    """Deep WhatsAppFlowRuntime entry point: loads/saves execution, steps graph, dispatches replies, records CRM lead."""
    from sqlalchemy import select

    from app.core.db import utcnow
    from app.modules.sales.leads import create_or_match_lead
    from app.modules.sales.models import LeadActivity
    from app.modules.whatsapp.models import WhatsAppFlow, WhatsAppFlowExecution, WhatsAppMessage

    exec_row = db.scalar(
        select(WhatsAppFlowExecution)
        .where(
            WhatsAppFlowExecution.tenant_id == acc.tenant_id,
            WhatsAppFlowExecution.contact_phone == conv.contact_phone,
            WhatsAppFlowExecution.status.in_(["active", "waiting_reply"]),
        )
        .order_by(WhatsAppFlowExecution.last_step_at.desc())
    )
    flow: WhatsAppFlow | None = None
    state: dict = {}
    if exec_row:
        flow = db.get(WhatsAppFlow, exec_row.flow_id)
        if flow and flow.is_active:
            state = {
                "current_node_id": exec_row.current_node_id,
                "waiting_for_reply": True,
                "variables": exec_row.variables,
            }
        else:
            exec_row = None

    if flow is None:
        flow = db.scalar(
            select(WhatsAppFlow)
            .where(
                WhatsAppFlow.tenant_id == acc.tenant_id,
                WhatsAppFlow.is_active.is_(True),
                WhatsAppFlow.category == "incoming",
            )
            .order_by(WhatsAppFlow.updated_at.desc())
        )
        if flow is None:
            return
        flow.entered_count += 1
        exec_row = WhatsAppFlowExecution(
            tenant_id=acc.tenant_id,
            flow_id=flow.id,
            contact_phone=conv.contact_phone,
            lead_id=conv.lead_id,
            status="active",
        )
        db.add(exec_row)

    res = simulate_flow_step(flow.nodes or [], flow.edges or [], user_message=text_body, session_state=state)
    new_state = res["session_state"]
    exec_row.current_node_id = new_state.get("current_node_id")
    exec_row.variables = new_state.get("variables") or {}
    exec_row.status = "waiting_reply" if res["waiting_for_reply"] else "completed"
    exec_row.last_step_at = utcnow()

    for reply in res["replies"]:
        rtext = reply.get("text") or ""
        if not rtext:
            continue
        meta_res = gateway.send_text(to_phone=conv.contact_phone, body=rtext)
        db.add(
            WhatsAppMessage(
                tenant_id=acc.tenant_id,
                conversation_id=conv.id,
                direction="outbound",
                message_type="text",
                body=rtext,
                meta_message_id=meta_res.meta_message_id,
                status="sent" if meta_res.ok else "failed",
                category="SERVICE",
                flow_id=flow.id,
            )
        )
        flow.sent_count += 1
        conv.last_message_at = utcnow()
        conv.last_message_preview = rtext[:280]

    for crm_act in res.get("crm_actions") or []:
        vars_dict = crm_act.get("variables") or {}
        if conv.lead_id is None:
            lead, _ = create_or_match_lead(
                db,
                tenant_id=acc.tenant_id,
                name=str(vars_dict.get("name") or conv.contact_name or conv.contact_phone),
                phone=conv.contact_phone,
                source="whatsapp",
                primary_source="whatsapp",
                status="new",
                notes=str(crm_act.get("note") or ""),
                on_duplicate="return_existing",
            )
            conv.lead_id = lead.id
            exec_row.lead_id = lead.id
        if conv.lead_id:
            db.add(
                LeadActivity(
                    tenant_id=acc.tenant_id,
                    lead_id=conv.lead_id,
                    activity_type="whatsapp",
                    occurred_at=utcnow(),
                    summary=f"WhatsApp automation captured: {vars_dict}",
                )
            )
