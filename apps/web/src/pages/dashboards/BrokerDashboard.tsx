import { addMoney, formatMoneyCompact, humanize, P, PROPERTY_STATUS_COLORS, type Dashboard, type SalesDemandNote, type SalesLead, type SalesProject, type SalesReceipt, type SalesUnit, type SiteVisit, type Task } from "@landcrm/domain";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, Empty, KV, LoadingState, Modal, PageHeader, Stat, StatusBadge, Table } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan, useMe } from "../../lib/auth";
import { PriorityQueueCard } from "./PriorityQueueCard";

export function BrokerDashboard({ projects, unitQueries, visits, dash, highlightOverdue }: { projects: UseQueryResult<SalesProject[]>; unitQueries: UseQueryResult<SalesUnit[]>[]; visits: UseQueryResult<{ items: SiteVisit[] }>; dash: UseQueryResult<Dashboard>; highlightOverdue: boolean }) {
  const me = useMe();
  const [activeTile, setActiveTile] = useState<string | null>(null);
  const prefs = { highlightOverdue };
  const units = unitQueries.flatMap((query) => query.data ?? []);
  const available = units.filter((unit) => unit.status === "available").length;
  const reservedOrSold = units.filter((unit) => ["reserved", "sold", "booked"].includes(unit.status)).length;

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Channel partner & broker dashboard"
        subtitle={`Available inventory & site appointments · ${me.memberships.find((m) => m.tenant_id === me.tenant_id)?.tenant_name ?? "Current company"}`}
      />
      <div className="grid grid-3">
        <Stat label="Units available for sale" value={available} tone="success" hint="Ready for client recommendation" onClick={() => setActiveTile("broker_available")} />
        <Stat label="Units reserved or sold" value={reservedOrSold} tone="neutral" hint="In project inventory" onClick={() => setActiveTile("broker_reserved")} />
        <Stat label="Upcoming site visits" value={visits.data?.items?.length ?? 0} tone={(visits.data?.items?.length ?? 0) > 0 ? "info" : "neutral"} hint="Scheduled client appointments" onClick={() => setActiveTile("broker_visits")} />
      </div>
      {prefs.highlightOverdue && <PriorityQueueCard />}
      <Card title="Available inventory for recommendation" actions={<Link to="/sales">Browse inventory</Link>}>
        <Table
          rows={projects.isLoading || unitQueries.some((q) => q.isLoading) ? undefined : units.filter((u) => u.status === "available")}
          empty="No available inventory currently."
          columns={[
            { key: "project", header: "Project", render: (unit) => projects.data?.find((p) => p.id === unit.project_id)?.name ?? "Project" },
            { key: "unit", header: "Unit #", render: (unit) => unit.unit_number },
            { key: "type", header: "Type", render: (unit) => unit.unit_type.replaceAll("_", " ") },
            { key: "price", header: "Base price", render: (unit) => formatMoneyCompact(unit.base_price) },
          ]}
        />
      </Card>
      <Card title="Upcoming scheduled visits" actions={<Link to="/site-visits">All visits</Link>}>
        <Table
          rows={visits.data?.items}
          empty="No upcoming site visits scheduled."
          columns={[
            { key: "title", header: "Visit", render: (v: SiteVisit) => v.title },
            { key: "start", header: "Time", render: (v: SiteVisit) => <DateText value={v.scheduled_start} /> },
            { key: "status", header: "Status", render: (v: SiteVisit) => <StatusBadge status={v.status} /> },
          ]}
        />
      </Card>
      {activeTile && (
        <Modal
          title={
            activeTile === "broker_available"
              ? "Units available for sale"
              : activeTile === "broker_reserved"
                ? "Units reserved or sold"
                : "Upcoming site visits"
          }
          onClose={() => setActiveTile(null)}
        >
          {activeTile === "broker_visits" ? (
            <Table
              rows={visits.data?.items}
              empty="No upcoming site visits scheduled."
              columns={[
                { key: "title", header: "Visit", render: (v: SiteVisit) => v.title },
                { key: "start", header: "Time", render: (v: SiteVisit) => <DateText value={v.scheduled_start} time /> },
                { key: "status", header: "Status", render: (v: SiteVisit) => <StatusBadge status={v.status} /> },
              ]}
            />
          ) : (
            <Table
              rows={
                activeTile === "broker_available"
                  ? units.filter((u) => u.status === "available")
                  : units.filter((u) => ["reserved", "sold", "booked"].includes(u.status))
              }
              empty="No matching units."
              columns={[
                { key: "project", header: "Project", render: (u) => projects.data?.find((p) => p.id === u.project_id)?.name ?? "Project" },
                { key: "unit", header: "Unit", render: (u) => u.unit_number },
                { key: "status", header: "Status", render: (u) => <StatusBadge status={u.status} /> },
                { key: "price", header: "Base price", render: (u) => formatMoneyCompact(u.base_price) },
              ]}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
