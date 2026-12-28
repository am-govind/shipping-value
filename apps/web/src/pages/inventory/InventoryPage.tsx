import { formatDerived, INVENTORY_PROPERTY_TYPES, INVENTORY_STATUSES, P, type MatchCandidate, type SiteData, type SiteRecord } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { userName, useUsers } from "../../components/TasksPanel";
import { Badge, Button, Card, DateText, Field, Input, Modal, PageHeader, Select, Stat, StatusBadge, Table, useAction } from "../../components/ui";
import { api } from "../../lib/api";
import { Can, useCan, useMe } from "../../lib/auth";
import { emptySiteData, normalizeSiteData, SiteDataForm } from "./SiteDataForm";

type InventoryTab = "search" | "new" | "queue";

function InventoryIcon({ name }: { name: InventoryTab }) {
  const props = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "search":
      return <svg {...props}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>;
    case "new":
      return <svg {...props}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 8v8M8 12h8" /></svg>;
    case "queue":
      return <svg {...props}><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>;
  }
}

export function InventoryPage() {
  const allowed = useCan();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab") as InventoryTab | null;

  const sections: {
    key: InventoryTab;
    label: string;
    tag: string;
    tone: "dir" | "crm" | "gov";
    description: string;
  }[] = [
    {
      key: "search",
      label: "Search sites",
      tag: "Directory",
      tone: "dir",
      description: "Filter approved site records by plot, unit, area, dimensions, status, and branch assignment.",
    },
    ...(allowed(P.INVENTORY_WRITE)
      ? [
          {
            key: "new" as const,
            label: "New site",
            tag: "Capture",
            tone: "crm" as const,
            description: "Submit a new site record with dimensions, property type, and location details for review.",
          },
        ]
      : []),
    ...(allowed(P.INVENTORY_APPROVE)
      ? [
          {
            key: "queue" as const,
            label: "Approval queue",
            tag: "Governance",
            tone: "gov" as const,
            description: "Review pending site submissions and edits before making them searchable across the CRM.",
          },
        ]
      : []),
  ];

  const singleSection = sections.length === 1 ? sections[0]! : null;
  const activeSection = singleSection ?? (requestedTab ? sections.find((s) => s.key === requestedTab) ?? null : null);

  if (!activeSection) {
    return (
      <div className="stack" style={{ gap: "22px" }}>
        <PageHeader
          title="Site inventory"
          subtitle="Approved site records. New sites and changes become searchable once an administrator approves them."
        />
        <section className="admin-dir-group sales-dir-wrap">
          <div className="admin-dir-group-head">
            <h2 className="admin-dir-heading">Site Inventory Workspace</h2>
            <span className="admin-dir-count">{sections.length}</span>
          </div>
          <div className="sales-dir-grid">
            {sections.map((s) => (
              <button
                key={s.key}
                type="button"
                className={`admin-dir-tile sales-dir-tile admin-dir-tile--${s.tone}`}
                onClick={() => setSearchParams({ tab: s.key })}
              >
                <div className="admin-dir-tile-top">
                  <span className={`admin-dir-tile-icon admin-dir-tile-icon--${s.tone}`} aria-hidden="true">
                    <InventoryIcon name={s.key} />
                  </span>
                  <span className="admin-dir-tile-tag">{s.tag}</span>
                </div>
                <div className="admin-dir-tile-body">
                  <div className="admin-dir-tile-title">
                    <span>{s.label}</span>
                    <span className="admin-dir-tile-arrow" aria-hidden="true">→</span>
                  </div>
                  <div className="admin-dir-tile-desc">{s.description}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const tab = activeSection.key;
  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title={activeSection.label}
        subtitle={`Site inventory · ${activeSection.description}`}
        actions={
          !singleSection ? (
            <Button size="sm" onClick={() => setSearchParams({})}>
              ← All site inventory
            </Button>
          ) : undefined
        }
      />
      {tab === "search" && <Search />}
      {tab === "new" && <NewSite />}
      {tab === "queue" && <Queue />}
    </div>
  );
}

function Search() {
  const navigate = useNavigate();
  const allowed = useCan();
  const me = useMe();
  const users = useUsers();
  const canAssign = !me.is_system_admin && allowed(P.INVENTORY_ASSIGN);
  const [f, setF] = useState({ q: "", property_type: "", status: "", min_area_sqm: "", max_area_sqm: "", min_length_m: "", min_width_m: "", min_rooms: "", floor: "", include_unapproved: false });
  const [assigningSite, setAssigningSite] = useState<SiteRecord | null>(null);
  const [assigneeId, setAssigneeId] = useState("");
  const query = {
    q: f.q,
    property_type: f.property_type ? [f.property_type] : undefined,
    status: f.status ? [f.status] : undefined,
    min_area_sqm: f.min_area_sqm,
    max_area_sqm: f.max_area_sqm,
    min_length_m: f.min_length_m,
    min_width_m: f.min_width_m,
    min_rooms: f.min_rooms,
    floor: f.floor,
    include_unapproved: f.include_unapproved || undefined,
    approval_state: f.include_unapproved ? ["approved", "pending", "rejected"] : undefined,
    limit: 200,
  };
  const sites = useQuery({ queryKey: ["inventory", "search", query], queryFn: () => api.inventory.search(query) });
  const branchId = assigningSite?.branch_id ?? me.active_branch_id ?? me.branch_id;
  const branchSalespeople = useQuery({
    queryKey: ["branch-salespeople", branchId],
    queryFn: () => api.branches.salespeople(branchId!),
    enabled: canAssign && !!branchId && allowed(P.BRANCH_READ),
  });
  const assignableUsers = useMemo(() => {
    const sp = branchSalespeople.data ?? [];
    if (sp.length > 0) return sp.map((p) => ({ value: p.id, label: p.display_name ?? p.email ?? p.id }));
    return (users.data ?? []).map((u) => ({ value: u.id, label: u.display_name ?? u.email ?? u.id }));
  }, [branchSalespeople.data, users.data]);

  const assignSite = useAction(
    () => api.inventory.assign(assigningSite!.id, assigneeId || null),
    {
      invalidate: [["inventory"]],
      success: assigneeId ? "Site assigned" : "Site unassigned",
      onSuccess: () => {
        setAssigningSite(null);
        setAssigneeId("");
      },
    },
  );
  const upd = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const items = sites.data?.items ?? [];
  const approvedCount = items.filter((s) => s.approval_state === "approved").length;
  const availableCount = items.filter((s) => s.status === "available").length;
  const [tileModal, setTileModal] = useState<"all" | "available" | "approved" | null>(null);

  return (
    <div className="stack">
      <div className="grid grid-3">
        <Stat label="Matching Sites" value={items.length} hint="Current filter results" onClick={() => setTileModal("all")} />
        <Stat label="Available" value={availableCount} tone="success" hint="Ready for allocation" onClick={() => setTileModal("available")} />
        <Stat label="Approved" value={approvedCount} tone="info" hint="Verified site records" onClick={() => setTileModal("approved")} />
      </div>
      <Card title={`Site records (${items.length})`}>
        <div className="stack" style={{ gap: "14px" }}>
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 240px", minWidth: "200px" }}>
              <Input placeholder="Site ID, plot, unit, project, location…" value={f.q} onChange={upd("q")} />
            </div>
            <div style={{ flex: "0 1 150px", minWidth: "130px" }}>
              <Select value={f.property_type} onChange={upd("property_type")} options={INVENTORY_PROPERTY_TYPES} placeholder="Any type" />
            </div>
            <div style={{ flex: "0 1 150px", minWidth: "130px" }}>
              <Select value={f.status} onChange={upd("status")} options={INVENTORY_STATUSES} placeholder="Any status" />
            </div>
            <div style={{ flex: "0 1 95px", minWidth: "85px" }}>
              <Input placeholder="Min m²" value={f.min_area_sqm} onChange={upd("min_area_sqm")} />
            </div>
            <div style={{ flex: "0 1 95px", minWidth: "85px" }}>
              <Input placeholder="Max m²" value={f.max_area_sqm} onChange={upd("max_area_sqm")} />
            </div>
            <div style={{ flex: "0 1 105px", minWidth: "90px" }}>
              <Input placeholder="Min len m" value={f.min_length_m} onChange={upd("min_length_m")} />
            </div>
            <div style={{ flex: "0 1 105px", minWidth: "90px" }}>
              <Input placeholder="Min wid m" value={f.min_width_m} onChange={upd("min_width_m")} />
            </div>
            <div style={{ flex: "0 1 95px", minWidth: "85px" }}>
              <Input placeholder="Min rooms" value={f.min_rooms} onChange={upd("min_rooms")} />
            </div>
            <div style={{ flex: "0 1 85px", minWidth: "75px" }}>
              <Input placeholder="Floor" value={f.floor} onChange={upd("floor")} />
            </div>
            {allowed(P.INVENTORY_APPROVE) && (
              <label className="row small" style={{ cursor: "pointer", userSelect: "none" }}>
                <input type="checkbox" checked={f.include_unapproved} onChange={(e) => setF({ ...f, include_unapproved: e.target.checked })} />
                Include unapproved
              </label>
            )}
          </div>
          <div className="muted small">Size filters use derived metric values; regional units are never converted and do not match these filters.</div>
          <Table
            rows={sites.data?.items}
            empty="No matching sites."
            onRowClick={(s) => navigate(`/inventory/${s.id}`)}
            columns={[
              { key: "c", header: "Site ID", render: (s) => <strong className="mono">{s.site_code}</strong> },
              { key: "t", header: "Type", render: (s) => s.property_type },
              { key: "l", header: "Label", render: (s) => s.plot_label ?? s.unit_number ?? "—" },
              { key: "p", header: "Project / location", render: (s) => s.project_name ?? s.location_text ?? "—" },
              { key: "a", header: "Area", render: (s) => (s.area_value ? <div>{s.area_value} {s.area_unit}{s.area_sqm_derived && s.area_unit !== "sqm" && <div className="muted small">{formatDerived(s.area_sqm_derived)}</div>}</div> : "—") },
              { key: "r", header: "Rooms", render: (s) => s.rooms ?? "—" },
              { key: "s", header: "Status", render: (s) => <StatusBadge status={s.status} /> },
              { key: "ap", header: "Approval", render: (s) => <span><StatusBadge status={s.approval_state} /> {s.pending_revision_id && s.approval_state === "approved" && <Badge tone="warning">change pending</Badge>}</span> },
              {
                key: "asg",
                header: "Assigned To",
                render: (s) =>
                  s.assigned_to_id ? (
                    <span>{userName(users.data, s.assigned_to_id)}</span>
                  ) : (
                    <span className="muted small">Unassigned</span>
                  ),
              },
              {
                key: "act",
                header: "",
                render: (s) =>
                  canAssign ? (
                    <div className="row" style={{ justifyContent: "flex-end" }} onClick={(e) => e.stopPropagation()}>
                      <Button
                        size="sm"
                        onClick={() => {
                          setAssigningSite(s);
                          setAssigneeId(s.assigned_to_id ?? "");
                        }}
                      >
                        {s.assigned_to_id ? "Reassign" : "Assign"}
                      </Button>
                    </div>
                  ) : null,
              },
            ]}
          />
        </div>
      </Card>

      {assigningSite && (
        <Modal title={`Assign ${assigningSite.site_code}`} onClose={() => setAssigningSite(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              assignSite.mutate(undefined);
            }}
          >
            <Field label="Assign site / apartment to salesperson">
              <Select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                options={assignableUsers}
                placeholder="Unassigned"
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <Button type="button" onClick={() => setAssigningSite(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={assignSite.isPending}>
                {assignSite.isPending ? "Saving…" : "Save assignment"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "Matching sites"
              : tileModal === "available"
                ? "Available sites"
                : "Approved sites"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? items
                  : tileModal === "available"
                    ? items.filter((s) => s.status === "available")
                    : items.filter((s) => s.approval_state === "approved")
              }
              empty="No matching sites."
              columns={[
                { key: "code", header: "Site ID", render: (s) => <span className="mono small">{s.site_code}</span> },
                { key: "type", header: "Type", render: (s) => s.property_type },
                { key: "status", header: "Status", render: (s) => <StatusBadge status={s.status} /> },
                { key: "ap", header: "Approval", render: (s) => <StatusBadge status={s.approval_state} /> },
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

function NewSite() {
  const navigate = useNavigate();
  const nextId = useQuery({ queryKey: ["inventory", "next-id"], queryFn: api.inventory.nextSiteId, refetchOnWindowFocus: false });
  const [data, setData] = useState<SiteData>(emptySiteData());
  const [matches, setMatches] = useState<MatchCandidate[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [note, setNote] = useState("");
  const check = useAction(() => api.inventory.matches(normalizeSiteData(data)), { onSuccess: (m) => { setMatches(m); setConfirmed(false); } });
  const create = useAction(
    () =>
      api.inventory.create({
        confirmed_site_code: nextId.data!.site_code,
        confirmed_new: true,
        considered_candidates: (matches ?? []).map((m) => m.site_id),
        data: normalizeSiteData(data),
        change_note: note || undefined,
      }),
    {
      invalidate: [["inventory"]],
      success: "Site submitted for approval",
      onSuccess: (s) => navigate(`/inventory/${s.id}`),
    },
  );

  return (
    <div className="stack" style={{ gap: "18px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
          padding: "12px 16px",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          boxShadow: "var(--shadow-xs)",
        }}
      >
        <div className="row" style={{ gap: "10px", alignItems: "center" }}>
          <span className="muted small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Assigned Site ID
          </span>
          <Badge tone="info">
            <span className="mono" style={{ fontWeight: 700 }}>{nextId.data?.site_code ?? "…"}</span>
          </Badge>
          <Button size="sm" onClick={() => nextId.refetch()}>Refresh</Button>
        </div>
        <span className="muted small">
          Assigned automatically. If another teammate claims it first, you&apos;ll be prompted to confirm the next ID.
        </span>
      </div>

      <SiteDataForm value={data} onChange={(d) => { setData(d); setMatches(null); }} />

      <Card title="5. Duplicate check &amp; submit">
        <div className="stack">
          <div className="row"><Button onClick={() => check.mutate(undefined)} disabled={check.isPending}>Check for possible matches</Button></div>
          {matches && matches.length === 0 && <div className="muted">No similar sites found.</div>}
          {matches && matches.length > 0 && (
            <>
              <div className="warn">These existing sites look similar. If this is one of them, open it and propose a change instead of creating a duplicate. Records are never merged automatically.</div>
              <Table
                rows={matches}
                columns={[
                  { key: "c", header: "Site", render: (m) => <Link to={`/inventory/${m.site_id}`} target="_blank">{m.site_code}</Link> },
                  { key: "s", header: "Similarity", render: (m) => `${Math.round(m.score * 100)}%` },
                  { key: "r", header: "Why", render: (m) => m.reasons.join("; ") },
                  { key: "a", header: "Approval", render: (m) => <StatusBadge status={m.approval_state} /> },
                ]}
              />
            </>
          )}
          {matches && (
            <label className="row"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I confirm this is a new site{matches.length ? ", not one of the matches above" : ""}.</label>
          )}
          <Field label="Note for approver"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="row">
            <Button variant="primary" disabled={!matches || !confirmed || !nextId.data || create.isPending} onClick={() => create.mutate(undefined, { onError: () => nextId.refetch() })}>
              Create {nextId.data?.site_code}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Queue() {
  const users = useUsers();
  const queue = useQuery({ queryKey: ["inventory", "queue"], queryFn: () => api.inventory.queue("pending") });
  return (
    <Card title="Pending revisions">
      <Table
        rows={queue.data}
        empty="Nothing awaiting approval."
        columns={[
          { key: "s", header: "Site", render: (r) => <Link to={`/inventory/${r.site_record_id}`}>Open</Link> },
          { key: "t", header: "Change", render: (r) => <span><StatusBadge status={r.change_type} /> rev {r.revision_no}</span> },
          { key: "p", header: "Type", render: (r) => r.data.property_type },
          { key: "n", header: "Note", render: (r) => r.change_note ?? "" },
          { key: "b", header: "Submitted by", render: (r) => <span>{userName(users.data, r.submitted_by_id)} · <DateText value={r.submitted_at} /></span> },
        ]}
      />
      <Can p={P.INVENTORY_APPROVE}><div className="muted small" style={{ marginTop: 8 }}>You cannot approve changes you submitted yourself.</div></Can>
    </Card>
  );
}
