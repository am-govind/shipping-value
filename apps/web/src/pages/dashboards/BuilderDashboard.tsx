import { addMoney, formatMoneyCompact, humanize, P, PROPERTY_STATUS_COLORS, type Dashboard, type SalesDemandNote, type SalesLead, type SalesProject, type SalesReceipt, type SalesUnit, type SiteVisit, type Task } from "@landcrm/domain";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, Empty, KV, LoadingState, Modal, PageHeader, Stat, StatusBadge, Table } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan, useMe } from "../../lib/auth";
import { PriorityQueueCard } from "./PriorityQueueCard";

export function BuilderDashboard({ projects, unitQueries, myTasks, dash, highlightOverdue }: { projects: UseQueryResult<SalesProject[]>; unitQueries: UseQueryResult<SalesUnit[]>[]; myTasks: UseQueryResult<{ items: Task[]; total: number }>; dash: UseQueryResult<Dashboard>; highlightOverdue: boolean }) {
  const me = useMe();
  const [activeTile, setActiveTile] = useState<string | null>(null);
  const prefs = { highlightOverdue };
  const allUnits = unitQueries.flatMap((query) => query.data ?? []);
  const projList = projects.data ?? [];
  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Construction & development dashboard"
        subtitle={`Active project developments · ${me.memberships.find((m) => m.tenant_id === me.tenant_id)?.tenant_name ?? "Current company"}`}
      />
      <div className="grid grid-3">
        <Stat label="Active projects" value={projList.length} tone="neutral" hint="Under construction" onClick={() => setActiveTile("builder_projects")} />
        <Stat label="Total units" value={allUnits.length} tone="neutral" hint="Across all developments" onClick={() => setActiveTile("builder_units")} />
        <Stat label="My pending tasks" value={myTasks.data?.total ?? 0} tone={(myTasks.data?.total ?? 0) > 0 ? "warning" : "success"} hint="Construction & site milestones" onClick={() => setActiveTile("builder_tasks")} />
      </div>
      {prefs.highlightOverdue && <PriorityQueueCard />}
      <Card title="Active projects under construction" actions={<Link to="/sales?tab=projects">Manage projects</Link>}>
        <Table
          rows={projects.isLoading ? undefined : projList}
          empty="No active construction projects."
          columns={[
            { key: "code", header: "Code", render: (p) => <span className="mono bold">{p.code}</span> },
            { key: "name", header: "Project name", render: (p) => <strong>{p.name}</strong> },
            { key: "type", header: "Type", render: (p) => <span style={{ textTransform: "capitalize" }}>{p.project_type}</span> },
            { key: "rera", header: "RERA #", render: (p) => p.rera_number || <span className="muted">—</span> },
          ]}
        />
      </Card>
      <Card title="My construction tasks" actions={<Link to="/tasks">View all tasks</Link>}>
        <Table
          rows={myTasks.data?.items}
          empty="No pending tasks assigned."
          columns={[
            { key: "t", header: "Task", render: (task) => task.title },
            { key: "p", header: "Priority", render: (task) => <StatusBadge status={task.priority} /> },
            { key: "d", header: "Due", render: (task) => <DateText value={task.due_date} /> },
          ]}
        />
      </Card>
      {activeTile && (
        <Modal
          title={
            activeTile === "builder_projects"
              ? "Active projects"
              : activeTile === "builder_units"
                ? "All project units"
                : "My pending tasks"
          }
          onClose={() => setActiveTile(null)}
        >
          {activeTile === "builder_projects" ? (
            <Table
              rows={projList}
              empty="No active projects."
              columns={[
                { key: "name", header: "Project", render: (p) => <strong>{p.name}</strong> },
                { key: "code", header: "Code", render: (p) => <span className="mono small">{p.code}</span> },
                { key: "status", header: "Status", render: (p) => <StatusBadge status={p.status} /> },
              ]}
            />
          ) : activeTile === "builder_units" ? (
            <Table
              rows={allUnits}
              empty="No units defined."
              columns={[
                { key: "project", header: "Project", render: (u) => projList.find((p) => p.id === u.project_id)?.name ?? "Project" },
                { key: "unit", header: "Unit", render: (u) => u.unit_number },
                { key: "type", header: "Type", render: (u) => u.unit_type.replaceAll("_", " ") },
                { key: "status", header: "Status", render: (u) => <StatusBadge status={u.status} /> },
              ]}
            />
          ) : (
            <Table
              rows={myTasks.data?.items}
              empty="No pending tasks."
              columns={[
                { key: "t", header: "Task", render: (task) => task.title },
                { key: "p", header: "Priority", render: (task) => <StatusBadge status={task.priority} /> },
                { key: "d", header: "Due", render: (task) => <DateText value={task.due_date} /> },
              ]}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
