import { P, TASK_STATUSES, type Task } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { TaskForm, taskColumns, useUsers } from "../components/TasksPanel";
import { Button, Card, DateText, Modal, PageHeader, Select, Stat, StatusBadge, Table, useAction } from "../components/ui";
import { api } from "../lib/api";
import { Can, useCan } from "../lib/auth";

export function TasksPage() {
  const allowed = useCan();
  const users = useUsers();
  const [f, setF] = useState({ status: "open", mine: true, overdue: false, assignee_id: "" });
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const query = {
    status: f.status ? [f.status] : undefined,
    mine: f.mine || undefined,
    overdue: f.overdue || undefined,
    assignee_id: !f.mine ? f.assignee_id : undefined,
    limit: 200,
  };
  const tasks = useQuery({ queryKey: ["tasks", "page", query], queryFn: () => api.tasks.list(query) });
  const done = useAction((t: Task) => api.tasks.update(t.id, { status: "done" }), { invalidate: [["tasks"]] });

  const allItems = tasks.data?.items ?? [];
  const openCount = allItems.filter((t) => t.status === "open" || t.status === "in_progress").length;
  const doneCount = allItems.filter((t) => t.status === "done").length;
  const overdueCount = allItems.filter((t) => t.due_date && new Date(t.due_date) < new Date() && t.status !== "done").length;
  const [tileModal, setTileModal] = useState<"all" | "open" | "done" | "overdue" | null>(null);

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Tasks & action items"
        subtitle="Manage deal checklist assignments, due diligence deliverables, and site follow-up milestones."
        actions={
          <Can p={P.TASK_WRITE}>
            <Button variant="primary" onClick={() => setEditing("new")}>
              + New task
            </Button>
          </Can>
        }
      />

      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Total Action Items"
          value={allItems.length}
          tone="neutral"
          hint="Tracked deliverables"
          onClick={() => setTileModal("all")}
        />
        <Stat
          label="Pending Execution"
          value={openCount}
          tone={openCount > 0 ? "warning" : "neutral"}
          hint="Open or in-progress tasks"
          onClick={() => setTileModal("open")}
        />
        <Stat
          label="Completed"
          value={doneCount}
          tone="success"
          hint={`${allItems.length > 0 ? Math.round((doneCount / allItems.length) * 100) : 0}% completion velocity`}
          onClick={() => setTileModal("done")}
        />
        <Stat
          label="Overdue Deadlines"
          value={overdueCount}
          tone={overdueCount > 0 ? "danger" : "success"}
          hint={overdueCount > 0 ? `${overdueCount} tasks past target date` : "All deadlines on schedule"}
          onClick={() => setTileModal("overdue")}
        />
      </div>

      {/* 2. Tasks Workspace Card */}
      <Card title={`Tasks list (${allItems.length})`}>
        <div className="stack" style={{ gap: "14px" }}>
          {/* Filter Toolbar */}
          <div className="filter-toolbar">
            <div className="row" style={{ gap: "4px" }}>
              {(["all", "open", "in_progress", "blocked", "done"] as const).map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={(st === "all" ? !f.status : f.status === st) ? "primary" : "default"}
                  onClick={() => setF({ ...f, status: st === "all" ? "" : st })}
                >
                  {st === "all" ? "All Tasks" : st.charAt(0).toUpperCase() + st.slice(1).replace(/_/g, " ")}
                </Button>
              ))}
            </div>
            {!f.mine && (
              <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
                <Select
                  value={f.assignee_id}
                  onChange={(e) => setF({ ...f, assignee_id: e.target.value })}
                  placeholder="Any assignee"
                  options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? u.id }))}
                />
              </div>
            )}
            <div className="row" style={{ marginLeft: "auto", gap: "14px" }}>
              <label className="row small" style={{ cursor: "pointer", userSelect: "none" }}>
                <input type="checkbox" checked={f.mine} onChange={(e) => setF({ ...f, mine: e.target.checked })} />
                Assigned to me
              </label>
              <label className="row small" style={{ cursor: "pointer", userSelect: "none" }}>
                <input type="checkbox" checked={f.overdue} onChange={(e) => setF({ ...f, overdue: e.target.checked })} />
                Overdue only
              </label>
            </div>
          </div>

          <Table
            rows={allItems}
            empty="No tasks match the selected filters."
            onRowClick={allowed(P.TASK_WRITE) ? (t) => setEditing(t) : undefined}
            columns={[
              ...taskColumns(users.data, allowed(P.TASK_WRITE) ? (t) => done.mutate(t) : undefined),
              {
                key: "link",
                header: "Associated Record",
                render: (t) =>
                  t.deal_id ? (
                    <Link to={`/deals/${t.deal_id}`} onClick={(e) => e.stopPropagation()}>
                      Deal Record →
                    </Link>
                  ) : t.property_id ? (
                    <Link to={`/properties/${t.property_id}`} onClick={(e) => e.stopPropagation()}>
                      Property Parcel →
                    </Link>
                  ) : (
                    <span className="muted">—</span>
                  ),
              },
            ]}
          />
        </div>
      </Card>
      {editing && <TaskForm task={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All action items"
              : tileModal === "open"
                ? "Pending tasks"
                : tileModal === "done"
                  ? "Completed tasks"
                  : "Overdue deadlines"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? allItems
                  : tileModal === "open"
                    ? allItems.filter((t) => t.status === "open" || t.status === "in_progress")
                    : tileModal === "done"
                      ? allItems.filter((t) => t.status === "done")
                      : allItems.filter((t) => t.due_date && new Date(t.due_date) < new Date() && t.status !== "done")
              }
              empty="No matching tasks."
              columns={[
                { key: "title", header: "Task", render: (t) => <strong>{t.title}</strong> },
                { key: "priority", header: "Priority", render: (t) => <StatusBadge status={t.priority} /> },
                { key: "status", header: "Status", render: (t) => <StatusBadge status={t.status} /> },
                { key: "due", header: "Due", render: (t) => <DateText value={t.due_date} /> },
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
