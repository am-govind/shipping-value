import { addMoney, formatMoneyCompact, humanize, P, PROPERTY_STATUS_COLORS, type Dashboard, type SalesDemandNote, type SalesLead, type SalesProject, type SalesReceipt, type SalesUnit, type SiteVisit, type Task } from "@landcrm/domain";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, Empty, KV, LoadingState, Modal, PageHeader, Stat, StatusBadge, Table } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan } from "../../lib/auth";
import { PriorityQueueCard } from "./PriorityQueueCard";

export function AccountsDashboard({ demandNotes, receiptQueries, highlightOverdue }: { demandNotes: UseQueryResult<SalesDemandNote[]>; receiptQueries: UseQueryResult<SalesReceipt[]>[]; highlightOverdue: boolean }) {
  const [activeTile, setActiveTile] = useState<string | null>(null);
  const prefs = { highlightOverdue };
  const receipts = receiptQueries.flatMap((query) => query.data ?? []);
  const pendingReceipts = receipts.filter((receipt) => receipt.status === "recorded");
  const approvedReceipts = receipts.filter((receipt) => receipt.status === "approved");
  const openNotes = (demandNotes.data ?? []).filter((note) => ["due", "partially_paid"].includes(note.status));
  const approvedTotal = approvedReceipts.reduce((total, receipt) => addMoney(total, receipt.amount), "0");

  return (
    <div className="stack">
      <PageHeader title="Accounts dashboard" subtitle="Payment demands and receipt review for your branch." />
      <div className="grid grid-3">
        <Stat label="Open payment demands" value={openNotes.length} tone={openNotes.length ? "warning" : "neutral"} onClick={() => setActiveTile("acc_open_notes")} />
        <Stat label="Receipts pending review" value={pendingReceipts.length} tone={pendingReceipts.length ? "warning" : "success"} onClick={() => setActiveTile("acc_pending_receipts")} />
        <Stat label="Approved receipts" value={formatMoneyCompact(String(approvedTotal))} tone="success" onClick={() => setActiveTile("acc_approved_receipts")} />
      </div>
      {prefs.highlightOverdue && <PriorityQueueCard />}
      <Card title="Payment demands">
        <Table
          rows={demandNotes.data}
          empty="No payment demands for this branch."
          columns={[
            { key: "description", header: "Milestone", render: (note) => note.description },
            { key: "amount", header: "Amount due", render: (note) => formatMoneyCompact(addMoney(note.principal_amount, note.tax_amount)) },
            { key: "due", header: "Due date", render: (note) => <DateText value={note.due_at} /> },
            { key: "status", header: "Status", render: (note) => <StatusBadge status={note.status} /> },
          ]}
        />
      </Card>
      <Card title="Receipts pending review">
        <Table
          rows={receiptQueries.some((query) => query.isLoading) ? undefined : pendingReceipts}
          empty="No receipts pending review."
          columns={[
            { key: "reference", header: "Reference", render: (receipt) => receipt.reference },
            { key: "amount", header: "Amount", render: (receipt) => formatMoneyCompact(receipt.amount) },
            { key: "paid", header: "Received", render: (receipt) => <DateText value={receipt.paid_at} /> },
            { key: "mode", header: "Method", render: (receipt) => receipt.mode.replaceAll("_", " ") },
          ]}
        />
      </Card>
      {activeTile && (
        <Modal
          title={
            activeTile === "acc_open_notes"
              ? "Open payment demands"
              : activeTile === "acc_pending_receipts"
                ? "Receipts pending review"
                : "Approved receipts"
          }
          onClose={() => setActiveTile(null)}
        >
          {activeTile === "acc_open_notes" ? (
            <Table
              rows={openNotes}
              empty="No open payment demands."
              columns={[
                { key: "description", header: "Milestone", render: (note) => note.description },
                { key: "amount", header: "Amount due", render: (note) => formatMoneyCompact(addMoney(note.principal_amount, note.tax_amount)) },
                { key: "due", header: "Due date", render: (note) => <DateText value={note.due_at} /> },
                { key: "status", header: "Status", render: (note) => <StatusBadge status={note.status} /> },
              ]}
            />
          ) : (
            <Table
              rows={activeTile === "acc_pending_receipts" ? pendingReceipts : approvedReceipts}
              empty={activeTile === "acc_pending_receipts" ? "No receipts pending review." : "No approved receipts yet."}
              columns={[
                { key: "reference", header: "Reference", render: (receipt) => receipt.reference },
                { key: "amount", header: "Amount", render: (receipt) => formatMoneyCompact(receipt.amount) },
                { key: "paid", header: "Received", render: (receipt) => <DateText value={receipt.paid_at} /> },
                { key: "mode", header: "Method", render: (receipt) => receipt.mode.replaceAll("_", " ") },
              ]}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
