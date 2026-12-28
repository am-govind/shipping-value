import { formatDerived, LAND_TYPES, P, PROPERTY_STATUSES, TITLE_STATUSES } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Stat, StatusBadge, Table, TextArea, useAction } from "../../components/ui";
import { api } from "../../lib/api";
import { Can, useCan } from "../../lib/auth";
import { PropertyForm } from "./PropertyForm";

const PAGE = 50;

export function PropertiesPage() {
  const navigate = useNavigate();
  const allowed = useCan();
  const [f, setF] = useState({ q: "", status: "", land_type: "", title_status: "", assigned_to_me: false, deletion_status: "", min_area_sqm: "", max_area_sqm: "" });
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [tileModal, setTileModal] = useState<"all" | "clear" | "area" | "pipeline" | null>(null);
  const query = {
    q: f.q,
    status: f.status ? [f.status] : undefined,
    land_type: f.land_type ? [f.land_type] : undefined,
    title_status: f.title_status,
    assigned_to_me: f.assigned_to_me || undefined,
    deletion_status: f.deletion_status || undefined,
    min_area_sqm: f.min_area_sqm,
    max_area_sqm: f.max_area_sqm,
    limit: PAGE,
    offset,
  };
  const list = useQuery({ queryKey: ["properties", query], queryFn: () => api.properties.list(query) });
  const pendingRemovals = useQuery({
    queryKey: ["properties", "removal-pending"],
    queryFn: () => api.properties.list({ deletion_status: "pending", limit: 20 }),
  });
  const upd = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setOffset(0);
    setF({ ...f, [k]: e.target.value });
  };
  const total = list.data?.total ?? 0;
  const items = list.data?.items ?? [];

  const clearTitleCount = items.filter((p) => p.title_status === "clear").length;
  const totalAreaSqm = items.reduce((sum, p) => {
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
  const totalAcres = (totalAreaSqm / 4046.86).toLocaleString("en-IN", { maximumFractionDigits: 1 });
  const inPipelineCount = items.filter((p) => p.status === "in_pipeline").length;
  const hasFilters = !!(f.q || f.status || f.land_type || f.title_status || f.assigned_to_me || f.deletion_status);
  const removalItems = pendingRemovals.data?.items ?? [];
  const removalTotal = pendingRemovals.data?.total ?? 0;

  const isRemovalPending = (s?: string | null) => s === "pending_broker" || s === "pending_admin";
  const invAll = [["properties"], ["map-pins"], ["priority-queue"]];
  const requestDeletion = useAction(
    () => api.properties.requestDeletion(deleteTargetId!, deleteReason.trim()),
    {
      invalidate: invAll,
      success: allowed(P.PROPERTY_DELETE_REVIEW)
        ? "Removal request submitted for Tenant Admin final approval"
        : "Removal request submitted for Broker / Branch Manager review",
      onSuccess: () => {
        setDeleteTargetId(null);
        setDeleteReason("");
      },
    },
  );
  const escalateDeletion = useAction(
    (id: string) => api.properties.escalateDeletion(id),
    { invalidate: invAll, success: "Escalated to Tenant Admin for final approval" },
  );
  const approveDeletion = useAction(
    (id: string) => api.properties.approveDeletion(id),
    { invalidate: invAll, success: "Property removed" },
  );

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="Land property inventory"
        subtitle="Explore parcel registry, survey & khasra numbers, title verification, and geographic boundary footprints."
        actions={
          <div className="row">
            <Button onClick={() => navigate("/map")}>GIS Map</Button>
            <Can p={P.PROPERTY_DELETE_REQUEST}>
              <Button
                variant="danger"
                disabled={items.length === 0}
                onClick={() => {
                  const first = items.find((p) => !isRemovalPending(p.deletion_status));
                  setDeleteTargetId(first?.id ?? items[0]?.id ?? "");
                  setDeleteReason("");
                }}
              >
                Delete property
              </Button>
            </Can>
            <Can p={P.PROPERTY_WRITE}>
              <Button variant="primary" onClick={() => setCreating(true)}>
                + New property
              </Button>
            </Can>
          </div>
        }
      />

      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Total Properties"
          value={total}
          tone="neutral"
          hint="Registered land parcels"
          onClick={() => setTileModal("all")}
        />
        <Stat
          label="Clear Title Ratio"
          value={items.length > 0 ? `${clearTitleCount} of ${items.length}` : "—"}
          tone="success"
          hint={`${items.length > 0 ? Math.round((clearTitleCount / items.length) * 100) : 0}% unencumbered titles`}
          onClick={() => setTileModal("clear")}
        />
        <Stat
          label="Total Area"
          value={totalAreaSqm > 0 ? `${totalAcres} Acres` : "—"}
          tone="info"
          hint={totalAreaSqm > 0 ? `${Math.round(totalAreaSqm).toLocaleString("en-IN")} m² footprint` : "Calculated from parcel bounds"}
          onClick={() => setTileModal("area")}
        />
        <Stat
          label="In Pipeline"
          value={inPipelineCount}
          tone={inPipelineCount > 0 ? "info" : "neutral"}
          hint="Under active deal negotiation"
          onClick={() => setTileModal("pipeline")}
        />
      </div>

      {/* Pending Removal Approvals on Top */}
      {removalTotal > 0 && (
        <Card
          title={
            <span className="row" style={{ gap: 8 }}>
              <span>Removal requests awaiting approval</span>
              <Badge tone="warning">{removalTotal}</Badge>
            </span>
          }
          actions={
            <Button
              size="sm"
              variant={f.deletion_status === "pending" ? "primary" : "default"}
              onClick={() => {
                setOffset(0);
                setF({ ...f, status: "", deletion_status: f.deletion_status === "pending" ? "" : "pending" });
              }}
            >
              {f.deletion_status === "pending" ? "Show all properties" : "Filter table"}
            </Button>
          }
        >
          <div className="pq-list">
            {removalItems.map((p) => {
              const isBrokerStage = p.deletion_status === "pending_broker";
              const isAdminStage = p.deletion_status === "pending_admin";
              return (
                <div
                  key={p.id}
                  className="pq-row"
                  style={{ borderLeftColor: isAdminStage ? "#dc2626" : "#f59e0b", cursor: "pointer" }}
                  onClick={() => navigate(`/properties/${p.id}`)}
                >
                  <div className="pq-row-main">
                    <div className="pq-row-top">
                      <span className="pq-kind mono">{p.code}</span>
                      <span className="pq-title">{p.name}</span>
                      {isBrokerStage && <Badge tone="warning">Broker review pending</Badge>}
                      {isAdminStage && <Badge tone="danger">Tenant admin approval pending</Badge>}
                    </div>
                    <div className="pq-sub">
                      {p.deletion_reason
                        ? `Reason: ${p.deletion_reason}`
                        : isBrokerStage
                          ? "Awaiting Broker / Branch Manager review"
                          : "Awaiting Tenant Admin final decision"}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 8, alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
                    {isBrokerStage && allowed(P.PROPERTY_DELETE_REVIEW) && (
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={escalateDeletion.isPending}
                        onClick={() => escalateDeletion.mutate(p.id)}
                      >
                        Escalate to Admin
                      </Button>
                    )}
                    {isAdminStage && allowed(P.PROPERTY_DELETE_APPROVE) && (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={approveDeletion.isPending}
                        onClick={() => approveDeletion.mutate(p.id)}
                      >
                        Final approve
                      </Button>
                    )}
                    <button type="button" className="pq-arrow" style={{ background: "none", border: 0, cursor: "pointer" }} onClick={() => navigate(`/properties/${p.id}`)}>
                      Review →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* 2. Properties Workspace Card */}
      <Card
        title={`Property records (${total})`}
        actions={
          hasFilters ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOffset(0);
                setF({ q: "", status: "", land_type: "", title_status: "", assigned_to_me: false, deletion_status: "", min_area_sqm: "", max_area_sqm: "" });
              }}
            >
              Reset filters
            </Button>
          ) : undefined
        }
      >
        <div className="stack" style={{ gap: "14px" }}>
          {/* Filter Toolbar */}
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 240px", minWidth: "200px" }}>
              <Input
                placeholder="Search name, code, survey / khasra no., village…"
                value={f.q}
                onChange={upd("q")}
              />
            </div>
            <div style={{ flex: "0 1 160px", minWidth: "140px" }}>
              <Select
                value={f.land_type}
                onChange={upd("land_type")}
                options={LAND_TYPES}
                placeholder="Any land type"
              />
            </div>
            <div style={{ flex: "0 1 160px", minWidth: "140px" }}>
              <Select
                value={f.title_status}
                onChange={upd("title_status")}
                options={TITLE_STATUSES}
                placeholder="Any title status"
              />
            </div>
            <div className="row" style={{ gap: "4px", flexWrap: "wrap" }}>
              {(["all", "prospect", "in_pipeline", "acquired", "dropped"] as const).map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={(st === "all" ? !f.status && !f.deletion_status : f.status === st && !f.deletion_status) ? "primary" : "default"}
                  onClick={() => {
                    setOffset(0);
                    setF({ ...f, status: st === "all" ? "" : st, deletion_status: "" });
                  }}
                >
                  {st === "all" ? "All" : st === "in_pipeline" ? "In pipeline" : st.charAt(0).toUpperCase() + st.slice(1)}
                </Button>
              ))}
              <Button
                size="sm"
                variant={f.deletion_status === "pending" ? "primary" : "default"}
                onClick={() => {
                  setOffset(0);
                  setF({ ...f, status: "", deletion_status: f.deletion_status === "pending" ? "" : "pending" });
                }}
              >
                Removal pending{removalTotal > 0 ? ` (${removalTotal})` : ""}
              </Button>
            </div>
            <label className="row small" style={{ marginLeft: "auto", cursor: "pointer", userSelect: "none" }}>
              <input
                type="checkbox"
                checked={f.assigned_to_me}
                onChange={(e) => {
                  setOffset(0);
                  setF({ ...f, assigned_to_me: e.target.checked });
                }}
              />
              Assigned to me
            </label>
          </div>

          <Table
            rows={list.isLoading ? undefined : items}
            onRowClick={(p) => navigate(`/properties/${p.id}`)}
            empty="No properties match your filter criteria."
            columns={[
              {
                key: "code",
                header: "Code",
                render: (p) => <span className="mono small bold" style={{ whiteSpace: "nowrap", color: "var(--text-secondary)" }}>{p.code}</span>,
              },
              {
                key: "name",
                header: "Property & Location",
                render: (p) => (
                  <div>
                    <div className="row" style={{ gap: 6 }}>
                      <strong>{p.name}</strong>
                      {p.deletion_status === "pending_broker" && <Badge tone="warning">Broker review pending</Badge>}
                      {p.deletion_status === "pending_admin" && <Badge tone="danger">Tenant admin approval pending</Badge>}
                    </div>
                    <span className="muted small">
                      {[p.address, p.pincode].filter(Boolean).join(" · ") || "Address unassigned"}
                    </span>
                  </div>
                ),
              },
              {
                key: "survey",
                header: "Survey / Khasra",
                render: (p) =>
                  p.survey_number || p.khasra_number ? (
                    <div className="mono small" style={{ whiteSpace: "nowrap" }}>
                      <div>{p.survey_number || "—"}</div>
                      {p.khasra_number && <div className="muted">Khasra {p.khasra_number}</div>}
                    </div>
                  ) : (
                    <span className="muted">—</span>
                  ),
              },
              {
                key: "type",
                header: "Land Type",
                render: (p) => <span style={{ textTransform: "capitalize" }}>{p.land_type.replace(/_/g, " ")}</span>,
              },
              {
                key: "area",
                header: "Area & Dimensions",
                render: (p) =>
                  p.area_value ? (
                    <div>
                      <strong>
                        {Number(p.area_value).toLocaleString("en-IN", { maximumFractionDigits: 2 })} {p.area_unit}
                      </strong>
                      {p.area_sqm_derived && p.area_unit !== "sqm" && (
                        <div className="muted small">{formatDerived(p.area_sqm_derived)}</div>
                      )}
                    </div>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "title",
                header: "Title Status",
                render: (p) => <StatusBadge status={p.title_status} />,
              },
              {
                key: "status",
                header: "Pipeline Status",
                render: (p) => <StatusBadge status={p.status} />,
              },
              {
                key: "actions",
                header: "",
                render: (p) => (
                  <div className="row" style={{ gap: 6, justifyContent: "flex-end" }} onClick={(e) => e.stopPropagation()}>
                    {p.deletion_status === "pending_broker" && allowed(P.PROPERTY_DELETE_REVIEW) ? (
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={escalateDeletion.isPending}
                        onClick={() => escalateDeletion.mutate(p.id)}
                      >
                        Escalate to Admin
                      </Button>
                    ) : p.deletion_status === "pending_admin" && allowed(P.PROPERTY_DELETE_APPROVE) ? (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={approveDeletion.isPending}
                        onClick={() => approveDeletion.mutate(p.id)}
                      >
                        Final approve
                      </Button>
                    ) : !isRemovalPending(p.deletion_status) && allowed(P.PROPERTY_DELETE_REQUEST) ? (
                      <Button
                        size="sm"
                        style={{
                          border: "1px solid #dc2626",
                          color: "#dc2626",
                          background: "transparent",
                        }}
                        onClick={() => {
                          setDeleteTargetId(p.id);
                          setDeleteReason("");
                        }}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                ),
              },
            ]}
          />

          {total > PAGE && (
            <div className="row" style={{ marginTop: 8, justifyContent: "space-between", alignItems: "center" }}>
              <span className="small muted">
                Showing {offset + 1}–{Math.min(offset + PAGE, total)} of {total} properties
              </span>
              <div className="row" style={{ gap: "6px" }}>
                <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                  Previous
                </Button>
                <Button size="sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      {creating && <PropertyForm onClose={() => setCreating(false)} onSaved={(p) => navigate(`/properties/${p.id}`)} />}

      {deleteTargetId !== null && (
        <Modal title="Request property removal" onClose={() => setDeleteTargetId(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              requestDeletion.mutate(undefined);
            }}
          >
            <div className="small muted">
              {allowed(P.PROPERTY_DELETE_REVIEW)
                ? "Your removal request will go directly to the Tenant Admin for final approval. Active deals on the property must be closed or dropped first."
                : "Your removal request will be reviewed by a Broker / Branch Manager and then escalated to the Tenant Admin for final approval. Active deals on the property must be closed or dropped first."}
            </div>
            <Field label="Property">
              <Select
                value={deleteTargetId}
                onChange={(e) => setDeleteTargetId(e.target.value)}
                options={items
                  .filter((p) => !isRemovalPending(p.deletion_status))
                  .map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
              />
            </Field>
            <Field label="Reason for removal">
              <TextArea
                required
                minLength={3}
                placeholder="Explain why this property should be removed (e.g. duplicate entry, owner withdrew, wrong parcel)…"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <Button type="button" onClick={() => setDeleteTargetId(null)}>Cancel</Button>
              <Button variant="danger" disabled={!deleteTargetId || deleteReason.trim().length < 3 || requestDeletion.isPending}>
                {requestDeletion.isPending ? "Submitting…" : "Submit removal request"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All properties"
              : tileModal === "clear"
                ? "Clear title properties"
                : tileModal === "area"
                  ? "Property area footprint"
                  : "Properties in active pipeline"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "clear"
                  ? items.filter((p) => p.title_status === "clear")
                  : tileModal === "pipeline"
                    ? items.filter((p) => p.status === "in_pipeline" || p.status === "under_negotiation")
                    : items
              }
              empty="No matching properties."
              columns={[
                { key: "code", header: "Code", render: (p) => <span className="mono small">{p.code}</span> },
                { key: "name", header: "Property", render: (p) => <strong>{p.name}</strong> },
                { key: "area", header: "Area", render: (p) => (p.area_value ? `${p.area_value} ${p.area_unit ?? ""}` : "—") },
                { key: "title", header: "Title", render: (p) => <StatusBadge status={p.title_status} /> },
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
