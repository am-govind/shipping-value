import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { Badge, Button, Card, PageHeader, Stat, Table } from "../../components/ui";
import { api } from "../../lib/api";

export function BroadcastsPage() {
  const [tab, setTab] = useState<"" | "individual" | "stage_nurturing">("");

  const { data: broadcasts = [], isLoading } = useQuery({
    queryKey: ["whatsapp", "broadcasts", tab],
    queryFn: () => api.whatsapp.broadcasts(tab ? { broadcast_type: tab } : undefined),
  });

  const totalRecipients = broadcasts.reduce((s, b) => s + b.total_recipients, 0);
  const totalSent = broadcasts.reduce((s, b) => s + b.sent_count, 0);
  const totalDelivered = broadcasts.reduce((s, b) => s + b.delivered_count, 0);
  const totalFailed = broadcasts.reduce((s, b) => s + b.failed_count, 0);

  return (
    <div className="stack" style={{ gap: "16px" }}>
      <PageHeader
        title="Broadcast"
        subtitle="Bulk WhatsApp campaigns"
        actions={
          <div className="row" style={{ gap: "8px" }}>
            <Link to="/whatsapp/templates" className="btn">Templates</Link>
            <Link to="/whatsapp/broadcast/new" className="btn btn-primary">+ New Broadcast</Link>
          </div>
        }
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "12px" }}>
        <Stat label="Total Broadcasts" value={broadcasts.length} />
        <Stat label="Total Recipients" value={totalRecipients} />
        <Stat label="Messages Sent" value={totalSent} />
        <Stat label="Messages Delivered" value={totalDelivered} />
        <Stat label="Failed Messages" value={totalFailed} />
      </div>

      <Card>
        <div className="row" style={{ gap: "8px", marginBottom: "12px" }}>
          <Button variant={tab === "" ? "primary" : "default"} onClick={() => setTab("")}>All</Button>
          <Button variant={tab === "individual" ? "primary" : "default"} onClick={() => setTab("individual")}>Individual Broadcasts</Button>
          <Button variant={tab === "stage_nurturing" ? "primary" : "default"} onClick={() => setTab("stage_nurturing")}>Stage Nurturing</Button>
        </div>

        {isLoading ? (
          <p className="muted">Loading broadcasts...</p>
        ) : (
          <Table
            columns={[
              { key: "date", header: "Date", render: (b) => new Date(b.created_at).toLocaleString() },
              { key: "name", header: "Broadcast Details", render: (b) => <strong>{b.name}</strong> },
              { key: "type", header: "Type", render: (b) => <Badge tone="info">{b.broadcast_type === "stage_nurturing" ? "Stage Nurturing" : "Individual"}</Badge> },
              { key: "template", header: "Template", render: (b) => b.template_name || "—" },
              {
                key: "rate",
                header: "Success Rate",
                render: (b) => {
                  const pct = b.total_recipients > 0 ? Math.round((b.sent_count / b.total_recipients) * 100) : 0;
                  return (
                    <div className="stack" style={{ gap: "4px", minWidth: "110px" }}>
                      <span style={{ fontSize: "12px" }}>{pct}% ({b.sent_count}/{b.total_recipients})</span>
                      <div style={{ height: "6px", background: "var(--muted-bg)", borderRadius: "4px", overflow: "hidden" }}>
                        <div style={{ width: `${pct}%`, height: "100%", background: pct > 0 ? "#22c55e" : "#ef4444" }} />
                      </div>
                    </div>
                  );
                },
              },
              {
                key: "status",
                header: "Status",
                render: (b) => <Badge tone={b.status === "sent" ? "success" : b.status === "failed" ? "danger" : "warning"}>{b.status}</Badge>,
              },
            ]}
            rows={broadcasts}
            empty="No broadcasts sent yet."
          />
        )}
      </Card>
    </div>
  );
}
