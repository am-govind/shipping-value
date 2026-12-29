import { addMoney, formatMoneyCompact, humanize, P, PROPERTY_STATUS_COLORS, type Dashboard, type SalesDemandNote, type SalesLead, type SalesProject, type SalesReceipt, type SalesUnit, type SiteVisit, type Task } from "@landcrm/domain";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, Empty, KV, LoadingState, Modal, PageHeader, Stat, StatusBadge, Table } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan, useMe } from "../../lib/auth";
import { PriorityQueueCard } from "./PriorityQueueCard";

export function SalespersonDashboard({ projects, salesLeads, unitQueries, myTasks, visits, highlightOverdue }: { projects: UseQueryResult<SalesProject[]>; salesLeads: UseQueryResult<SalesLead[]>; unitQueries: UseQueryResult<SalesUnit[]>[]; myTasks: UseQueryResult<{ items: Task[] }>; visits: UseQueryResult<{ items: SiteVisit[] }>; highlightOverdue: boolean }) {
  const allowed = useCan();
  const me = useMe();
  const navigate = useNavigate();
  const [selectedLead, setSelectedLead] = useState<SalesLead | null>(null);
  const [activeTile, setActiveTile] = useState<string | null>(null);
  const prefs = { highlightOverdue };
  const units = unitQueries.flatMap((query) => query.data ?? []);
  const available = units.filter((unit) => unit.status === "available").length;
  const held = units.filter((unit) => ["soft_blocked", "reserved"].includes(unit.status)).length;
  const booked = units.filter((unit) => ["booked", "sold"].includes(unit.status)).length;

  return (
    <div className="stack">
      <PageHeader title="Sales dashboard" subtitle={`Your assigned inventory · ${me.memberships.find((membership) => membership.tenant_id === me.tenant_id)?.tenant_name ?? "Current company"}`} />
      <div className="grid grid-3">
        <Stat label="Assigned units" value={units.length} onClick={() => setActiveTile("sales_all")} />
        <Stat label="Available" value={available} tone="success" onClick={() => setActiveTile("sales_available")} />
        <Stat label="Held or booked" value={held + booked} tone={held + booked ? "warning" : "neutral"} hint={`${held} held · ${booked} booked or sold`} onClick={() => setActiveTile("sales_held_booked")} />
      </div>
      <Card
        title={
          <span className="row" style={{ gap: 8 }}>
            <span>Leads</span>
            {salesLeads.data && <Badge tone="info">{salesLeads.data.length}</Badge>}
          </span>
        }
        actions={<Link to="/leads">Manage leads</Link>}
      >
        <Table
          rows={salesLeads.isLoading ? undefined : salesLeads.data}
          empty="No leads assigned yet."
          onRowClick={(lead) => setSelectedLead(lead)}
          columns={[
            {
              key: "name",
              header: "Lead",
              render: (lead) => (
                <div>
                  <strong>{lead.name}</strong>
                  {(lead.phone || lead.email) && (
                    <div className="muted small">{[lead.phone, lead.email].filter(Boolean).join(" · ")}</div>
                  )}
                </div>
              ),
            },
            {
              key: "project",
              header: "Project",
              render: (lead) => projects.data?.find((project) => project.id === lead.project_id)?.name ?? "—",
            },
            {
              key: "source",
              header: "Source",
              render: (lead) => <span style={{ textTransform: "capitalize" }}>{lead.source.replaceAll("_", " ")}</span>,
            },
            {
              key: "status",
              header: "Status",
              render: (lead) => <StatusBadge status={lead.status} />,
            },
            {
              key: "expires",
              header: "Attribution expires",
              render: (lead) => <DateText value={lead.attribution_expires_at} />,
            },
          ]}
        />
      </Card>
      {prefs.highlightOverdue && <PriorityQueueCard />}
      <Card title="My assigned inventory">
        <Table
          rows={projects.isLoading || unitQueries.some((query) => query.isLoading) ? undefined : units}
          empty="No units assigned to you yet."
          columns={[
            { key: "project", header: "Project", render: (unit) => projects.data?.find((project) => project.id === unit.project_id)?.name ?? "Project" },
            { key: "unit", header: "Unit", render: (unit) => unit.unit_number },
            { key: "type", header: "Type", render: (unit) => unit.unit_type.replaceAll("_", " ") },
            { key: "status", header: "Status", render: (unit) => <StatusBadge status={unit.status} /> },
          ]}
        />
      </Card>
      <Card title="My open tasks" actions={<Link to="/tasks">All tasks</Link>}>
        <Table rows={myTasks.data?.items} empty="No open tasks." columns={[
          { key: "t", header: "Task", render: (task) => task.title },
          { key: "p", header: "Priority", render: (task) => <StatusBadge status={task.priority} /> },
          { key: "d", header: "Due", render: (task) => <DateText value={task.due_date} /> },
        ]} />
      </Card>
      {activeTile && (
        <Modal
          title={
            activeTile === "sales_all"
              ? "Assigned units"
              : activeTile === "sales_available"
                ? "Available units"
                : "Held or booked units"
          }
          onClose={() => setActiveTile(null)}
        >
          <Table
            rows={
              activeTile === "sales_all"
                ? units
                : activeTile === "sales_available"
                  ? units.filter((u) => u.status === "available")
                  : units.filter((u) => ["soft_blocked", "reserved", "booked", "sold"].includes(u.status))
            }
            empty="No matching units."
            columns={[
              { key: "project", header: "Project", render: (u) => projects.data?.find((p) => p.id === u.project_id)?.name ?? "Project" },
              { key: "unit", header: "Unit", render: (u) => u.unit_number },
              { key: "type", header: "Type", render: (u) => u.unit_type.replaceAll("_", " ") },
              { key: "status", header: "Status", render: (u) => <StatusBadge status={u.status} /> },
              { key: "price", header: "Base price", render: (u) => formatMoneyCompact(u.base_price) },
            ]}
          />
        </Modal>
      )}
      {selectedLead && (
        <Modal title={selectedLead.name} onClose={() => setSelectedLead(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <KV
              items={[
                ["Status", <StatusBadge status={selectedLead.status} />],
                ["Phone", selectedLead.phone ? <a href={`tel:${selectedLead.phone}`}>{selectedLead.phone}</a> : null],
                ["Email", selectedLead.email ? <a href={`mailto:${selectedLead.email}`}>{selectedLead.email}</a> : null],
                ["Project", projects.data?.find((project) => project.id === selectedLead.project_id)?.name ?? "—"],
                ["Source", <span style={{ textTransform: "capitalize" }}>{selectedLead.source.replaceAll("_", " ")}</span>],
                ["Attribution expires", <DateText value={selectedLead.attribution_expires_at} />],
                ["Notes", selectedLead.notes],
              ]}
            />
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <Button onClick={() => setSelectedLead(null)}>Close</Button>
              <Button
                variant="primary"
                onClick={() => {
                  setSelectedLead(null);
                  navigate("/leads");
                }}
              >
                Open in Leads →
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
