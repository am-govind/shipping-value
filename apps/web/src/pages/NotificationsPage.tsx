import type { Notification } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, KV, Modal, PageHeader, Stat, Table, Tabs, useAction } from "../components/ui";
import { api } from "../lib/api";

function parseCancelDetails(n: Notification): { property: string; cancelledBy: string; reason: string } {
  const property = n.title.replace(/^Removal request cancelled:\s*/i, "");
  const body = n.body ?? "";
  const newFormat = body.match(/^Cancelled by (.+?)\s*—\s*Reason:\s*(.+)$/i);
  if (newFormat) {
    return {
      property,
      cancelledBy: newFormat[1] ?? "Admin",
      reason: newFormat[2] ?? "No reason provided",
    };
  }
  const legacyFormat = body.match(/^(.+?)\s+cancelled the property removal request(?:\s*\((.+)\))?\.?$/i);
  if (legacyFormat) {
    return {
      property,
      cancelledBy: legacyFormat[1] ?? "Admin",
      reason: legacyFormat[2] ?? "No reason provided",
    };
  }
  return { property, cancelledBy: "Admin", reason: body || "No reason provided" };
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [tileModal, setTileModal] = useState<"all" | "unread" | "read" | null>(null);
  const [cancelledPopup, setCancelledPopup] = useState<Notification | null>(null);
  const list = useQuery({ queryKey: ["notifications", "all"], queryFn: () => api.notifications.list({ limit: 100 }) });
  const read = useAction(api.notifications.read, { invalidate: [["notifications"]] });
  const readAll = useAction(() => api.notifications.readAll(), { invalidate: [["notifications"]], success: "All notifications marked as read" });

  const items = list.data?.items ?? [];
  const unreadItems = items.filter((n) => !n.read_at);
  const shown = filter === "unread" ? unreadItems : items;

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Notifications"
        subtitle="Stay up to date on deal stage transitions, document approvals, task assignments, and SLA alerts."
        actions={
          <Button
            variant={unreadItems.length > 0 ? "primary" : "default"}
            disabled={unreadItems.length === 0 || readAll.isPending}
            onClick={() => readAll.mutate(undefined)}
          >
            Mark all read
          </Button>
        }
      />

      <div className="grid grid-3">
        <Stat label="Total Notifications" value={items.length} hint="Recent activity feed" onClick={() => setTileModal("all")} />
        <Stat label="Unread" value={unreadItems.length} tone={unreadItems.length > 0 ? "info" : "success"} hint={unreadItems.length > 0 ? "Requires your attention" : "All caught up"} onClick={() => setTileModal("unread")} />
        <Stat label="Read" value={items.length - unreadItems.length} tone="neutral" hint="Reviewed notifications" onClick={() => setTileModal("read")} />
      </div>

      <Card
        title={
          <span className="row" style={{ gap: 8 }}>
            <span>Activity feed</span>
            {unreadItems.length > 0 && <Badge tone="info">{unreadItems.length} unread</Badge>}
          </span>
        }
        actions={
          <Tabs
            value={filter}
            onChange={setFilter}
            tabs={[
              { key: "all", label: `All (${items.length})` },
              { key: "unread", label: `Unread (${unreadItems.length})` },
            ]}
          />
        }
      >
        <Table
          rows={list.isLoading ? undefined : shown}
          empty={filter === "unread" ? "No unread notifications." : "No notifications yet."}
          onRowClick={(n) => {
            if (!n.read_at) read.mutate(n.id);
            if (n.kind === "property.deletion_cancelled") {
              setCancelledPopup(n);
              return;
            }
            if (n.link) navigate(n.link);
          }}
          columns={[
            {
              key: "t",
              header: "",
              render: (n) => (n.read_at ? <span className="muted small">✓</span> : <span className="notif-dot-inline" title="Unread" />),
            },
            {
              key: "title",
              header: "Notification",
              render: (n) => (
                <div>
                  <strong style={{ fontWeight: n.read_at ? 500 : 700 }}>{n.title}</strong>
                  {n.body && <div className="muted small" style={{ marginTop: 2 }}>{n.body}</div>}
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (n) => (n.read_at ? <Badge tone="neutral">Read</Badge> : <Badge tone="info">New</Badge>),
            },
            { key: "when", header: "When", render: (n) => <DateText value={n.created_at} time /> },
          ]}
        />
      </Card>

      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All notifications"
              : tileModal === "unread"
                ? "Unread notifications"
                : "Read notifications"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? items
                  : tileModal === "unread"
                    ? unreadItems
                    : items.filter((n) => !!n.read_at)
              }
              empty="No notifications in this view."
              columns={[
                { key: "title", header: "Notification", render: (n) => <strong>{n.title}</strong> },
                { key: "status", header: "Status", render: (n) => (n.read_at ? <Badge tone="neutral">Read</Badge> : <Badge tone="info">New</Badge>) },
                { key: "when", header: "When", render: (n) => <DateText value={n.created_at} time /> },
              ]}
            />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
      {cancelledPopup && (() => {
        const info = parseCancelDetails(cancelledPopup);
        return (
          <Modal title="Property deletion request cancelled" onClose={() => setCancelledPopup(null)}>
            <div className="stack" style={{ gap: 14 }}>
              <KV
                items={[
                  ["Property", <strong>{info.property}</strong>],
                  ["Status", <Badge tone="warning">Cancelled by admin</Badge>],
                  ["Cancelled by", info.cancelledBy],
                  ["Reason", info.reason],
                  ["When", <DateText value={cancelledPopup.created_at} time />],
                ]}
              />
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <Button variant="primary" onClick={() => setCancelledPopup(null)}>Close</Button>
              </div>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
