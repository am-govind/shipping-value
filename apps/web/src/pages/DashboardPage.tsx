import { formatMoneyCompact, humanize, P, PROPERTY_STATUS_COLORS, type SiteVisit } from "@landcrm/domain";
import type { SalesLead } from "@landcrm/api-client";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, Empty, KV, LoadingState, Modal, PageHeader, Stat, StatusBadge, Table } from "../components/ui";
import { api } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { loadUserPrefs } from "../lib/prefs";

function PriorityQueueCard() {
  const navigate = useNavigate();
  const [urgencyFilter, setUrgencyFilter] = useState<"all" | "critical" | "high">("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [showAll, setShowAll] = useState(false);
  const queue = useQuery({ queryKey: ["priority-queue"], queryFn: api.reports.priorityQueue });

  const items = queue.data?.items ?? [];
  const counts = queue.data?.counts ?? { total: 0, critical: 0, high: 0 };
  const kinds = Array.from(new Set(items.map((i) => i.kind)));

  const filtered = items.filter((i) => {
    if (urgencyFilter !== "all" && i.urgency !== urgencyFilter) return false;
    if (kindFilter !== "all" && i.kind !== kindFilter) return false;
    return true;
  });
  const visible = showAll ? filtered : filtered.slice(0, 5);

  return (
    <Card
      title={
        <span className="row" style={{ gap: 8 }}>
          <span>Priority action queue</span>
          {counts.critical > 0 && <Badge tone="danger">{counts.critical} critical</Badge>}
          {counts.high > 0 && <Badge tone="warning">{counts.high} high</Badge>}
        </span>
      }
      actions={
        <div className="row" style={{ gap: 4 }}>
          <Button size="sm" variant={urgencyFilter === "all" ? "primary" : "ghost"} onClick={() => setUrgencyFilter("all")}>
            All ({items.length})
          </Button>
          <Button size="sm" variant={urgencyFilter === "critical" ? "primary" : "ghost"} onClick={() => setUrgencyFilter("critical")}>
            Critical ({counts.critical})
          </Button>
          <Button size="sm" variant={urgencyFilter === "high" ? "primary" : "ghost"} onClick={() => setUrgencyFilter("high")}>
            High ({counts.high})
          </Button>
        </div>
      }
    >
      {queue.isError ? (
        <div className="inline-error">
          Unable to load priority queue{queue.error instanceof Error ? `: ${queue.error.message}` : "."}
        </div>
      ) : queue.isLoading ? (
        <LoadingState label="Loading priority items…" />
      ) : items.length === 0 ? (
        <Empty>No urgent actions pending for your role right now.</Empty>
      ) : (
        <div className="stack" style={{ gap: "10px" }}>
          {kinds.length > 1 && (
            <div className="row" style={{ gap: 6 }}>
              <Button size="sm" variant={kindFilter === "all" ? "primary" : "default"} onClick={() => setKindFilter("all")}>
                All areas
              </Button>
              {kinds.map((k) => (
                <Button key={k} size="sm" variant={kindFilter === k ? "primary" : "default"} onClick={() => setKindFilter(k)}>
                  {k} ({items.filter((i) => i.kind === k).length})
                </Button>
              ))}
            </div>
          )}

          {visible.length === 0 ? (
            <Empty>No matching items for this filter.</Empty>
          ) : (
            <div className="pq-list">
              {visible.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`pq-row pq-${item.urgency}`}
                  onClick={() => navigate(item.link)}
                >
                  <div className="pq-row-main">
                    <div className="pq-row-top">
                      <span className="pq-kind">{item.kind}</span>
                      <span className="muted small">·</span>
                      <span className="pq-title">{item.title}</span>
                    </div>
                    <div className="pq-sub">{item.subtitle}</div>
                  </div>
                  <div className="pq-row-right">
                    {item.assignee && (
                      <Badge tone="neutral">{item.assignee}</Badge>
                    )}
                    <Badge tone={item.urgency === "critical" ? "danger" : item.urgency === "high" ? "warning" : "info"}>
                      {item.badge}
                    </Badge>
                    <span className="pq-arrow" aria-hidden="true">→</span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {filtered.length > 5 && (
            <div className="pq-footer">
              <Button size="sm" variant="ghost" onClick={() => setShowAll((s) => !s)}>
                {showAll ? "Show top 5 ↑" : `Show all ${filtered.length} items ↓`}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const allowed = useCan();
  const me = useMe();
  const prefs = loadUserPrefs(me.id);
  const [selectedLead, setSelectedLead] = useState<SalesLead | null>(null);
  const [activeTile, setActiveTile] = useState<string | null>(null);
  const isSalesperson = me.role_keys.includes("salesperson");
  const isAccounts = me.role_keys.includes("accounts");
  const isBuilder = me.role_keys.includes("builder");
  const isBroker = me.role_keys.includes("broker");
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: api.reports.dashboard, enabled: allowed(P.REPORT_READ) });
  const propSummary = useQuery({
    queryKey: ["properties", "dash-summary"],
    queryFn: () => api.properties.list({ limit: 200 }),
    enabled: allowed(P.REPORT_READ) && allowed(P.PROPERTY_READ),
  });
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects, enabled: isSalesperson || isBuilder || isBroker });
  const salesLeads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads, enabled: isSalesperson && allowed(P.SALES_READ) });
  const unitQueries = useQueries({
    queries: (projects.data ?? []).map((project) => ({
      queryKey: ["sales", "units", project.id],
      queryFn: () => api.sales.units(project.id),
      enabled: isSalesperson || isBuilder || isBroker,
    })),
  });
  const myTasks = useQuery({ queryKey: ["tasks", "mine-open"], queryFn: () => api.tasks.list({ mine: true, status: ["open", "in_progress", "blocked"], limit: 10 }) });
  const visits = useQuery({
    queryKey: ["site-visits", "upcoming"],
    queryFn: () => api.siteVisits.list({ mine: true, status: ["scheduled"], starts_after: new Date().toISOString(), limit: 5 }),
    enabled: allowed(P.SITE_VISIT_READ),
  });
  const demandNotes = useQuery({ queryKey: ["sales", "demand-notes"], queryFn: api.sales.demandNotes, enabled: isAccounts });
  const receiptQueries = useQueries({
    queries: (demandNotes.data ?? []).map((note) => ({
      queryKey: ["sales", "receipts", note.id],
      queryFn: () => api.sales.receipts(note.id),
      enabled: isAccounts,
    })),
  });

  if (isAccounts) {
    const receipts = receiptQueries.flatMap((query) => query.data ?? []);
    const pendingReceipts = receipts.filter((receipt) => receipt.status === "recorded");
    const approvedReceipts = receipts.filter((receipt) => receipt.status === "approved");
    const openNotes = (demandNotes.data ?? []).filter((note) => ["due", "partially_paid"].includes(note.status));
    const approvedTotal = approvedReceipts.reduce((total, receipt) => total + Number(receipt.amount), 0);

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
              { key: "amount", header: "Amount due", render: (note) => formatMoneyCompact(String(Number(note.principal_amount) + Number(note.tax_amount))) },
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
                  { key: "amount", header: "Amount due", render: (note) => formatMoneyCompact(String(Number(note.principal_amount) + Number(note.tax_amount))) },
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

  if (isSalesperson) {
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

  if (isBuilder) {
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

  if (isBroker) {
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

  if (!allowed(P.REPORT_READ)) return <PageHeader title="Welcome" subtitle="Use the navigation to get started." />;
  const d = dash.data;

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Executive command center"
        subtitle="Real-time operational intelligence, pipeline velocity, payment milestones, and branch performance."
        actions={
          <div className="row">
            {allowed(P.DEAL_READ) && (
              <Link to="/deals" className="btn btn-primary btn-sm">
                View pipeline
              </Link>
            )}
            {allowed(P.PROPERTY_READ) && (
              <Link to="/properties" className="btn btn-sm">
                Properties
              </Link>
            )}
            {allowed(P.PROPERTY_READ) && (
              <Link to="/map" className="btn btn-sm">
                GIS Map
              </Link>
            )}
          </div>
        }
      />
      {d && (
        <>
          <div className="grid grid-4">
            <Stat label="Active deals" value={d.deals.active} hint={`${d.deals.won_this_month} won this month`} onClick={() => setActiveTile("active_deals")} />
            <Stat label="Pipeline value" value={formatMoneyCompact(d.deals.pipeline_value)} tone="info" hint="Gross negotiation volume" onClick={() => setActiveTile("pipeline_value")} />
            <Stat label="Payments due (30 days)" value={d.payments.due_next_30_days} hint={formatMoneyCompact(d.payments.due_next_30_days_amount)} tone="warning" onClick={() => setActiveTile("payments_due")} />
            <Stat label="Overdue payment milestones" value={d.payments.overdue_milestones} tone={d.payments.overdue_milestones ? "danger" : "success"} hint={d.payments.overdue_milestones ? "Requires immediate review" : "All payments current"} onClick={() => setActiveTile("overdue_payments")} />
            <Stat label="Documents pending review" value={d.documents.pending_review} tone={d.documents.pending_review > 0 ? "warning" : "neutral"} hint="Legal & technical diligence" onClick={() => setActiveTile("docs_pending")} />
            <Stat label="Documents expiring (30 days)" value={d.documents.expiring_30_days} hint={`${d.documents.expired} already expired`} tone={d.documents.expired ? "danger" : "neutral"} onClick={() => setActiveTile("docs_expiring")} />
            <Stat label="Boundaries awaiting review" value={d.geometry.awaiting_review} hint="GIS geometry approvals" onClick={() => setActiveTile("boundaries_review")} />
            <Stat label="Overdue tasks" value={d.tasks.overdue} tone={d.tasks.overdue ? "danger" : "success"} hint={`${d.tasks.mine_open} open tasks assigned to me`} onClick={() => setActiveTile("overdue_tasks")} />
          </div>
          {prefs.highlightOverdue && <PriorityQueueCard />}
          {d.branch_breakdown && d.branch_breakdown.length > 0 && (
            <Card title="Branch operational overview">
              <Table
                rows={d.branch_breakdown}
                columns={[
                  {
                    key: "branch",
                    header: "Branch",
                    render: (branch) => <strong>{branch.branch_name}</strong>,
                  },
                  {
                    key: "deals",
                    header: "Active Deals",
                    render: (branch) => <span className="badge" style={{ background: "var(--muted-bg)", color: "var(--text)" }}>{branch.active_deals} deals</span>,
                  },
                  {
                    key: "value",
                    header: "Pipeline Value",
                    render: (branch) => <strong>{formatMoneyCompact(branch.pipeline_value)}</strong>,
                  },
                  {
                    key: "properties",
                    header: "Properties Attached",
                    render: (branch) => branch.properties,
                  },
                ]}
              />
            </Card>
          )}
          <div className="grid grid-2">
            <Card title="Active deals by workflow stage" actions={allowed(P.DEAL_READ) ? <Link to="/deals" className="small">Open board →</Link> : undefined}>
              {d.deals.by_stage.length === 0 ? (
                <Empty>No active deals in pipeline.</Empty>
              ) : (
                <div className="stack" style={{ gap: "12px" }}>
                  <div style={{ display: "flex", height: "10px", borderRadius: "999px", overflow: "hidden", background: "var(--muted-bg)", gap: "2px" }}>
                    {d.deals.by_stage.map((s) => (
                      <div
                        key={s.stage}
                        title={`${s.stage}: ${s.count}`}
                        style={{
                          width: `${Math.max(4, Math.round((s.count / Math.max(1, d.deals.active)) * 100))}%`,
                          background: s.color ?? "var(--primary)",
                        }}
                      />
                    ))}
                  </div>
                  {d.deals.by_stage.map((s) => (
                    <div key={s.stage} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
                        <span className="row" style={{ gap: "8px" }}>
                          <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color ?? "#94a3b8", display: "inline-block" }} />
                          <strong>{s.stage}</strong>
                        </span>
                        <span><strong>{s.count}</strong> <span className="muted small">deals</span></span>
                      </div>
                      <div className="progress" style={{ height: "6px" }}>
                        <div style={{ width: `${Math.min(100, Math.round((s.count / Math.max(1, d.deals.active)) * 100))}%`, background: s.color ?? "var(--primary)" }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card title="Land inventory footprint" actions={allowed(P.PROPERTY_READ) ? <Link to="/properties" className="small">Browse parcels →</Link> : undefined}>
              <div className="stack" style={{ gap: "16px" }}>
                <div className="grid grid-3">
                  <Stat label="Total Properties" value={d.properties.total} hint="Parcels in CRM" onClick={() => setActiveTile("total_properties")} />
                  <Stat label="Approved Sites" value={d.inventory.approved} tone="success" hint="Verified inventory" onClick={() => setActiveTile("approved_sites")} />
                  <Stat label="Sites in Review" value={d.inventory.pending_approval} tone={d.inventory.pending_approval > 0 ? "warning" : "neutral"} hint="Awaiting approval" onClick={() => setActiveTile("sites_in_review")} />
                </div>

                {propSummary.data && propSummary.data.items.length > 0 && (() => {
                  const props = propSummary.data.items;
                  const totalSqm = props.reduce((sum, p) => {
                    if (p.area_sqm_derived) return sum + Number(p.area_sqm_derived);
                    const v = Number(p.area_value);
                    if (!v) return sum;
                    if (p.area_unit === "acre") return sum + v * 4046.86;
                    if (p.area_unit === "hectare") return sum + v * 10000;
                    if (p.area_unit === "sqft") return sum + v * 0.092903;
                    if (p.area_unit === "sqyd") return sum + v * 0.836127;
                    if (p.area_unit === "sqm") return sum + v;
                    return sum;
                  }, 0);
                  const totalAcres = (totalSqm / 4046.86).toLocaleString("en-IN", { maximumFractionDigits: 1 });
                  const clearCount = props.filter((p) => p.title_status === "clear").length;
                  const byStatus = Object.entries(
                    props.reduce<Record<string, number>>((acc, p) => {
                      acc[p.status] = (acc[p.status] ?? 0) + 1;
                      return acc;
                    }, {}),
                  ).sort((a, b) => b[1] - a[1]);
                  const byType = Object.entries(
                    props.reduce<Record<string, number>>((acc, p) => {
                      acc[p.land_type] = (acc[p.land_type] ?? 0) + 1;
                      return acc;
                    }, {}),
                  ).sort((a, b) => b[1] - a[1]);

                  return (
                    <>
                      <div className="grid grid-2">
                        <Stat
                          label="Total Registered Area"
                          value={totalSqm > 0 ? `${totalAcres} Acres` : "—"}
                          tone="info"
                          hint={totalSqm > 0 ? `${Math.round(totalSqm).toLocaleString("en-IN")} m² across ${props.length} parcels` : "No area recorded"}
                          onClick={() => setActiveTile("registered_area")}
                        />
                        <Stat
                          label="Clear Title Parcels"
                          value={`${clearCount} of ${props.length}`}
                          tone={clearCount > 0 ? "success" : "neutral"}
                          hint={`${Math.round((clearCount / Math.max(1, props.length)) * 100)}% unencumbered`}
                          onClick={() => setActiveTile("clear_title")}
                        />
                      </div>

                      <div className="stack" style={{ gap: "10px" }}>
                        <div className="small bold muted" style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}>
                          Parcels by status
                        </div>
                        {byStatus.map(([st, cnt]) => {
                          const color = PROPERTY_STATUS_COLORS[st as keyof typeof PROPERTY_STATUS_COLORS] ?? "var(--primary)";
                          return (
                            <div key={st} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
                                <span className="row" style={{ gap: "8px" }}>
                                  <span style={{ width: 10, height: 10, borderRadius: 3, background: color, display: "inline-block" }} />
                                  <strong>{humanize(st)}</strong>
                                </span>
                                <span><strong>{cnt}</strong> <span className="muted small">parcels</span></span>
                              </div>
                              <div className="progress" style={{ height: "6px" }}>
                                <div style={{ width: `${Math.min(100, Math.round((cnt / Math.max(1, props.length)) * 100))}%`, background: color }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="stack" style={{ gap: "8px" }}>
                        <div className="row" style={{ justifyContent: "space-between" }}>
                          <span className="small bold muted" style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}>
                            Land type mix
                          </span>
                          <Link to="/map" className="small">Open GIS Map →</Link>
                        </div>
                        <div className="row" style={{ gap: "6px" }}>
                          {byType.map(([lt, cnt]) => (
                            <Badge key={lt} tone="neutral">
                              {humanize(lt)} · {cnt}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            </Card>
          </div>
        </>
      )}
      <div className="grid grid-2">
        <Card title="My open tasks" actions={<Link to="/tasks">All tasks</Link>}>
          <Table
            rows={myTasks.data?.items}
            empty="No open tasks."
            columns={[
              { key: "t", header: "Task", render: (t) => t.title },
              { key: "p", header: "Priority", render: (t) => <StatusBadge status={t.priority} /> },
              { key: "d", header: "Due", render: (t) => <DateText value={t.due_date} /> },
            ]}
          />
        </Card>
        <Card title="My upcoming site visits" actions={<Link to="/site-visits">All visits</Link>}>
          <Table
            rows={visits.data?.items}
            empty="No upcoming visits."
            columns={[
              { key: "t", header: "Visit", render: (v) => v.title },
              { key: "s", header: "When", render: (v) => <DateText value={v.scheduled_start} time /> },
            ]}
          />
        </Card>
      </div>
      {activeTile && d && (
        <ExecutiveTileModal
          tile={activeTile}
          dash={d}
          propsList={propSummary.data?.items ?? []}
          onClose={() => setActiveTile(null)}
        />
      )}
    </div>
  );
}

const EXEC_TILE_TITLES: Record<string, string> = {
  active_deals: "Active deals",
  pipeline_value: "Pipeline value breakdown",
  payments_due: "Payments due (next 30 days)",
  overdue_payments: "Overdue payment milestones",
  docs_pending: "Documents pending review",
  docs_expiring: "Documents expiring (30 days)",
  boundaries_review: "Boundaries awaiting review",
  overdue_tasks: "Overdue & open tasks",
  total_properties: "Total properties",
  approved_sites: "Approved sites",
  sites_in_review: "Sites in review",
  registered_area: "Total registered area",
  clear_title: "Clear title parcels",
};

function ExecutiveTileModal({
  tile,
  dash,
  propsList,
  onClose,
}: {
  tile: string;
  dash: NonNullable<ReturnType<typeof api.reports.dashboard> extends Promise<infer T> ? T : never>;
  propsList: NonNullable<ReturnType<typeof api.properties.list> extends Promise<{ items: infer P }> ? P : never>;
  onClose: () => void;
}) {
  const deals = useQuery({
    queryKey: ["deals", "dash-tile"],
    queryFn: () => api.deals.list({ limit: 50 }),
    enabled: tile === "active_deals" || tile === "pipeline_value",
  });
  const docs = useQuery({
    queryKey: ["documents", "dash-tile"],
    queryFn: () => api.documents.list({ limit: 100 }),
    enabled: tile === "docs_pending" || tile === "docs_expiring",
  });
  const tasks = useQuery({
    queryKey: ["tasks", "dash-tile"],
    queryFn: () => api.tasks.list({ limit: 100 }),
    enabled: tile === "overdue_tasks",
  });
  const queue = useQuery({
    queryKey: ["priority-queue"],
    queryFn: api.reports.priorityQueue,
    enabled: tile === "payments_due" || tile === "overdue_payments" || tile === "boundaries_review" || tile === "overdue_tasks",
  });

  const activeDeals = (deals.data?.items ?? []).filter((item) => item.status === "open" || item.status === "on_hold");
  const pendingDocs = (docs.data?.items ?? []).filter((doc) => doc.review_status === "pending_review");
  const now = Date.now();
  const in30Days = now + 30 * 86_400_000;
  const expiringDocs = (docs.data?.items ?? []).filter((doc) => {
    if (!doc.expiry_date) return false;
    const t = new Date(doc.expiry_date).getTime();
    return t <= in30Days;
  });
  const paymentQueue = (queue.data?.items ?? []).filter((i) => i.kind === "PAYMENT");
  const geometryQueue = (queue.data?.items ?? []).filter((i) => i.kind === "GEOMETRY");
  const overdueTasks = (tasks.data?.items ?? []).filter((t) => t.status !== "done" && t.status !== "cancelled");

  return (
    <Modal title={EXEC_TILE_TITLES[tile] ?? "Details"} onClose={onClose}>
      <div className="stack" style={{ gap: 14 }}>
        {tile === "active_deals" && (
          <>
            <KV
              items={[
                ["Active deals", dash.deals.active],
                ["Won this month", dash.deals.won_this_month],
              ]}
            />
            {deals.isLoading ? (
              <LoadingState label="Loading deals…" />
            ) : (
              <Table
                rows={activeDeals}
                empty="No active deals."
                columns={[
                  { key: "code", header: "Code", render: (r) => <span className="mono small">{r.code}</span> },
                  { key: "title", header: "Deal", render: (r) => <strong>{r.title}</strong> },
                  { key: "stage", header: "Stage", render: (r) => r.current_stage_name ?? "—" },
                  { key: "priority", header: "Priority", render: (r) => <StatusBadge status={r.priority} /> },
                ]}
              />
            )}
          </>
        )}

        {tile === "pipeline_value" && (
          <>
            <KV
              items={[
                ["Gross pipeline value", formatMoneyCompact(dash.deals.pipeline_value)],
                ["Active deals", dash.deals.active],
              ]}
            />
            <Table
              rows={dash.deals.by_stage}
              empty="No active pipeline stages."
              columns={[
                { key: "stage", header: "Stage", render: (s) => <strong>{s.stage}</strong> },
                { key: "count", header: "Active deals", render: (s) => s.count },
              ]}
            />
          </>
        )}

        {tile === "payments_due" && (
          <>
            <KV
              items={[
                ["Milestones due (30 days)", dash.payments.due_next_30_days],
                ["Total amount due", formatMoneyCompact(dash.payments.due_next_30_days_amount)],
                ["Overdue milestones", dash.payments.overdue_milestones],
              ]}
            />
            {paymentQueue.length > 0 && (
              <Table
                rows={paymentQueue}
                columns={[
                  { key: "title", header: "Milestone", render: (i) => <strong>{i.title}</strong> },
                  { key: "sub", header: "Details", render: (i) => i.subtitle },
                  { key: "who", header: "Assignee", render: (i) => i.assignee ?? "—" },
                ]}
              />
            )}
          </>
        )}

        {tile === "overdue_payments" && (
          queue.isLoading ? (
            <LoadingState label="Loading overdue milestones…" />
          ) : (
            <Table
              rows={paymentQueue}
              empty="No overdue payment milestones."
              columns={[
                { key: "title", header: "Milestone", render: (i) => <strong>{i.title}</strong> },
                { key: "sub", header: "Details", render: (i) => i.subtitle },
                { key: "who", header: "Assignee", render: (i) => i.assignee ?? "—" },
                { key: "badge", header: "Status", render: (i) => <Badge tone="danger">{i.badge}</Badge> },
              ]}
            />
          )
        )}

        {tile === "docs_pending" && (
          docs.isLoading ? (
            <LoadingState label="Loading documents…" />
          ) : (
            <Table
              rows={pendingDocs}
              empty="No documents pending review."
              columns={[
                { key: "title", header: "Document", render: (doc) => <strong>{doc.title ?? doc.class_name}</strong> },
                { key: "cat", header: "Category", render: (doc) => humanize(doc.category) },
                { key: "status", header: "Review", render: (doc) => <StatusBadge status={doc.review_status} /> },
              ]}
            />
          )
        )}

        {tile === "docs_expiring" && (
          docs.isLoading ? (
            <LoadingState label="Loading documents…" />
          ) : (
            <>
              <KV
                items={[
                  ["Expiring in 30 days", dash.documents.expiring_30_days],
                  ["Already expired", dash.documents.expired],
                ]}
              />
              <Table
                rows={expiringDocs}
                empty="No expiring or expired documents."
                columns={[
                  { key: "title", header: "Document", render: (doc) => <strong>{doc.title ?? doc.class_name}</strong> },
                  { key: "exp", header: "Expiry", render: (doc) => <DateText value={doc.expiry_date} /> },
                  { key: "status", header: "Review", render: (doc) => <StatusBadge status={doc.review_status} /> },
                ]}
              />
            </>
          )
        )}

        {tile === "boundaries_review" && (
          <>
            <KV items={[["Boundaries awaiting review", dash.geometry.awaiting_review]]} />
            {queue.isLoading ? (
              <LoadingState label="Loading boundary drafts…" />
            ) : (
              <Table
                rows={geometryQueue}
                empty="No boundary drafts awaiting review."
                columns={[
                  { key: "title", header: "Parcel", render: (i) => <strong>{i.title}</strong> },
                  { key: "sub", header: "Details", render: (i) => i.subtitle },
                  { key: "badge", header: "Status", render: (i) => <Badge tone="warning">{i.badge}</Badge> },
                ]}
              />
            )}
          </>
        )}

        {tile === "overdue_tasks" && (
          <>
            <KV
              items={[
                ["Overdue tasks", dash.tasks.overdue],
                ["Open tasks assigned to me", dash.tasks.mine_open],
              ]}
            />
            {tasks.isLoading ? (
              <LoadingState label="Loading tasks…" />
            ) : (
              <Table
                rows={overdueTasks}
                empty="No open or overdue tasks."
                columns={[
                  { key: "title", header: "Task", render: (t) => <strong>{t.title}</strong> },
                  { key: "priority", header: "Priority", render: (t) => <StatusBadge status={t.priority} /> },
                  { key: "due", header: "Due", render: (t) => <DateText value={t.due_date} /> },
                ]}
              />
            )}
          </>
        )}

        {(tile === "total_properties" || tile === "registered_area" || tile === "clear_title") && (
          <Table
            rows={tile === "clear_title" ? propsList.filter((p) => p.title_status === "clear") : propsList}
            empty="No matching properties."
            columns={[
              { key: "code", header: "Code", render: (p) => <span className="mono small">{p.code}</span> },
              { key: "name", header: "Property", render: (p) => <strong>{p.name}</strong> },
              { key: "type", header: "Type", render: (p) => humanize(p.land_type) },
              { key: "area", header: "Area", render: (p) => p.area_value ? `${p.area_value} ${p.area_unit ?? ""}` : "—" },
              { key: "title", header: "Title", render: (p) => <StatusBadge status={p.title_status} /> },
            ]}
          />
        )}

        {(tile === "approved_sites" || tile === "sites_in_review") && (
          <KV
            items={[
              ["Approved sites", dash.inventory.approved],
              ["Sites awaiting approval", dash.inventory.pending_approval],
              ["Total properties in CRM", dash.properties.total],
            ]}
          />
        )}

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </Modal>
  );
}
