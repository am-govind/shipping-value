import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from "../../components/ui";
import { api } from "../../lib/api";

export function WhatsAppChatPage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [contactName, setContactName] = useState("");

  const { data: conversations = [] } = useQuery({
    queryKey: ["whatsapp", "conversations"],
    queryFn: () => api.whatsapp.conversations(),
  });
  const activeId = selectedId ?? conversations[0]?.id ?? null;

  const { data: messages = [] } = useQuery({
    queryKey: ["whatsapp", "messages", activeId],
    queryFn: () => api.whatsapp.messages(activeId!),
    enabled: Boolean(activeId),
  });
  const { data: templates = [] } = useQuery({
    queryKey: ["whatsapp", "templates"],
    queryFn: () => api.whatsapp.templates(),
  });

  const startMut = useMutation({
    mutationFn: () => api.whatsapp.startConversation({ phone, contact_name: contactName || undefined }),
    onSuccess: (conv) => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "conversations"] });
      setSelectedId(conv.id);
      setNewOpen(false);
      setPhone("");
      setContactName("");
    },
  });

  const sendMut = useMutation({
    mutationFn: () =>
      templateId
        ? api.whatsapp.sendMessage(activeId!, { template_id: templateId, variables: [] })
        : api.whatsapp.sendMessage(activeId!, { body: text }),
    onSuccess: () => {
      setText("");
      setTemplateId("");
      qc.invalidateQueries({ queryKey: ["whatsapp", "messages", activeId] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "conversations"] });
    },
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="WhatsApp Chat"
        subtitle="1:1 Meta Cloud API inbox"
        actions={<Button variant="primary" onClick={() => setNewOpen(true)}>+ New Chat</Button>}
      />

      <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: "16px", minHeight: "520px" }}>
        <Card title="Conversations">
          <div className="stack" style={{ gap: "6px" }}>
            {conversations.length === 0 && <p className="muted">No WhatsApp conversations yet.</p>}
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                style={{
                  textAlign: "left",
                  padding: "10px",
                  borderRadius: "8px",
                  border: c.id === activeId ? "1px solid var(--primary-border)" : "1px solid var(--border)",
                  background: c.id === activeId ? "var(--primary-soft)" : "transparent",
                  color: "var(--text)",
                  cursor: "pointer",
                }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{c.contact_name || c.contact_phone}</strong>
                  {c.unread_count > 0 && <Badge tone="info">{c.unread_count}</Badge>}
                </div>
                <div className="muted" style={{ fontSize: "12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {c.last_message_preview || c.contact_phone}
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card title="Messages">
          {!activeId ? (
            <p className="muted">Select or start a conversation to send WhatsApp messages.</p>
          ) : (
            <div className="stack" style={{ gap: "12px", minHeight: "420px", justifyContent: "space-between" }}>
              <div className="stack" style={{ gap: "8px", maxHeight: "380px", overflowY: "auto", padding: "8px 0" }}>
                {messages.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: m.direction === "outbound" ? "flex-end" : "flex-start",
                      maxWidth: "75%",
                      padding: "8px 12px",
                      borderRadius: "10px",
                      background: m.direction === "outbound" ? "rgba(22, 163, 74, 0.18)" : "var(--muted-bg)",
                      color: "var(--text)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ fontSize: "13px", whiteSpace: "pre-wrap" }}>{m.body}</div>
                    <div className="muted" style={{ fontSize: "10px", marginTop: "4px" }}>
                      {m.message_type} · {m.status} · {new Date(m.created_at).toLocaleTimeString()}
                    </div>
                  </div>
                ))}
              </div>

              <div className="stack" style={{ gap: "8px", borderTop: "1px solid var(--border)", paddingTop: "10px" }}>
                <Select
                  value={templateId}
                  placeholder="Free-text reply (24h window)"
                  onChange={(e) => setTemplateId(e.target.value)}
                  options={templates.map((t) => ({ value: t.id, label: `Template: ${t.name}` }))}
                />
                <div className="row" style={{ gap: "8px" }}>
                  <Input
                    placeholder={templateId ? "Using selected template..." : "Type a WhatsApp message..."}
                    value={text}
                    disabled={Boolean(templateId)}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <Button
                    variant="primary"
                    disabled={sendMut.isPending || (!templateId && !text.trim())}
                    onClick={() => sendMut.mutate()}
                  >
                    Send
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>

      {newOpen && (
        <Modal title="Start WhatsApp Chat" onClose={() => setNewOpen(false)}>
          <div className="stack" style={{ gap: "12px" }}>
            <Field label="Phone (with country code)">
              <Input placeholder="+919876543210" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label="Contact Name (optional)">
              <Input placeholder="Ramesh Gowda" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </Field>
            <Button variant="primary" disabled={!phone.trim() || startMut.isPending} onClick={() => startMut.mutate()}>
              Start Conversation
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
