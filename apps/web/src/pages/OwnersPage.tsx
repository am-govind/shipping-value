import { humanize, P, type Owner } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import {
  Badge,
  Button,
  Card,
  clean,
  Empty,
  Field,
  Input,
  KV,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextArea,
  useAction,
  useForm,
} from "../components/ui";
import { api } from "../lib/api";
import { Can, useMe } from "../lib/auth";
import { loadUserPrefs } from "../lib/prefs";

const OWNER_TYPES = ["individual", "organization", "trust", "huf", "government", "other"] as const;
const READINESS = ["unknown", "not_interested", "considering", "ready_to_sell"] as const;
const CONTACT_KINDS = ["phone", "email", "whatsapp", "address", "other"] as const;
const KYC_STATUSES = ["pending", "verified", "rejected"] as const;

function getOwnerPhone(o: Owner): string | null {
  const wa = o.contacts.find((c) => c.kind === "whatsapp");
  if (wa) return wa.value;
  const primaryPhone = o.contacts.find((c) => c.kind === "phone" && c.is_primary);
  if (primaryPhone) return primaryPhone.value;
  const anyPhone = o.contacts.find((c) => c.kind === "phone");
  return anyPhone?.value ?? null;
}

function whatsappUrl(raw: string, text?: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10) digits = `91${digits}`;
  const qs = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${digits}${qs}`;
}

function WhatsAppIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

export function OwnersPage() {
  const me = useMe();
  const waTemplate = loadUserPrefs(me.id).whatsappTemplate;
  const [q, setQ] = useState("");
  const [readinessFilter, setReadinessFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [kycFilter, setKycFilter] = useState("all");
  const [contactFilter, setContactFilter] = useState("all");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tileModal, setTileModal] = useState<"all" | "verified" | "ready" | "phone" | null>(null);
  const list = useQuery({ queryKey: ["owners", q], queryFn: () => api.owners.list({ q, limit: 100 }) });

  const allOwners = list.data?.items ?? [];
  const verifiedCount = allOwners.filter((o) => o.verification_status === "verified").length;
  const readyCount = allOwners.filter((o) => o.readiness === "ready_to_sell").length;
  const withPhoneCount = allOwners.filter((o) => !!getOwnerPhone(o)).length;

  const filteredOwners = allOwners.filter((o) => {
    if (readinessFilter !== "all" && o.readiness !== readinessFilter) return false;
    if (typeFilter !== "all" && o.owner_type !== typeFilter) return false;
    if (kycFilter !== "all" && o.verification_status !== kycFilter) return false;
    const hasPhone = !!getOwnerPhone(o);
    if (contactFilter === "has_phone" && !hasPhone) return false;
    if (contactFilter === "missing" && o.contacts.length > 0) return false;
    return true;
  });
  const hasFilters = !!(q || readinessFilter !== "all" || typeFilter !== "all" || kycFilter !== "all" || contactFilter !== "all");

  function resetFilters() {
    setQ("");
    setReadinessFilter("all");
    setTypeFilter("all");
    setKycFilter("all");
    setContactFilter("all");
  }

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Landowners registry"
        subtitle="Manage landholder identities, Aadhaar / PAN KYC verification, acquisition readiness, and direct WhatsApp outreach."
        actions={
          <div className="row">
            <Tabs
              value={view}
              onChange={setView}
              tabs={[
                { key: "cards", label: "Cards" },
                { key: "table", label: "Table" },
              ]}
            />
            <Can p={P.OWNER_WRITE}>
              <Button variant="primary" onClick={() => setCreating(true)}>
                + New owner
              </Button>
            </Can>
          </div>
        }
      />

      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat label="Total Landowners" value={allOwners.length} tone="neutral" hint="Registered land titleholders" onClick={() => setTileModal("all")} />
        <Stat
          label="KYC Verified"
          value={`${verifiedCount} of ${allOwners.length}`}
          tone="success"
          hint={`${allOwners.length > 0 ? Math.round((verifiedCount / allOwners.length) * 100) : 0}% identity verified`}
          onClick={() => setTileModal("verified")}
        />
        <Stat label="Ready to Sell" value={readyCount} tone="info" hint="High acquisition readiness" onClick={() => setTileModal("ready")} />
        <Stat
          label="WhatsApp / Phone Ready"
          value={`${withPhoneCount} of ${allOwners.length}`}
          tone={withPhoneCount > 0 ? "success" : "neutral"}
          hint="Direct outreach enabled"
          onClick={() => setTileModal("phone")}
        />
      </div>

      {/* 2. Owners Workspace Card */}
      <Card
        title={`Landowner records (${filteredOwners.length})`}
        actions={
          hasFilters ? (
            <Button size="sm" variant="ghost" onClick={resetFilters}>
              Reset filters
            </Button>
          ) : undefined
        }
      >
        <div className="stack" style={{ gap: "14px" }}>
          {/* Filter Toolbar */}
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 220px", minWidth: "180px" }}>
              <Input
                placeholder="Search name, code, phone, Aadhaar…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div style={{ flex: "0 1 150px", minWidth: "130px" }}>
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                options={[
                  { value: "all", label: "All entity types" },
                  ...OWNER_TYPES.map((t) => ({ value: t, label: humanize(t) })),
                ]}
              />
            </div>
            <div style={{ flex: "0 1 140px", minWidth: "120px" }}>
              <Select
                value={kycFilter}
                onChange={(e) => setKycFilter(e.target.value)}
                options={[
                  { value: "all", label: "All KYC" },
                  ...KYC_STATUSES.map((k) => ({ value: k, label: `KYC: ${humanize(k)}` })),
                ]}
              />
            </div>
            <div style={{ flex: "0 1 165px", minWidth: "140px" }}>
              <Select
                value={contactFilter}
                onChange={(e) => setContactFilter(e.target.value)}
                options={[
                  { value: "all", label: "All contacts" },
                  { value: "has_phone", label: "WhatsApp / Phone" },
                  { value: "missing", label: "Missing contact" },
                ]}
              />
            </div>
            <div className="row" style={{ gap: "4px", marginLeft: "auto" }}>
              {(["all", "ready_to_sell", "considering", "not_interested", "unknown"] as const).map((rd) => (
                <Button
                  key={rd}
                  size="sm"
                  variant={readinessFilter === rd ? "primary" : "default"}
                  onClick={() => setReadinessFilter(rd)}
                >
                  {rd === "all"
                    ? "All"
                    : rd === "ready_to_sell"
                      ? `Ready (${readyCount})`
                      : humanize(rd)}
                </Button>
              ))}
            </div>
          </div>

          {list.isLoading ? (
            <LoadingState label="Loading landowners…" />
          ) : filteredOwners.length === 0 ? (
            <Empty>No landowner records match your filters.</Empty>
          ) : view === "cards" ? (
            <div className="grid grid-3">
              {filteredOwners.map((o) => {
                const initials = o.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "O";
                const phone = getOwnerPhone(o);
                const waLink = phone ? whatsappUrl(phone, waTemplate.replace(/\{name\}/g, o.full_name)) : null;
                const primary = o.contacts.find((c) => c.is_primary) ?? o.contacts[0];
                return (
                  <div
                    key={o.id}
                    className="card"
                    style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px", cursor: "pointer" }}
                    onClick={() => setOpenId(o.id)}
                  >
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "nowrap" }}>
                      <div className="row" style={{ gap: 10, minWidth: 0, flexWrap: "nowrap" }}>
                        <span className="org-avatar" style={{ marginTop: 0 }}>{initials}</span>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.full_name}</strong>
                          <span className="muted small mono">{o.code} · {humanize(o.owner_type)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="row" style={{ gap: 6 }}>
                      <StatusBadge status={o.verification_status} />
                      <StatusBadge status={o.readiness} />
                    </div>

                    <div className="small" style={{ color: "var(--text-secondary)", minHeight: 20 }}>
                      {primary ? (
                        <span><strong>{primary.value}</strong> <span className="muted">({humanize(primary.kind)})</span></span>
                      ) : (
                        <span className="muted">No contact on file</span>
                      )}
                    </div>

                    <div className="row" style={{ marginTop: "auto", paddingTop: 10, borderTop: "1px solid var(--border)", justifyContent: "space-between" }} onClick={(e) => e.stopPropagation()}>
                      {waLink ? (
                        <a
                          href={waLink}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                          style={{ background: "#dcfce7", borderColor: "#bbf7d0", color: "#166534" }}
                        >
                          <WhatsAppIcon /> WhatsApp
                        </a>
                      ) : (
                        <span className="muted small">Add phone to message</span>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setOpenId(o.id)}>
                        Details →
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Table
              rows={filteredOwners}
              onRowClick={(o) => setOpenId(o.id)}
              empty="No landowner records match your search."
              columns={[
                {
                  key: "code",
                  header: "Code",
                  render: (o) => <span className="mono small bold" style={{ whiteSpace: "nowrap", color: "var(--text-secondary)" }}>{o.code}</span>,
                },
                {
                  key: "name",
                  header: "Full Legal Name",
                  render: (o) => {
                    const initials = o.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "O";
                    const sub = [o.local_name, o.relation_name ? `c/o ${o.relation_name}` : ""].filter(Boolean).join(" · ");
                    return (
                      <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                        <span className="org-avatar" style={{ marginTop: 0 }}>{initials}</span>
                        <div>
                          <strong style={{ display: "block" }}>{o.full_name}</strong>
                          {sub && <div className="muted small">{sub}</div>}
                        </div>
                      </div>
                    );
                  },
                },
                {
                  key: "type",
                  header: "Entity Type",
                  render: (o) => <span style={{ textTransform: "capitalize" }}>{o.owner_type}</span>,
                },
                {
                  key: "ver",
                  header: "KYC Identity",
                  render: (o) => <StatusBadge status={o.verification_status} />,
                },
                {
                  key: "ready",
                  header: "Acquisition Readiness",
                  render: (o) => <StatusBadge status={o.readiness} />,
                },
                {
                  key: "contact",
                  header: "Primary Contact",
                  render: (o) => {
                    const c = o.contacts.find((item) => item.is_primary) ?? o.contacts[0];
                    return c ? (
                      <div>
                        <strong style={{ display: "block" }}>{c.value}</strong>
                        <span className="muted small" style={{ textTransform: "capitalize" }}>{c.kind}</span>
                      </div>
                    ) : (
                      <span className="muted">—</span>
                    );
                  },
                },
                {
                  key: "wa",
                  header: "",
                  align: "right",
                  render: (o) => {
                    const phone = getOwnerPhone(o);
                    const waLink = phone ? whatsappUrl(phone, waTemplate.replace(/\{name\}/g, o.full_name)) : null;
                    return waLink ? (
                      <a
                        href={waLink}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm"
                        style={{ background: "#dcfce7", borderColor: "#bbf7d0", color: "#166534" }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <WhatsAppIcon /> WhatsApp
                      </a>
                    ) : null;
                  },
                },
              ]}
            />
          )}
        </div>
      </Card>
      {creating && <OwnerForm onClose={() => setCreating(false)} />}
      {openId && <OwnerDetail id={openId} onClose={() => setOpenId(null)} />}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All landowners"
              : tileModal === "verified"
                ? "KYC verified landowners"
                : tileModal === "ready"
                  ? "Ready to sell landowners"
                  : "WhatsApp / Phone ready landowners"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? allOwners
                  : tileModal === "verified"
                    ? allOwners.filter((o) => o.verification_status === "verified")
                    : tileModal === "ready"
                      ? allOwners.filter((o) => o.readiness === "ready_to_sell")
                      : allOwners.filter((o) => !!getOwnerPhone(o))
              }
              empty="No matching landowners."
              columns={[
                { key: "name", header: "Name", render: (o) => <strong>{o.full_name}</strong> },
                { key: "type", header: "Type", render: (o) => humanize(o.owner_type) },
                { key: "kyc", header: "KYC", render: (o) => <StatusBadge status={o.verification_status} /> },
                { key: "ready", header: "Readiness", render: (o) => <StatusBadge status={o.readiness} /> },
              ]}
            />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function OwnerForm({ owner, onClose, onCreated }: { owner?: Owner; onClose: () => void; onCreated?: (o: Owner) => void }) {
  const [v, set] = useForm({
    full_name: owner?.full_name ?? "",
    local_name: owner?.local_name ?? "",
    relation_name: owner?.relation_name ?? "",
    owner_type: owner?.owner_type ?? "individual",
    readiness: owner?.readiness ?? "unknown",
    date_of_birth: owner?.date_of_birth ?? "",
    notes: owner?.notes ?? "",
    phone: "",
  });
  const save = useAction(
    async () => {
      const { phone, ...rest } = v;
      if (owner) return api.owners.update(owner.id, clean(rest));
      return api.owners.create({ ...clean(rest), contacts: phone ? [{ kind: "phone", value: phone, is_primary: true }] : [] });
    },
    { invalidate: [["owners"]], success: owner ? "Owner updated" : "Owner created", onSuccess: (o) => { onCreated?.(o); onClose(); } },
  );
  return (
    <Modal title={owner ? "Edit owner" : "New owner"} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Field label="Full name"><Input required value={v.full_name} onChange={set("full_name")} /></Field>
        <div className="grid grid-2">
          <Field label="Name in local script"><Input value={v.local_name} onChange={set("local_name")} /></Field>
          <Field label="Father's / spouse's name"><Input value={v.relation_name} onChange={set("relation_name")} /></Field>
          <Field label="Owner type"><Select value={v.owner_type} onChange={set("owner_type")} options={OWNER_TYPES} /></Field>
          <Field label="Readiness to sell"><Select value={v.readiness} onChange={set("readiness")} options={READINESS} /></Field>
          <Field label="Date of birth"><Input type="date" value={v.date_of_birth} onChange={set("date_of_birth")} /></Field>
          {!owner && <Field label="Phone / WhatsApp"><Input placeholder="e.g. +91 98765 43210" value={v.phone} onChange={set("phone")} /></Field>}
        </div>
        <Field label="Notes"><TextArea value={v.notes} onChange={set("notes")} /></Field>
        <div className="row"><Button variant="primary" disabled={save.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}

function OwnerDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const me = useMe();
  const waTemplate = loadUserPrefs(me.id).whatsappTemplate;
  const owner = useQuery({ queryKey: ["owners", "detail", id], queryFn: () => api.owners.get(id) });
  const props = useQuery({ queryKey: ["properties", "by-owner", id], queryFn: () => api.properties.list({ owner_id: id, limit: 100 }) });
  const [editing, setEditing] = useState(false);
  const [waMessage, setWaMessage] = useState("");
  const [contact, setContact] = useForm({ kind: "phone", value: "", label: "" });
  const inv = [["owners"]];
  const verify = useAction((status: string) => api.owners.verify(id, status, window.prompt("Verification note (optional)") ?? undefined), { invalidate: inv });
  const addContact = useAction(() => api.owners.addContact(id, clean(contact)), { invalidate: inv });
  const removeContact = useAction((cid: string) => api.owners.removeContact(id, cid), { invalidate: inv });
  const o = owner.data;
  if (!o) return null;

  const phone = getOwnerPhone(o);
  const defaultMsg = waTemplate.replace(/\{name\}/g, o.full_name);
  const waLink = phone ? whatsappUrl(phone, waMessage.trim() || defaultMsg) : null;

  return (
    <Modal title={`${o.code} · ${o.full_name}`} onClose={onClose} wide>
      <div className="stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row">
            <Can p={P.OWNER_WRITE}><Button onClick={() => setEditing(true)}>Edit</Button></Can>
            <Can p={P.OWNER_VERIFY}>
              <Button onClick={() => verify.mutate("verified")}>Mark identity verified</Button>
              <Button variant="danger" onClick={() => verify.mutate("rejected")}>Reject identity</Button>
            </Can>
          </div>
          {waLink && (
            <a
              href={waLink}
              target="_blank"
              rel="noreferrer"
              className="btn"
              style={{ background: "#dcfce7", borderColor: "#bbf7d0", color: "#166534" }}
            >
              <WhatsAppIcon /> Message on WhatsApp ↗
            </a>
          )}
        </div>
        <KV
          items={[
            ["Local name", o.local_name],
            ["Relation", o.relation_name],
            ["Type", o.owner_type],
            ["Identity verification", <StatusBadge status={o.verification_status} />],
            ["Verification note", o.verification_note],
            ["Readiness", <StatusBadge status={o.readiness} />],
            ["Notes", o.notes],
          ]}
        />
        {phone && (
          <Card title="WhatsApp quick outreach">
            <div className="row" style={{ gap: 8 }}>
              <div style={{ flex: 1 }}>
                <Input
                  placeholder={defaultMsg}
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                />
              </div>
              <a
                href={whatsappUrl(phone, waMessage.trim() || defaultMsg) ?? "#"}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary"
                style={{ background: "#16a34a", borderColor: "#16a34a" }}
              >
                <WhatsAppIcon /> Send on WhatsApp ↗
              </a>
            </div>
          </Card>
        )}
        <Card title="Contacts">
          <Table
            rows={o.contacts}
            empty="No contacts."
            columns={[
              { key: "k", header: "Kind", render: (c) => humanize(c.kind) },
              { key: "v", header: "Value", render: (c) => c.value },
              { key: "l", header: "Label", render: (c) => c.label ?? "" },
              {
                key: "x",
                header: "",
                align: "right",
                render: (c) => {
                  const rowWa = (c.kind === "phone" || c.kind === "whatsapp") ? whatsappUrl(c.value, waMessage.trim() || defaultMsg) : null;
                  return (
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                      {rowWa && (
                        <a
                          href={rowWa}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                          style={{ background: "#dcfce7", borderColor: "#bbf7d0", color: "#166534" }}
                        >
                          <WhatsAppIcon /> WhatsApp
                        </a>
                      )}
                      <Can p={P.OWNER_WRITE}>
                        <Button size="sm" variant="danger" onClick={() => removeContact.mutate(c.id)}>Remove</Button>
                      </Can>
                    </div>
                  );
                },
              },
            ]}
          />
          <Can p={P.OWNER_WRITE}>
            <form className="filter-toolbar" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); addContact.mutate(undefined); }}>
              <div style={{ width: 130 }}>
                <Select value={contact.kind} onChange={setContact("kind")} options={CONTACT_KINDS} />
              </div>
              <div style={{ flex: "1 1 200px" }}>
                <Input required placeholder="Phone, WhatsApp, or email" value={contact.value} onChange={setContact("value")} />
              </div>
              <div style={{ width: 140 }}>
                <Input placeholder="Label (optional)" value={contact.label} onChange={setContact("label")} />
              </div>
              <Button variant="primary">Add contact</Button>
            </form>
          </Can>
        </Card>
        <Card title="Properties (current ownership)">
          <Table
            rows={props.data?.items}
            empty="Not linked to any property."
            columns={[
              { key: "c", header: "Code", render: (p) => <Link to={`/properties/${p.id}`}>{p.code}</Link> },
              { key: "n", header: "Name", render: (p) => p.name },
              { key: "s", header: "Status", render: (p) => <StatusBadge status={p.status} /> },
            ]}
          />
        </Card>
      </div>
      {editing && <OwnerForm owner={o} onClose={() => setEditing(false)} />}
    </Modal>
  );
}
