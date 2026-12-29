import { formatMoney, formatMoneyCompact, P, PRIORITIES } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useUsers } from "../../components/TasksPanel";
import { Badge, Button, Card, DateText, Empty, Field, Input, Modal, PageHeader, Select, Stat, StatusBadge, Table, Tabs, TextArea, useAction } from "../../components/ui";
import { api } from "../../lib/api";
import { useCan, useCapabilities, useMe } from "../../lib/auth";
import { loadUserPrefs } from "../../lib/prefs";

const DEAL_STATUSES = ["open", "on_hold", "won", "lost", "cancelled"] as const;

export function DealsPage() {
  const me = useMe();
  const [view, setView] = useState<"pipeline" | "list">(() => loadUserPrefs(me.id).defaultDealsView);
  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Land acquisition deals"
        subtitle="Track parcel negotiations, stage SLAs, due diligence, and deal progression across company workflows."
        actions={<Tabs value={view} onChange={setView} tabs={[{ key: "pipeline", label: "Pipeline board" }, { key: "list", label: "Deal list" }]} />}
      />
      {view === "pipeline" ? <Pipeline /> : <DealList />}
    </div>
  );
}

function Pipeline() {
  const navigate = useNavigate();
  const allowed = useCan();
  const me = useMe();
  const caps = useCapabilities();
  const isSalesperson = caps.salesSurface === "inventory";
  const isBroker = caps.dashboardKind === "broker";
  const users = useUsers();
  const branchSalespeople = useQuery({
    queryKey: ["branch-salespeople", me.branch_id],
    queryFn: () => api.branches.salespeople(me.branch_id!),
    enabled: isBroker && !!me.branch_id,
  });

  const [activationId, setActivationId] = useState("");
  const [assignee, setAssignee] = useState(isSalesperson ? me.id : "");
  const [search, setSearch] = useState("");
  const [focusFilter, setFocusFilter] = useState<"all" | "stuck" | "high">("all");
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{ dealId: string; key: string; label: string; isBack: boolean } | null>(null);
  const [moveReason, setMoveReason] = useState("");
  const activations = useQuery({ queryKey: ["workflow-activations"], queryFn: api.workflows.activations });
  const templates = useQuery({ queryKey: ["workflow-templates"], queryFn: api.workflows.templates });
  const effectiveAssignee = isSalesperson ? me.id : assignee;
  const pipeline = useQuery({
    queryKey: ["pipeline", activationId, effectiveAssignee],
    queryFn: () => api.reports.pipeline({
      activation_id: activationId || undefined,
      assignee_id: effectiveAssignee || undefined,
    }),
  });
  const [dragging, setDragging] = useState<{ dealId: string; fromIndex: number } | null>(null);
  const move = useAction(
    ({ dealId, key, reason }: { dealId: string; key: string; reason?: string }) => api.deals.transition(dealId, { target_stage_key: key, reason }),
    { invalidate: [["pipeline"], ["deals"], ["dashboard"]], success: "Deal moved" },
  );

  function drop(toIndex: number, key: string, stageName: string) {
    setDragOverKey(null);
    if (!dragging || dragging.fromIndex === toIndex) return;
    if (toIndex < dragging.fromIndex || toIndex > dragging.fromIndex + 1) {
      setMoveReason("");
      setPendingMove({ dealId: dragging.dealId, key, label: stageName, isBack: toIndex < dragging.fromIndex });
      setDragging(null);
      return;
    }
    move.mutate({ dealId: dragging.dealId, key });
    setDragging(null);
  }

  function submitPendingMove(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingMove || moveReason.trim().length < 3) return;
    move.mutate({ dealId: pendingMove.dealId, key: pendingMove.key, reason: moveReason.trim() });
    setPendingMove(null);
    setMoveReason("");
  }

  const data = pipeline.data;
  const tName = (id: string) => templates.data?.find((t) => t.id === id)?.name ?? "Workflow";

  const allDeals = (data?.stages ?? []).flatMap((s) => s.deals);
  const stuckDeals = allDeals.filter((d) => d.is_stuck);
  const [tileModal, setTileModal] = useState<"active" | "value" | "sla" | "priority" | null>(null);
  const highPriorityDeals = allDeals.filter((d) => d.priority === "high");
  const qLower = search.trim().toLowerCase();

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Active Deals"
          value={data?.totals.deals ?? 0}
          tone="neutral"
          hint={`${data?.stages?.length ?? 0} active stages in pipeline`}
          onClick={() => setTileModal("active")}
        />
        <Stat
          label="Pipeline Value"
          value={formatMoneyCompact(String(data?.totals.value ?? 0))}
          tone="info"
          hint="Total negotiation value"
          onClick={() => setTileModal("value")}
        />
        <Stat
          label="SLA Compliance"
          value={stuckDeals.length === 0 ? "100%" : `${stuckDeals.length} Stuck`}
          tone={stuckDeals.length > 0 ? "danger" : "success"}
          hint={stuckDeals.length > 0 ? `${stuckDeals.length} deals exceeded stage SLA` : "All deals on track"}
          onClick={() => setTileModal("sla")}
        />
        <Stat
          label="High Priority"
          value={highPriorityDeals.length}
          tone={highPriorityDeals.length > 0 ? "warning" : "neutral"}
          hint="Flagged for executive attention"
          onClick={() => setTileModal("priority")}
        />
      </div>

      {/* 2. Pipeline Controls Bar */}
      <div className="filter-toolbar">
        <div style={{ flex: "1 1 220px", minWidth: "180px" }}>
          <Input
            placeholder="Filter deals by title, code, or parcel…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ flex: "0 1 220px", minWidth: "180px" }}>
          <Select
            value={activationId}
            onChange={(e) => setActivationId(e.target.value)}
            placeholder="Default workflow"
            options={(activations.data ?? []).filter((a) => a.is_active).map((a) => ({
              value: a.id,
              label: `${tName(a.template_version.template_id)} v${a.template_version.version}`,
            }))}
          />
        </div>
        {!isSalesperson && isBroker && (
          <div style={{ flex: "0 1 200px", minWidth: "170px" }}>
            <Select
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              placeholder="All branch salespeople"
              options={(branchSalespeople.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? u.id }))}
            />
          </div>
        )}
        {!isSalesperson && !isBroker && (
          <div style={{ flex: "0 1 190px", minWidth: "160px" }}>
            <Select
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              placeholder="All assignees"
              options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? u.id }))}
            />
          </div>
        )}
        <div className="row" style={{ gap: "4px", marginLeft: "auto" }}>
          <Button size="sm" variant={focusFilter === "all" ? "primary" : "default"} onClick={() => setFocusFilter("all")}>
            All ({allDeals.length})
          </Button>
          <Button size="sm" variant={focusFilter === "stuck" ? "primary" : "default"} onClick={() => setFocusFilter("stuck")}>
            SLA breached ({stuckDeals.length})
          </Button>
          <Button size="sm" variant={focusFilter === "high" ? "primary" : "default"} onClick={() => setFocusFilter("high")}>
            High priority ({highPriorityDeals.length})
          </Button>
        </div>
      </div>

      {data && data.stages.length === 0 && (
        <Card>
          <Empty>No workflow is activated yet. An administrator can activate one under Administration → Workflows.</Empty>
        </Card>
      )}

      {/* 3. Modern Kanban Board */}
      <div className="kanban">
        {data?.stages.map((s, idx) => {
          const visibleDeals = s.deals.filter((d) => {
            if (focusFilter === "stuck" && !d.is_stuck) return false;
            if (focusFilter === "high" && d.priority !== "high") return false;
            if (qLower && !`${d.title} ${d.code} ${d.property_name}`.toLowerCase().includes(qLower)) return false;
            return true;
          });
          const isOver = dragOverKey === s.key;
          return (
            <div
              key={s.key}
              className={`kanban-col ${isOver ? "kanban-col-dragover" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverKey !== s.key) setDragOverKey(s.key);
              }}
              onDragLeave={() => {
                if (dragOverKey === s.key) setDragOverKey(null);
              }}
              onDrop={() => drop(idx, s.key, s.name)}
            >
              <div
                className="kanban-col-head-wrap"
                style={{ borderTop: `3px solid ${s.color ?? "#94a3b8"}`, borderRadius: "4px 4px 0 0" }}
              >
                <div className="kanban-col-title-row">
                  <strong style={{ fontSize: "13px" }}>{s.name}</strong>
                  <span className="kanban-count-pill">{visibleDeals.length}</span>
                </div>
                <div className="kanban-col-meta">
                  <span className="mono">{formatMoneyCompact(s.value)}</span>
                  {s.sla_days !== null && <span>SLA {s.sla_days}d</span>}
                </div>
              </div>

              {visibleDeals.length === 0 ? (
                <div className="kanban-empty">
                  {s.deals.length === 0 ? "Drop a deal here" : "No matching deals"}
                </div>
              ) : (
                visibleDeals.map((d) => (
                  <div
                    key={d.deal_id}
                    className={`kanban-card ${d.is_stuck ? "stuck" : ""}`}
                    draggable={allowed(P.DEAL_STAGE_MOVE)}
                    onDragStart={() => setDragging({ dealId: d.deal_id, fromIndex: idx })}
                    onDragEnd={() => {
                      setDragging(null);
                      setDragOverKey(null);
                    }}
                    onClick={() => navigate(`/deals/${d.deal_id}`)}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "6px" }}>
                      <strong style={{ fontSize: "13px", lineHeight: "1.35" }}>{d.title}</strong>
                      <StatusBadge status={d.priority} />
                    </div>
                    <div className="muted small">
                      <span className="mono">{d.code}</span> · {d.property_name}
                    </div>
                    {d.amount && (
                      <div className="kanban-card-value">
                        {formatMoneyCompact(d.amount, d.currency)}
                      </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "2px", paddingTop: "6px", borderTop: "1px dashed var(--border)", fontSize: "11.5px" }}>
                      <span className={d.is_stuck ? "error-text" : "muted"}>
                        {d.days_in_stage}d in stage{d.is_stuck && s.sla_days !== null ? ` / ${s.sla_days}d` : ""}
                      </span>
                      {d.is_stuck && (
                        <Badge tone="danger">SLA breached</Badge>
                      )}
                    </div>
                    {d.next_action && (
                      <div className="kanban-next-box">
                        <strong>Next:</strong> {d.next_action}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>

      {pendingMove && (
        <Modal title={pendingMove.isBack ? `Move deal back to ${pendingMove.label}` : `Skip ahead to ${pendingMove.label}`} onClose={() => setPendingMove(null)}>
          <form className="stack" onSubmit={submitPendingMove}>
            <Field label="Audit reason (required, min 3 characters)">
              <TextArea
                autoFocus
                required
                minLength={3}
                placeholder={pendingMove.isBack ? "Why is this deal moving backward?" : "Why are intermediate stages being skipped?"}
                value={moveReason}
                onChange={(e) => setMoveReason(e.target.value)}
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button type="button" onClick={() => setPendingMove(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={moveReason.trim().length < 3 || move.isPending}>
                Confirm move
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "active"
              ? "Active pipeline deals"
              : tileModal === "value"
                ? "Pipeline value by stage"
                : tileModal === "sla"
                  ? "SLA breached / stuck deals"
                  : "High priority deals"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {tileModal === "value" ? (
              <Table
                rows={data?.stages ?? []}
                empty="No stages in pipeline."
                columns={[
                  { key: "s", header: "Stage", render: (s) => <strong>{s.name}</strong> },
                  { key: "c", header: "Deals", render: (s) => s.deals.length },
                  { key: "v", header: "Stage value", render: (s) => formatMoneyCompact(String(s.value)) },
                ]}
              />
            ) : (
              <Table
                rows={
                  tileModal === "active"
                    ? allDeals
                    : tileModal === "sla"
                      ? stuckDeals
                      : highPriorityDeals
                }
                empty="No matching deals."
                columns={[
                  { key: "code", header: "Code", render: (d) => <span className="mono small">{d.code}</span> },
                  { key: "title", header: "Deal", render: (d) => <strong>{d.title}</strong> },
                  { key: "priority", header: "Priority", render: (d) => <StatusBadge status={d.priority} /> },
                  { key: "days", header: "Days in stage", render: (d) => d.days_in_stage ?? "—" },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function DealList() {
  const navigate = useNavigate();
  const me = useMe();
  const caps = useCapabilities();
  const isSalesperson = caps.salesSurface === "inventory";
  const isBroker = caps.dashboardKind === "broker";
  const users = useUsers();
  const [f, setF] = useState({ q: "", status: "open", priority: "", assignee: "" });
  const branchSalespeople = useQuery({
    queryKey: ["branch-salespeople", me.branch_id],
    queryFn: () => api.branches.salespeople(me.branch_id!),
    enabled: isBroker && !!me.branch_id,
  });
  const effectiveAssignee = isSalesperson ? me.id : f.assignee;
  const query = {
    q: f.q,
    status: f.status ? [f.status] : undefined,
    priority: f.priority,
    assignee_id: effectiveAssignee || undefined,
    limit: 200,
  };
  const deals = useQuery({ queryKey: ["deals", "list", query], queryFn: () => api.deals.list(query) });

  const dealItems = deals.data?.items ?? [];

  return (
    <Card>
      <div className="stack" style={{ gap: "14px" }}>
        {/* Filter Toolbar */}
        <div className="filter-toolbar">
          <div style={{ flex: "1 1 260px", minWidth: "200px" }}>
            <Input
              placeholder="Search deal title, code, property name…"
              value={f.q}
              onChange={(e) => setF({ ...f, q: e.target.value })}
            />
          </div>
          <div className="row" style={{ gap: "4px" }}>
            {(["all", "open", "won", "on_hold", "lost"] as const).map((st) => (
              <Button
                key={st}
                size="sm"
                variant={(st === "all" ? !f.status : f.status === st) ? "primary" : "default"}
                onClick={() => setF({ ...f, status: st === "all" ? "" : st })}
              >
                {st === "all" ? "All Statuses" : st.charAt(0).toUpperCase() + st.slice(1).replace(/_/g, " ")}
              </Button>
            ))}
          </div>
          <div style={{ flex: "0 1 160px", minWidth: "140px" }}>
            <Select
              value={f.priority}
              onChange={(e) => setF({ ...f, priority: e.target.value })}
              options={PRIORITIES}
              placeholder="Any priority"
            />
          </div>
          {!isSalesperson && isBroker && (
            <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
              <Select
                value={f.assignee}
                onChange={(e) => setF({ ...f, assignee: e.target.value })}
                placeholder="All branch salespeople"
                options={(branchSalespeople.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? u.id }))}
              />
            </div>
          )}
          {!isSalesperson && !isBroker && (
            <div style={{ flex: "0 1 180px", minWidth: "160px" }}>
              <Select
                value={f.assignee}
                onChange={(e) => setF({ ...f, assignee: e.target.value })}
                placeholder="All assignees"
                options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? u.id }))}
              />
            </div>
          )}
        </div>

        <Table
          rows={dealItems}
          onRowClick={(d) => navigate(`/deals/${d.id}`)}
          empty="No deals match the specified filters."
          columns={[
            {
              key: "c",
              header: "Deal Code",
              render: (d) => <span className="mono badge" style={{ background: "var(--muted-bg)" }}>{d.code}</span>,
            },
            {
              key: "t",
              header: "Deal & Property",
              render: (d) => (
                <div>
                  <strong style={{ display: "block" }}>{d.title}</strong>
                  <span className="muted small">
                    <span className="mono">{d.property_code}</span> · {d.property_name}
                  </span>
                </div>
              ),
            },
            {
              key: "s",
              header: "Stage",
              render: (d) => <span>{d.current_stage_name ?? "—"}</span>,
            },
            {
              key: "st",
              header: "Status",
              render: (d) => (
                <span>
                  <StatusBadge status={d.status} /> {d.active_override_reason && <Badge tone="warning">override</Badge>}
                </span>
              ),
            },
            {
              key: "p",
              header: "Priority",
              render: (d) => <StatusBadge status={d.priority} />,
            },
            {
              key: "v",
              header: "Negotiated Value",
              align: "right",
              render: (d) => <strong>{formatMoney(d.negotiated_price ?? d.expected_price ?? d.asking_price, d.currency)}</strong>,
            },
            {
              key: "n",
              header: "Next Milestone Action",
              render: (d) => d.next_action ?? "—",
            },
          ]}
        />
      </div>
    </Card>
  );
}
