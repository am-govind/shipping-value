import { addMoney, P, formatMoney, formatMoneyCompact, type SalesBroker, type SalesDemandNote, type SalesMilestone, type SalesReceipt, type SalesUnit } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  Badge,
  Button,
  Card,
  DateText,
  Field,
  Input,
  KV,
  Modal,
  MoneyText,
  Select,
  Stat,
  StatusBadge,
  Table,
  useAction,
} from "../../components/ui";
import { api, openAuthenticatedFile } from "../../lib/api";
import { useCan } from "../../lib/auth";
import { LocalDate } from "./LocalDate";

export function Brokers({ canWrite }: { canWrite: boolean }) {
  const allowed = useCan();
  const canManagePartner = allowed(P.PARTNER_MANAGE);
  const brokers = useQuery({ queryKey: ["sales", "brokers"], queryFn: api.sales.brokers });
  const commissions = useQuery({ queryKey: ["sales", "commissions"], queryFn: api.sales.commissions });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", rera_number: "", commission_percent: "", referral_code: "" });
  const [search, setSearch] = useState("");
  const [tileModal, setTileModal] = useState<"all" | "active" | "commission" | "referral" | null>(null);

  const inviteBroker = useAction(
    (b: SalesBroker) => {
      const email = b.email || window.prompt(`Enter email to invite ${b.name} to the Partner Portal:`) || "";
      return email ? api.sales.inviteBroker(b.id, email) : Promise.resolve(null);
    },
    { invalidate: [["sales", "brokers"]], success: "Partner portal invitation sent / linked" },
  );
  const approveComm = useAction((id: string) => api.sales.approveCommission(id), {
    invalidate: [["sales", "commissions"]],
    success: "Commission approved",
  });
  const payComm = useAction(
    (id: string) => {
      const ref = window.prompt("Enter payout reference / UTR:") || "";
      return ref.trim().length >= 2 ? api.sales.payCommission(id, ref.trim()) : Promise.resolve(null);
    },
    { invalidate: [["sales", "commissions"]], success: "Commission payout recorded" },
  );

  const create = useAction(
    () => api.sales.createBroker({ ...form, commission_percent: form.commission_percent || "0" }),
    {
      invalidate: [["sales", "brokers"]],
      success: "Channel partner registered successfully",
      onSuccess: () => {
        setCreateModalOpen(false);
        setForm({ name: "", email: "", phone: "", rera_number: "", commission_percent: "", referral_code: "" });
      },
    },
  );

  const allBrokers = brokers.data ?? [];
  const activeBrokers = allBrokers.filter((b) => b.is_active);

  const filteredBrokers = allBrokers.filter((b) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return b.name?.toLowerCase().includes(q) || b.referral_code?.toLowerCase().includes(q) || b.rera_number?.toLowerCase().includes(q);
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Channel Partners"
          value={allBrokers.length}
          tone="neutral"
          hint="Registered real estate brokers"
          onClick={() => setTileModal("all")}
        />
        <Stat
          label="Active Partners"
          value={activeBrokers.length}
          tone="success"
          hint="Eligible for lead attribution"
          onClick={() => setTileModal("active")}
        />
        <Stat
          label="Avg Commission"
          value={
            allBrokers.length > 0
              ? `${(allBrokers.reduce((sum, b) => sum + Number(b.commission_percent || 0), 0) / allBrokers.length).toFixed(1)}%`
              : "0%"
          }
          tone="info"
          hint="Standard agreement payout"
          onClick={() => setTileModal("commission")}
        />
        <Stat
          label="Referral Codes"
          value={allBrokers.filter((b) => !!b.referral_code).length}
          tone="neutral"
          hint="Direct lead tracking enabled"
          onClick={() => setTileModal("referral")}
        />
      </div>

      {/* 2. Partners Workspace Card */}
      <Card
        title={`Channel partners (${filteredBrokers.length})`}
        actions={
          canWrite && (
            <Button variant="primary" onClick={() => setCreateModalOpen(true)}>
              + Register partner
            </Button>
          )
        }
      >
        <div className="stack" style={{ gap: "12px" }}>
          {/* Filter toolbar */}
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 280px", minWidth: "220px" }}>
              <Input
                placeholder="Search partner name, agency, referral code, or RERA…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <Table
            rows={filteredBrokers}
            empty="No channel partners match your search."
            columns={[
              {
                key: "name",
                header: "Partner Agency",
                render: (b) => (
                  <div>
                    <strong style={{ display: "block" }}>{b.name}</strong>
                    <span className="muted small">{b.email || b.phone || "—"}</span>
                  </div>
                ),
              },
              {
                key: "ref",
                header: "Referral Code",
                render: (b) => <span className="mono badge" style={{ background: "#eff6ff", color: "#1e40af" }}>{b.referral_code}</span>,
              },
              {
                key: "rera",
                header: "RERA ID",
                render: (b) => <span className="mono">{b.rera_number ?? "—"}</span>,
              },
              {
                key: "commission",
                header: "Commission",
                render: (b) => <strong>{b.commission_percent}%</strong>,
              },
              {
                key: "state",
                header: "Status",
                render: (b) => (
                  <span className="row" style={{ gap: 6 }}>
                    <StatusBadge status={b.is_active ? "active" : "inactive"} />
                    {b.user_id && <Badge tone="info">Portal active</Badge>}
                  </span>
                ),
              },
              {
                key: "portal",
                header: "Portal",
                render: (b) =>
                  b.user_id ? (
                    <span className="muted small">Linked</span>
                  ) : canManagePartner ? (
                    <Button size="sm" onClick={() => inviteBroker.mutate(b)} disabled={inviteBroker.isPending}>
                      Invite to Portal
                    </Button>
                  ) : (
                    <span className="muted small">Not invited</span>
                  ),
              },
            ]}
          />
        </div>
      </Card>

      <Card title={`Partner commissions (${(commissions.data ?? []).length})`}>
        <Table
          rows={commissions.data}
          empty="No broker commissions recorded yet."
          columns={[
            { key: "b", header: "Partner", render: (c) => <strong>{c.broker_name ?? "Partner"}</strong> },
            { key: "u", header: "Unit", render: (c) => `${c.project_name ?? "Project"} · ${c.unit_number ?? ""}` },
            { key: "l", header: "Buyer", render: (c) => c.lead_name ?? "—" },
            { key: "amt", header: "Commission", render: (c) => <strong>{formatMoneyCompact(c.commission_amount)} ({c.commission_percent}%)</strong> },
            { key: "st", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
            {
              key: "act",
              header: "",
              render: (c) =>
                canManagePartner ? (
                  <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                    {c.status === "pending" && (
                      <Button size="sm" variant="primary" onClick={() => approveComm.mutate(c.id)}>Approve</Button>
                    )}
                    {c.status === "approved" && (
                      <Button size="sm" variant="primary" onClick={() => payComm.mutate(c.id)}>Record payout</Button>
                    )}
                    {c.status === "paid" && <span className="muted small mono">{c.payout_reference}</span>}
                  </div>
                ) : null,
            },
          ]}
        />
      </Card>

      {/* Register Partner Modal */}
      {createModalOpen && (
        <Modal title="Register channel partner" onClose={() => setCreateModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(undefined);
            }}
          >
            <Field label="Agency / Broker name">
              <Input
                placeholder="e.g. Apex Realty Partners"
                value={form.name}
                onChange={(e) => {
                  const name = e.target.value;
                  if (!form.referral_code || form.referral_code === form.name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8)) {
                    setForm({ ...form, name, referral_code: name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) });
                  } else {
                    setForm({ ...form, name });
                  }
                }}
                required
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Phone number">
                <Input
                  placeholder="e.g. +91 98765 12345"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </Field>
              <Field label="Email address">
                <Input
                  type="email"
                  placeholder="e.g. contact@apexrealty.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid grid-3">
              <Field label="Referral tracking code">
                <Input
                  placeholder="e.g. APEX10"
                  value={form.referral_code}
                  onChange={(e) => setForm({ ...form, referral_code: e.target.value.toUpperCase() })}
                  required
                />
              </Field>
              <Field label="Commission %">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  placeholder="e.g. 2.50"
                  value={form.commission_percent}
                  onChange={(e) => setForm({ ...form, commission_percent: e.target.value })}
                />
              </Field>
              <Field label="RERA registration #">
                <Input
                  placeholder="e.g. A518000..."
                  value={form.rera_number}
                  onChange={(e) => setForm({ ...form, rera_number: e.target.value })}
                />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setCreateModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={create.isPending}>
                {create.isPending ? "Registering…" : "Register Partner"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All channel partners"
              : tileModal === "active"
                ? "Active channel partners"
                : tileModal === "commission"
                  ? "Partner commission rates"
                  : "Partners with referral codes"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "active"
                  ? activeBrokers
                  : tileModal === "referral"
                    ? allBrokers.filter((b) => !!b.referral_code)
                    : allBrokers
              }
              empty="No matching partners."
              columns={[
                { key: "name", header: "Partner", render: (b) => <strong>{b.name}</strong> },
                { key: "comm", header: "Commission", render: (b) => `${b.commission_percent ?? "0"}%` },
                { key: "ref", header: "Referral code", render: (b) => b.referral_code ?? "—" },
                { key: "st", header: "Status", render: (b) => <Badge tone={b.is_active ? "success" : "neutral"}>{b.is_active ? "Active" : "Inactive"}</Badge> },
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
