import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { Badge, Card, PageHeader, Select, Stat } from "../../components/ui";
import { api } from "../../lib/api";

export function OverviewPage() {
  const [days, setDays] = useState(7);
  const { data, isLoading } = useQuery({
    queryKey: ["whatsapp", "overview", days],
    queryFn: () => api.whatsapp.overview(days),
  });

  if (isLoading || !data) {
    return <Card><p className="muted">Loading WhatsApp overview...</p></Card>;
  }

  const maxBar = Math.max(1, ...data.series.map((d) => Math.max(d.sent, d.received)));

  return (
    <div className="stack" style={{ gap: "18px" }}>
      <PageHeader
        title="Overview"
        subtitle="Account and message activity"
        actions={
          <Select
            value={String(days)}
            onChange={(e) => setDays(Number(e.target.value))}
            options={[
              { value: "7", label: "Last 7 days" },
              { value: "14", label: "Last 14 days" },
              { value: "30", label: "Last 30 days" },
            ]}
          />
        }
      />

      <Card>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <div className="stack" style={{ gap: "4px" }}>
            <div className="row" style={{ gap: "10px", alignItems: "center" }}>
              <strong style={{ fontSize: "16px" }}>{data.account.business_name}</strong>
              <Badge tone={data.account.status === "connected" ? "success" : "warning"}>
                {data.account.status === "connected" ? "Connected" : "Setup needed"}
              </Badge>
            </div>
            <div className="muted" style={{ fontSize: "13px" }}>
              {data.account.display_phone_number || "No phone connected yet"}
              {data.account.connected_at ? ` · Since ${new Date(data.account.connected_at).toLocaleDateString()}` : ""}
            </div>
          </div>
          <Link to="/whatsapp/profile" className="btn">Manage profile</Link>
        </div>
      </Card>

      <div className="grid grid-4">
        <Stat label="Today Sent" value={data.today.sent} />
        <Stat label="Today Received" value={data.today.received} />
        <Stat label="Today Broadcasts" value={data.today.broadcasts} />
        <Stat label="Today Total" value={data.today.total} />
      </div>

      <Card title={`Last ${days} days (Sent vs Received)`}>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${data.series.length}, minmax(28px, 1fr))`, gap: "10px", alignItems: "end", height: "180px", paddingTop: "16px" }}>
          {data.series.map((d) => (
            <div key={d.date} className="stack" style={{ gap: "4px", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
              <div className="row" style={{ gap: "3px", alignItems: "flex-end", height: "135px" }}>
                <div
                  title={`Sent: ${d.sent}`}
                  style={{ width: "12px", height: `${Math.max(4, Math.round((d.sent / maxBar) * 125))}px`, background: "#22c55e", borderRadius: "4px 4px 0 0" }}
                />
                <div
                  title={`Received: ${d.received}`}
                  style={{ width: "12px", height: `${Math.max(2, Math.round((d.received / maxBar) * 125))}px`, background: "#3b82f6", borderRadius: "4px 4px 0 0" }}
                />
              </div>
              <span className="muted" style={{ fontSize: "10px" }}>{d.date.slice(5)}</span>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-4">
        <Stat label="Active Chats" value={data.summary.active_chats} />
        <Stat label="Templates" value={data.summary.templates} />
        <Stat label="Broadcasts" value={data.summary.broadcasts} />
        <Stat label="Credits" value={`${data.summary.credits} ${data.summary.currency}`} />
      </div>

      <div className="grid grid-2">
        <Card title="Chat">
          <p className="muted">Open 1:1 customer conversations</p>
          <Link to="/whatsapp/chat" className="btn">Open WhatsApp Inbox</Link>
        </Card>
        <Card title="Automations">
          <p className="muted">Build visual chatflows & stage nurturing</p>
          <Link to="/whatsapp/automations" className="btn btn-primary">Open Automations</Link>
        </Card>
      </div>
    </div>
  );
}
