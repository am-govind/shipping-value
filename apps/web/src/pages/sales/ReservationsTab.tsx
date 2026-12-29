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
import { LocalDate } from "./LocalDate";

export function Reservations({ canApprove }: { canApprove: boolean }) {
  const reservations = useQuery({ queryKey: ["sales", "reservations"], queryFn: api.sales.reservations });
  const bookings = useQuery({ queryKey: ["sales", "bookings"], queryFn: api.sales.bookings });
  const leads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads });
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects });

  const [projectId, setProjectId] = useState("");
  const project = projectId || projects.data?.[0]?.id || "";
  const units = useQuery({ queryKey: ["sales", "units", project], queryFn: () => api.sales.units(project), enabled: !!project });

  const [reserveModalOpen, setReserveModalOpen] = useState(false);
  const [resTileModal, setResTileModal] = useState<"holds" | "booked" | "sold" | "volume" | null>(null);
  const [form, setForm] = useState({ unit_id: "", lead_id: "", token_amount: "", receipt_reference: "" });

  const reserve = useAction(
    () => api.sales.reserve(form.unit_id, { lead_id: form.lead_id, token_amount: form.token_amount, receipt_reference: form.receipt_reference }),
    {
      invalidate: [["sales", "reservations"], ["sales", "units", project]],
      success: "Unit soft-blocked for 48 hours pending manager approval",
      onSuccess: () => {
        setReserveModalOpen(false);
        setForm({ unit_id: "", lead_id: "", token_amount: "", receipt_reference: "" });
      },
    },
  );

  const decision = useAction(
    ({ id, approve }: { id: string; approve: boolean }) => api.sales.decideReservation(id, approve),
    {
      invalidate: [["sales", "reservations"], ["sales", "bookings"], ["sales", "units"]],
      success: "Reservation review updated",
    },
  );

  const markSold = useAction(
    (id: string) => api.sales.markSold(id),
    {
      invalidate: [["sales", "bookings"], ["sales", "units"]],
      success: "Unit marked officially sold",
    },
  );

  const allRes = reservations.data ?? [];
  const activeRes = allRes.filter((r) => r.status === "active");
  const allBookings = bookings.data ?? [];
  const bookedCount = allBookings.filter((b) => b.status === "booked").length;
  const soldCount = allBookings.filter((b) => b.status === "sold").length;

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Active 48h Holds"
          value={activeRes.length}
          tone={activeRes.length > 0 ? "warning" : "neutral"}
          hint="Units currently locked for token review"
          onClick={() => setResTileModal("holds")}
        />
        <Stat
          label="Confirmed Bookings"
          value={bookedCount}
          tone="info"
          hint="Approved token & agreement signed"
          onClick={() => setResTileModal("booked")}
        />
        <Stat
          label="Sold & Delivered"
          value={soldCount}
          tone="success"
          hint="Final sale deed executed"
          onClick={() => setResTileModal("sold")}
        />
        <Stat
          label="Total Hold Volume"
          value={formatMoneyCompact(activeRes.reduce((s, r) => addMoney(s, r.token_amount || "0"), "0"))}
          tone="neutral"
          hint="Token amounts held"
          onClick={() => setResTileModal("volume")}
        />
      </div>

      {/* 2. Active Holds Queue Card */}
      <Card
        title={`48-hour reservation queue (${activeRes.length})`}
        actions={
          <Button variant="primary" onClick={() => setReserveModalOpen(true)}>
            + Place 48h hold
          </Button>
        }
      >
        <Table
          rows={allRes}
          empty="No reservations placed yet."
          columns={[
            {
              key: "lead",
              header: "Buyer Lead",
              render: (r) => {
                const l = leads.data?.find((item) => item.id === r.lead_id);
                return (
                  <div>
                    <strong style={{ display: "block" }}>{l?.name ?? r.lead_id}</strong>
                    <span className="muted small">{l?.phone || l?.email || "—"}</span>
                  </div>
                );
              },
            },
            {
              key: "amount",
              header: "Token Amount",
              render: (r) => <strong><MoneyText value={r.token_amount} /></strong>,
            },
            {
              key: "ref",
              header: "Receipt / UTR",
              render: (r) => <span className="mono">{r.receipt_reference}</span>,
            },
            {
              key: "expiry",
              header: "Hold Expires",
              render: (r) => <DateText value={r.expires_at} time />,
            },
            {
              key: "status",
              header: "Hold Status",
              render: (r) => <StatusBadge status={r.status} />,
            },
            ...(canApprove
              ? [
                  {
                    key: "decision",
                    header: "Review",
                    render: (r: NonNullable<typeof reservations.data>[number]) =>
                      r.status === "active" ? (
                        <div className="row" style={{ gap: "6px" }}>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={decision.isPending}
                            onClick={() => decision.mutate({ id: r.id, approve: true })}
                          >
                            Approve & Book
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={decision.isPending}
                            onClick={() => decision.mutate({ id: r.id, approve: false })}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="muted small">—</span>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {/* 3. Confirmed Bookings & Final Sale Card */}
      <Card title={`Confirmed bookings & sold units (${allBookings.length})`}>
        <Table
          rows={allBookings}
          empty="No bookings approved yet."
          columns={[
            {
              key: "buyer",
              header: "Buyer",
              render: (b) => {
                const l = leads.data?.find((item) => item.id === b.lead_id);
                return <strong>{l?.name ?? b.lead_id}</strong>;
              },
            },
            {
              key: "date",
              header: "Booked On",
              render: (b) => <DateText value={b.booked_at} />,
            },
            {
              key: "ref",
              header: "Agreement Ref",
              render: (b) => <span className="mono">{b.agreement_reference ?? "Pending execution"}</span>,
            },
            {
              key: "status",
              header: "Sale Status",
              render: (b) => <StatusBadge status={b.status} />,
            },
            ...(canApprove
              ? [
                  {
                    key: "action",
                    header: "Action",
                    render: (b: NonNullable<typeof bookings.data>[number]) =>
                      b.status === "booked" ? (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={markSold.isPending}
                          onClick={() => markSold.mutate(b.id)}
                        >
                          Mark Sold
                        </Button>
                      ) : (
                        <span className="muted small">✓ Closed Sale</span>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {/* Place Reservation Modal */}
      {reserveModalOpen && (
        <Modal title="Place 48-hour reservation hold" onClose={() => setReserveModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              reserve.mutate(undefined);
            }}
          >
            <div className="grid grid-2">
              <Field label="Project">
                <Select
                  value={project}
                  onChange={(e) => setProjectId(e.target.value)}
                  options={(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
                  placeholder="Select project"
                  required
                />
              </Field>
              <Field label="Available unit">
                <Select
                  value={form.unit_id}
                  onChange={(e) => setForm({ ...form, unit_id: e.target.value })}
                  options={(units.data ?? [])
                    .filter((u) => u.status === "available")
                    .map((u) => ({ value: u.id, label: `${u.unit_number} (${u.unit_type}) · Base: ₹${u.base_price}` }))}
                  placeholder="Choose available unit"
                  required
                />
              </Field>
            </div>
            <Field label="Buyer lead">
              <Select
                value={form.lead_id}
                onChange={(e) => setForm({ ...form, lead_id: e.target.value })}
                options={(leads.data ?? []).map((l) => ({
                  value: l.id,
                  label: `${l.name}${l.phone ? ` · ${l.phone}` : ""}`,
                }))}
                placeholder="Select registered buyer lead"
                required
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Token advance amount (₹)">
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="e.g. 100000"
                  value={form.token_amount}
                  onChange={(e) => setForm({ ...form, token_amount: e.target.value })}
                  required
                />
              </Field>
              <Field label="UTR / Cheque reference">
                <Input
                  placeholder="e.g. UTR827364182"
                  value={form.receipt_reference}
                  onChange={(e) => setForm({ ...form, receipt_reference: e.target.value })}
                  required
                />
              </Field>
            </div>
            <div className="warn" style={{ fontSize: "12px" }}>
              Placing this hold locks the unit in <strong>soft_blocked</strong> status for 48 hours. If not approved by sales management within 48 hours, the hold expires automatically.
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setReserveModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={reserve.isPending || !form.unit_id || !form.lead_id}>
                {reserve.isPending ? "Reserving…" : "Confirm 48h Hold"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {resTileModal && (
        <Modal
          title={
            resTileModal === "holds"
              ? "Active 48h holds"
              : resTileModal === "booked"
                ? "Confirmed bookings"
                : resTileModal === "sold"
                  ? "Sold & delivered"
                  : "Active hold token volume"
          }
          onClose={() => setResTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {resTileModal === "holds" || resTileModal === "volume" ? (
              <Table
                rows={activeRes}
                empty="No active 48h holds."
                columns={[
                  { key: "ref", header: "Receipt ref", render: (r) => <span className="mono small">{r.receipt_reference}</span> },
                  { key: "tok", header: "Token", render: (r) => <MoneyText value={r.token_amount} /> },
                  { key: "exp", header: "Expires", render: (r) => <LocalDate value={r.expires_at} /> },
                  { key: "st", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
                ]}
              />
            ) : (
              <Table
                rows={
                  resTileModal === "booked"
                    ? (bookings.data ?? []).filter((b) => b.status === "booked")
                    : (bookings.data ?? []).filter((b) => b.status === "sold")
                }
                empty="No matching bookings."
                columns={[
                  { key: "ref", header: "Agreement ref", render: (b) => <span className="mono small">{b.agreement_reference}</span> },
                  { key: "dt", header: "Booked on", render: (b) => <LocalDate value={b.booked_at} /> },
                  { key: "st", header: "Status", render: (b) => <StatusBadge status={b.status} /> },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setResTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
