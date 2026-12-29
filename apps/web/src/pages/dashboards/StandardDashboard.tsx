import { addMoney, formatMoneyCompact, humanize, P, PROPERTY_STATUS_COLORS, type Dashboard, type SalesDemandNote, type SalesLead, type SalesProject, type SalesReceipt, type SalesUnit, type SiteVisit, type Task } from "@landcrm/domain";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge, Button, Card, DateText, Empty, KV, LoadingState, Modal, PageHeader, Stat, StatusBadge, Table } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan } from "../../lib/auth";
import { PriorityQueueCard } from "./PriorityQueueCard";

export function StandardDashboard({ dash, propSummary, myTasks, visits, highlightOverdue }: { dash: UseQueryResult<Dashboard>; propSummary: UseQueryResult<{ items: any[] }>; myTasks: UseQueryResult<{ items: Task[] }>; visits: UseQueryResult<{ items: SiteVisit[] }>; highlightOverdue: boolean }) {
  const allowed = useCan();
  const [activeTile, setActiveTile] = useState<string | null>(null);
  const prefs = { highlightOverdue };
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
