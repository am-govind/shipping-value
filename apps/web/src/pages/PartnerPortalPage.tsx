/**
 * PartnerPortalPage — Self-service portal for external Channel Partners (channel_partner role).
 * Provides:
 * - Overview with copyable referral code & commission summary
 * - Lead submission & attribution tracking
 * - Live available unit inventory (zero buyer PII)
 * - Commission payout ledger
 */

import { formatMoneyCompact } from "@landcrm/domain";
import type { SalesCommission, SalesLead } from "@landcrm/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  Badge,
  Button,
  Card,
  DateText,
  Empty,
  Field,
  Input,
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
  useToast,
} from "../components/ui";
import { api } from "../lib/api";

export function PartnerPortalPage() {
  const toast = useToast();
  const [tab, setTab] = useState<"overview" | "leads" | "units" | "commissions">("overview");
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [submitOpen, setSubmitOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<SalesLead | null>(null);
  const [tileModal, setTileModal] = useState<"leads" | "booked" | "pending_comm" | "paid_comm" | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", email: "", project_id: "", notes: "" });

  function openCreateLead(prefill?: Partial<typeof form>) {
    setEditingLead(null);
    setForm({ name: "", phone: "", email: "", project_id: "", notes: "", ...prefill });
    setSubmitOpen(true);
  }

  function openEditLead(lead: SalesLead) {
    setEditingLead(lead);
    setForm({
      name: lead.name ?? "",
      phone: lead.phone ?? "",
      email: lead.email ?? "",
      project_id: lead.project_id ?? "",
      notes: lead.notes ?? "",
    });
    setSubmitOpen(true);
  }

  function closeLeadModal() {
    setSubmitOpen(false);
    setEditingLead(null);
    setForm({ name: "", phone: "", email: "", project_id: "", notes: "" });
  }

  const partnerMe = useQuery({ queryKey: ["partner", "me"], queryFn: api.partner.me });
  const projects = useQuery({ queryKey: ["partner", "projects"], queryFn: api.partner.projects });
  const leads = useQuery({ queryKey: ["partner", "leads"], queryFn: api.partner.leads });
  const commissions = useQuery({ queryKey: ["partner", "commissions"], queryFn: api.partner.commissions });

  const activeProjectId = selectedProjectId || projects.data?.[0]?.id || "";
  const units = useQuery({
    queryKey: ["partner", "units", activeProjectId],
    queryFn: () => api.partner.units(activeProjectId),
    enabled: !!activeProjectId,
  });

  const submitLead = useAction(
    () =>
      api.partner.submitLead({
        name: form.name,
        phone: form.phone || undefined,
        email: form.email || undefined,
        project_id: form.project_id || undefined,
        notes: form.notes || undefined,
      }),
    {
      invalidate: [["partner", "leads"]],
      success: "Lead submitted with 90-day attribution",
      onSuccess: closeLeadModal,
    },
  );

  const updateLead = useAction(
    () =>
      api.partner.updateLead(editingLead!.id, {
        name: form.name,
        phone: form.phone || null,
        email: form.email || null,
        project_id: form.project_id || null,
        notes: form.notes || null,
      }),
    {
      invalidate: [["partner", "leads"]],
      success: "Lead updated",
      onSuccess: closeLeadModal,
    },
  );

  if (partnerMe.isLoading) return <LoadingState fullPage label="Loading partner portal…" />;
  if (partnerMe.isError || !partnerMe.data) {
    return (
      <section className="stack">
        <PageHeader title="Channel Partner Portal" subtitle="External broker self-service workspace." />
        <Empty>
          Your account is not currently linked to an active Channel Partner profile. Ask your company administrator to invite your email from Project Sales → Channel Partners.
        </Empty>
      </section>
    );
  }

  const broker = partnerMe.data;
  const leadList: SalesLead[] = leads.data ?? [];
  const commList: SalesCommission[] = commissions.data ?? [];
  const bookedLeads = leadList.filter((l) => l.status === "booked");
  const pendingCommTotal = commList
    .filter((c) => c.status !== "paid")
    .reduce((sum, c) => sum + Number(c.commission_amount), 0);
  const paidCommTotal = commList
    .filter((c) => c.status === "paid")
    .reduce((sum, c) => sum + Number(c.commission_amount), 0);

  function copyReferral() {
    void navigator.clipboard.writeText(broker.referral_code);
    toast("success", `Copied referral code ${broker.referral_code}`);
  }

  return (
    <section className="stack" style={{ gap: 20 }}>
      <PageHeader
        title={
          <span className="row" style={{ gap: 10, alignItems: "center" }}>
            <span>Channel Partner Portal</span>
            <Badge tone="info">{broker.name}</Badge>
          </span>
        }
        subtitle={`Referral code: ${broker.referral_code} · Commission rate: ${broker.commission_percent}%${broker.rera_number ? ` · RERA: ${broker.rera_number}` : ""}`}
        actions={
          <div className="row" style={{ gap: 8 }}>
            <Button onClick={copyReferral}>Copy code: {broker.referral_code}</Button>
            <Button variant="primary" onClick={() => openCreateLead()}>+ Submit lead</Button>
          </div>
        }
      />

      <div className="grid grid-4">
        <Stat label="Submitted Leads" value={leadList.length} tone="neutral" hint="90-day attribution" onClick={() => setTileModal("leads")} />
        <Stat label="Booked Conversions" value={bookedLeads.length} tone="success" hint="Confirmed unit bookings" onClick={() => setTileModal("booked")} />
        <Stat label="Pending Commission" value={formatMoneyCompact(String(pendingCommTotal))} tone="warning" hint="Pending approval / payout" onClick={() => setTileModal("pending_comm")} />
        <Stat label="Paid Commission" value={formatMoneyCompact(String(paidCommTotal))} tone="success" hint="Settled payouts" onClick={() => setTileModal("paid_comm")} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "leads", label: `My Leads (${leadList.length})` },
          { key: "units", label: "Available Units" },
          { key: "commissions", label: `Commissions (${commList.length})` },
        ]}
      />

      {tab === "overview" && (
        <div className="grid grid-2">
          <Card title="Recent attributed leads" actions={<Button size="sm" onClick={() => setTab("leads")}>View all</Button>}>
            <Table
              rows={leadList.slice(0, 5)}
              empty="No leads submitted yet. Click '+ Submit lead' to register a buyer."
              columns={[
                { key: "n", header: "Buyer", render: (l) => <strong>{l.name}</strong> },
                { key: "s", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
                { key: "e", header: "Attribution ends", render: (l) => <DateText value={l.attribution_expires_at} /> },
              ]}
            />
          </Card>
          <Card title="Recent commissions" actions={<Button size="sm" onClick={() => setTab("commissions")}>View all</Button>}>
            <Table
              rows={commList.slice(0, 5)}
              empty="No commissions earned yet. Commissions appear automatically when your attributed lead books a unit."
              columns={[
                { key: "u", header: "Unit", render: (c) => <strong>{c.unit_number ?? "Unit"}</strong> },
                { key: "a", header: "Commission", render: (c) => formatMoneyCompact(c.commission_amount) },
                { key: "s", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
              ]}
            />
          </Card>
        </div>
      )}

      {tab === "leads" && (
        <Card title={`My submitted leads (${leadList.length})`} actions={<Button size="sm" variant="primary" onClick={() => openCreateLead()}>+ Submit lead</Button>}>
          <Table
            rows={leadList}
            empty="No leads submitted yet."
            columns={[
              { key: "n", header: "Buyer", render: (l) => <strong>{l.name}</strong> },
              { key: "p", header: "Phone", render: (l) => l.phone ?? "—" },
              { key: "e", header: "Email", render: (l) => l.email ?? "—" },
              { key: "proj", header: "Project", render: (l) => projects.data?.find((p) => p.id === l.project_id)?.name ?? "—" },
              { key: "s", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
              { key: "exp", header: "Attribution expires", render: (l) => <DateText value={l.attribution_expires_at} /> },
              {
                key: "act",
                header: "",
                render: (l) => (
                  <Button size="sm" onClick={() => openEditLead(l)}>
                    Edit
                  </Button>
                ),
              },
            ]}
          />
        </Card>
      )}

      {tab === "units" && (
        <Card
          title="Live available inventory"
          actions={
            <Select
              value={activeProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              options={(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
              style={{ width: 240 }}
            />
          }
        >
          <Table
            rows={units.data}
            empty="No available units in this project."
            columns={[
              { key: "u", header: "Unit #", render: (u) => <strong>{u.unit_number}</strong> },
              { key: "t", header: "Type", render: (u) => u.unit_type.replaceAll("_", " ") },
              { key: "a", header: "Area", render: (u) => `${Number(u.area_sqft).toLocaleString("en-IN")} sq ft` },
              { key: "p", header: "Base price", render: (u) => formatMoneyCompact(u.base_price) },
              {
                key: "act",
                header: "",
                render: (u) => (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      openCreateLead({
                        project_id: u.project_id,
                        notes: `Interested in Unit ${u.unit_number}`,
                      })
                    }
                  >
                    Submit lead →
                  </Button>
                ),
              },
            ]}
          />
        </Card>
      )}

      {tab === "commissions" && (
        <Card title={`Commission payouts (${commList.length})`}>
          <Table
            rows={commList}
            empty="No commissions earned yet."
            columns={[
              { key: "p", header: "Project", render: (c) => <strong>{c.project_name ?? "Project"}</strong> },
              { key: "u", header: "Unit", render: (c) => c.unit_number ?? "—" },
              { key: "l", header: "Buyer", render: (c) => c.lead_name ?? "—" },
              { key: "b", header: "Unit value", render: (c) => formatMoneyCompact(c.base_amount) },
              { key: "pct", header: "Rate", render: (c) => `${c.commission_percent}%` },
              { key: "amt", header: "Commission", render: (c) => <strong>{formatMoneyCompact(c.commission_amount)}</strong> },
              { key: "st", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
              { key: "ref", header: "Payout ref", render: (c) => c.payout_reference ?? "—" },
            ]}
          />
        </Card>
      )}

      {submitOpen && (
        <Modal title={editingLead ? "Edit buyer lead" : "Submit buyer lead"} onClose={closeLeadModal}>
          <form
            className="stack"
            style={{ gap: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (editingLead) {
                updateLead.mutate(undefined);
              } else {
                submitLead.mutate(undefined);
              }
            }}
          >
            <Field label="Buyer full name">
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Rohan Verma" />
            </Field>
            <div className="grid grid-2">
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98..." />
              </Field>
              <Field label="Email">
                <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="buyer@example.com" />
              </Field>
            </div>
            <Field label="Interested project">
              <Select
                value={form.project_id}
                onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                placeholder="Select project (optional)"
                options={(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
              />
            </Field>
            <Field label="Notes">
              <TextArea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Budget, preferred unit size, visit date…" />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <Button type="button" onClick={closeLeadModal}>Cancel</Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submitLead.isPending || updateLead.isPending || form.name.trim().length < 2}
              >
                {editingLead
                  ? updateLead.isPending
                    ? "Saving…"
                    : "Save changes"
                  : submitLead.isPending
                    ? "Submitting…"
                    : "Submit lead"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {tileModal && (
        <Modal
          title={
            tileModal === "leads"
              ? "All submitted leads"
              : tileModal === "booked"
                ? "Booked conversions"
                : tileModal === "pending_comm"
                  ? "Pending commissions"
                  : "Paid commissions"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {tileModal === "leads" || tileModal === "booked" ? (
              <Table
                rows={tileModal === "booked" ? bookedLeads : leadList}
                empty="No matching leads."
                columns={[
                  { key: "n", header: "Buyer", render: (l) => <strong>{l.name}</strong> },
                  { key: "s", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
                  { key: "e", header: "Attribution ends", render: (l) => <DateText value={l.attribution_expires_at} /> },
                ]}
              />
            ) : (
              <Table
                rows={
                  tileModal === "pending_comm"
                    ? commList.filter((c) => c.status !== "paid")
                    : commList.filter((c) => c.status === "paid")
                }
                empty="No matching commissions."
                columns={[
                  { key: "u", header: "Unit", render: (c) => <strong>{c.unit_number ?? "Unit"}</strong> },
                  { key: "a", header: "Commission", render: (c) => formatMoneyCompact(c.commission_amount) },
                  { key: "s", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
