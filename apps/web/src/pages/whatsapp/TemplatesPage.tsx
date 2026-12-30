import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, TextArea } from "../../components/ui";
import { api } from "../../lib/api";

export function TemplatesPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState("");
  const [tplCat, setTplCat] = useState<"MARKETING" | "UTILITY" | "AUTHENTICATION">("MARKETING");
  const [language, setLanguage] = useState("en");
  const [headerType, setHeaderType] = useState<"NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT">("NONE");
  const [headerText, setHeaderText] = useState("");
  const [bodyText, setBodyText] = useState("Hi {{1}}, thank you for your enquiry on LandForge CRM!");
  const [footerText, setFooterText] = useState("");
  const [submitToMeta, setSubmitToMeta] = useState(false);

  const { data: templates = [], isLoading } = useQuery({
    queryKey: ["whatsapp", "templates", q, category, status],
    queryFn: () => api.whatsapp.templates({ q: q || undefined, category: category || undefined, status: status || undefined }),
  });

  const syncMut = useMutation({
    mutationFn: () => api.whatsapp.syncTemplates(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["whatsapp", "templates"] }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.whatsapp.createTemplate({
        name: name.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_"),
        category: tplCat,
        language,
        header_type: headerType,
        header_text: headerType === "TEXT" ? headerText : null,
        body_text: bodyText,
        footer_text: footerText || null,
        submit_to_meta: submitToMeta,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "templates"] });
      setCreateOpen(false);
      setName("");
    },
  });

  const delMut = useMutation({
    mutationFn: (id: string) => api.whatsapp.deleteTemplate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["whatsapp", "templates"] }),
  });

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="Templates"
        subtitle="Message templates for broadcasts and automations"
        actions={
          <div className="row" style={{ gap: "8px" }}>
            <Button onClick={() => syncMut.mutate()} disabled={syncMut.isPending}>
              {syncMut.isPending ? "Syncing..." : "Sync from Meta"}
            </Button>
            <Button variant="primary" onClick={() => setCreateOpen(true)}>+ New Template</Button>
          </div>
        }
      />

      <Card>
        <div className="row" style={{ gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ flex: "1 1 240px" }}>
            <Input placeholder="Search templates..." value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select
            value={category}
            placeholder="All Categories"
            onChange={(e) => setCategory(e.target.value)}
            options={["MARKETING", "UTILITY", "AUTHENTICATION"]}
          />
          <Select
            value={status}
            placeholder="All Status"
            onChange={(e) => setStatus(e.target.value)}
            options={["APPROVED", "PENDING", "REJECTED"]}
          />
          <div className="row" style={{ gap: "4px" }}>
            <Button variant={view === "grid" ? "primary" : "default"} onClick={() => setView("grid")}>Grid</Button>
            <Button variant={view === "list" ? "primary" : "default"} onClick={() => setView("list")}>List</Button>
          </div>
        </div>
      </Card>

      {isLoading ? (
        <Card><p className="muted">Loading templates...</p></Card>
      ) : templates.length === 0 ? (
        <Card><p className="muted">No templates yet. Create your first template or sync from Meta WABA.</p></Card>
      ) : (
        <div className={view === "grid" ? "grid grid-3" : "stack"} style={{ gap: "14px" }}>
          {templates.map((t) => (
            <Card key={t.id}>
              <div className="stack" style={{ gap: "10px" }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: "14px" }}>{t.name}</strong>
                  <Button size="sm" onClick={() => delMut.mutate(t.id)} disabled={delMut.isPending}>Delete</Button>
                </div>
                <div className="row" style={{ gap: "6px", flexWrap: "wrap" }}>
                  <Badge tone="info">{t.category}</Badge>
                  <Badge tone={t.status === "APPROVED" ? "success" : t.status === "PENDING" ? "warning" : "danger"}>{t.status}</Badge>
                  <Badge>{t.language.toUpperCase()}</Badge>
                  <Badge>{t.header_type}</Badge>
                </div>
                <div style={{ background: "var(--surface-subtle)", border: "1px solid var(--border)", padding: "12px", borderRadius: "10px", fontSize: "13px", whiteSpace: "pre-wrap", color: "var(--text)" }}>
                  {t.header_text && <div style={{ fontWeight: 700, marginBottom: "4px" }}>{t.header_text}</div>}
                  {t.body_text}
                  {t.footer_text && <div className="muted" style={{ fontSize: "11px", marginTop: "6px" }}>{t.footer_text}</div>}
                </div>
                <div className="row muted" style={{ justifyContent: "space-between", fontSize: "11px" }}>
                  <span>Updated {new Date(t.updated_at).toLocaleDateString()}</span>
                  <span>{t.variable_count} variable(s)</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {createOpen && (
        <Modal title="New WhatsApp Template" onClose={() => setCreateOpen(false)}>
          <div className="stack" style={{ gap: "12px" }}>
            <Field label="Template Name (lowercase + underscores)">
              <Input placeholder="enquiry_welcome" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="grid grid-2">
              <Field label="Category">
                <Select
                  value={tplCat}
                  onChange={(e) => setTplCat(e.target.value as typeof tplCat)}
                  options={["MARKETING", "UTILITY", "AUTHENTICATION"]}
                />
              </Field>
              <Field label="Language">
                <Input value={language} onChange={(e) => setLanguage(e.target.value)} />
              </Field>
            </div>
            <Field label="Header Type">
              <Select
                value={headerType}
                onChange={(e) => setHeaderType(e.target.value as typeof headerType)}
                options={["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT"]}
              />
            </Field>
            {headerType === "TEXT" && (
              <Field label="Header Text">
                <Input value={headerText} onChange={(e) => setHeaderText(e.target.value)} />
              </Field>
            )}
            <Field label="Body Text (use {{1}}, {{2}} for variables)">
              <TextArea rows={4} value={bodyText} onChange={(e) => setBodyText(e.target.value)} />
            </Field>
            <Field label="Footer Text (optional)">
              <Input value={footerText} onChange={(e) => setFooterText(e.target.value)} />
            </Field>
            <label className="row" style={{ gap: "8px", alignItems: "center", fontSize: "13px" }}>
              <input type="checkbox" checked={submitToMeta} onChange={(e) => setSubmitToMeta(e.target.checked)} />
              Submit directly to Meta for approval
            </label>
            <Button variant="primary" disabled={!name.trim() || !bodyText.trim() || createMut.isPending} onClick={() => createMut.mutate()}>
              {createMut.isPending ? "Saving..." : "Save Template"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
