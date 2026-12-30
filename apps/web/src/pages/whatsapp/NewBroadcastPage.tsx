import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Button, Card, Field, Input, PageHeader, Select, TextArea } from "../../components/ui";
import { api } from "../../lib/api";

export function NewBroadcastPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [rawPhones, setRawPhones] = useState("");
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);

  const { data: templates = [] } = useQuery({
    queryKey: ["whatsapp", "templates"],
    queryFn: () => api.whatsapp.templates(),
  });
  const { data: leads = [] } = useQuery({
    queryKey: ["sales", "leads"],
    queryFn: () => api.sales.leads(),
  });
  const { data: account } = useQuery({
    queryKey: ["whatsapp", "profile"],
    queryFn: () => api.whatsapp.profile(),
  });

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) ?? templates[0] ?? null,
    [templates, templateId],
  );

  const parsedRecipients = useMemo(() => {
    return rawPhones
      .split(/\r?\n/)
      .map((ln) => ln.trim())
      .filter(Boolean)
      .map((ln) => {
        const [phone = "", contactName] = ln.split(",").map((s) => s.trim());
        return { phone, name: contactName || undefined, variables: contactName ? [contactName] : [] };
      })
      .filter((r) => r.phone.length >= 5);
  }, [rawPhones]);

  const totalCount = parsedRecipients.length + selectedLeadIds.length;

  const { data: estimate } = useQuery({
    queryKey: ["whatsapp", "estimate", activeTemplate?.id, totalCount],
    queryFn: () => api.whatsapp.estimateBroadcast(activeTemplate!.id, totalCount),
    enabled: Boolean(activeTemplate?.id),
  });

  const sendMut = useMutation({
    mutationFn: () =>
      api.whatsapp.createBroadcast({
        name: name.trim(),
        broadcast_type: "individual",
        template_id: activeTemplate!.id,
        recipients: parsedRecipients,
        lead_ids: selectedLeadIds,
        send_now: true,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "broadcasts"] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "overview"] });
      navigate("/whatsapp/broadcast");
    },
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="New broadcast"
        subtitle="Create and send a bulk campaign"
        actions={
          <div className="row" style={{ gap: "8px" }}>
            <span className="badge">Balance: {account?.credit_balance ?? "0.00"} {account?.currency ?? "INR"}</span>
            <Link to="/whatsapp/broadcast" className="btn">Back</Link>
            <Button
              variant="primary"
              disabled={!name.trim() || !activeTemplate || totalCount === 0 || sendMut.isPending}
              onClick={() => sendMut.mutate()}
            >
              {sendMut.isPending ? "Sending..." : "Send broadcast"}
            </Button>
          </div>
        }
      />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: "18px", alignItems: "start" }}>
        <div className="stack" style={{ gap: "16px" }}>
          <Card title="Broadcast Details">
            <div className="stack" style={{ gap: "12px" }}>
              <div className="row" style={{ justifyContent: "space-between", background: "var(--primary-soft)", border: "1px solid var(--primary-border)", color: "var(--text)", padding: "10px 14px", borderRadius: "8px" }}>
                <span>Broadcast Cost ({totalCount} recipients)</span>
                <strong>{estimate ? `${estimate.estimated_cost} ${estimate.currency}` : "0.00 INR"}</strong>
              </div>
              <Field label="Broadcast Name">
                <Input placeholder="Diwali Plot Offer" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Template">
                <Select
                  value={activeTemplate?.id ?? ""}
                  placeholder={templates.length === 0 ? "No templates available" : undefined}
                  onChange={(e) => setTemplateId(e.target.value)}
                  options={templates.map((t) => ({ value: t.id, label: `${t.name} (${t.category})` }))}
                />
              </Field>
            </div>
          </Card>

          <Card title="Recipients">
            <div className="stack" style={{ gap: "12px" }}>
              <Field label="Phone list (CSV lines: phone,name)">
                <TextArea
                  rows={4}
                  placeholder="+919876543210,Ramesh&#10;+919988776655,Suresh"
                  value={rawPhones}
                  onChange={(e) => setRawPhones(e.target.value)}
                />
              </Field>
              <div>
                <div className="muted" style={{ fontSize: "12px", marginBottom: "6px" }}>Or include CRM Leads ({selectedLeadIds.length} selected)</div>
                <div style={{ maxHeight: "160px", overflowY: "auto", border: "1px solid var(--border)", borderRadius: "8px", padding: "8px" }}>
                  {leads.filter((l) => l.phone).map((l) => (
                    <label key={l.id} className="row" style={{ gap: "8px", padding: "4px 0", fontSize: "13px" }}>
                      <input
                        type="checkbox"
                        checked={selectedLeadIds.includes(l.id)}
                        onChange={(e) =>
                          setSelectedLeadIds((prev) =>
                            e.target.checked ? [...prev, l.id] : prev.filter((x) => x !== l.id),
                          )
                        }
                      />
                      <span>{l.name} ({l.phone})</span>
                    </label>
                  ))}
                  {leads.filter((l) => l.phone).length === 0 && <span className="muted">No CRM leads with phone numbers.</span>}
                </div>
              </div>
            </div>
          </Card>
        </div>

        <Card title="Preview">
          <div style={{ background: "var(--surface-subtle)", border: "1px solid var(--border)", borderRadius: "12px", padding: "14px", minHeight: "320px" }}>
            <div style={{ background: "#075e54", color: "#fff", padding: "8px 12px", borderRadius: "8px 8px 0 0", fontSize: "13px", fontWeight: 600 }}>
              {account?.business_name ?? "LandForge CRM"}
            </div>
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderTop: "none", padding: "12px", borderRadius: "0 0 8px 8px", fontSize: "13px", whiteSpace: "pre-wrap", color: "var(--text)" }}>
              {activeTemplate ? activeTemplate.body_text : "Select a template to see preview..."}
            </div>
            <div className="muted" style={{ fontSize: "12px", marginTop: "12px" }}>
              <div>Name: {name || "Untitled Broadcast"}</div>
              <div>Recipients: {totalCount}</div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
