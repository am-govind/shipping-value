import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Badge, Button, Card, Field, Input, Modal, Select, Stat, Table, useAction } from "../../components/ui";
import { api } from "../../lib/api";
import { useMe } from "../../lib/auth";

export function BranchesAdmin() {
  const me = useMe();
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list });
  const properties = useQuery({ queryKey: ["properties", "branch-admin"], queryFn: () => api.properties.list({ limit: 500 }) });

  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ code: "", name: "", address: "", phone: "", email: "" });
  const [branchId, setBranchId] = useState("");
  const [propertyIds, setPropertyIds] = useState<string[]>([]);
  const [propQuery, setPropQuery] = useState("");
  const [propBranchFilter, setPropBranchFilter] = useState("all");

  const create = useAction(
    () => api.branches.create({ ...form, address: form.address || null, phone: form.phone || null, email: form.email || null }),
    {
      invalidate: [["branches"]],
      success: "Branch created",
      onSuccess: () => {
        setForm({ code: "", name: "", address: "", phone: "", email: "" });
        setCreating(false);
      },
    },
  );
  const assignProperties = useAction(
    () => api.branches.assignProperties(branchId, propertyIds),
    {
      invalidate: [["properties", "branch-admin"], ["branches"]],
      success: "Properties assigned to branch",
      onSuccess: () => setPropertyIds([]),
    },
  );

  const [tileModal, setTileModal] = useState<"branches" | "assigned" | "unassigned" | null>(null);
  const branchList = branches.data ?? [];
  const allProps = properties.data?.items ?? [];
  const unassignedCount = allProps.filter((p) => !p.branch_id).length;

  const qLower = propQuery.trim().toLowerCase();
  const visibleProps = allProps.filter((p) => {
    if (propBranchFilter === "unassigned" && p.branch_id) return false;
    if (propBranchFilter !== "all" && propBranchFilter !== "unassigned" && p.branch_id !== propBranchFilter) return false;
    if (qLower && !`${p.code} ${p.name}`.toLowerCase().includes(qLower)) return false;
    return true;
  });

  const allVisibleSelected = visibleProps.length > 0 && visibleProps.every((p) => propertyIds.includes(p.id));

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <div className="grid grid-3">
        <Stat label="Active Branches" value={branchList.filter((b) => b.is_active).length} hint={`${branchList.length} total branches`} onClick={() => setTileModal("branches")} />
        <Stat label="Assigned Properties" value={allProps.length - unassignedCount} tone="success" hint="Scoped to a branch" onClick={() => setTileModal("assigned")} />
        <Stat label="Unassigned Properties" value={unassignedCount} tone={unassignedCount > 0 ? "warning" : "neutral"} hint={unassignedCount > 0 ? "Ready for branch assignment" : "All parcels assigned"} onClick={() => setTileModal("unassigned")} />
      </div>

      <Card
        title={`Branches (${branchList.length})`}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            + New branch
          </Button>
        }
      >
        <Table
          rows={branches.isLoading ? undefined : branchList}
          empty="No branches created yet."
          columns={[
            {
              key: "code",
              header: "Code",
              render: (b) => <span className="mono small bold">{b.code}</span>,
            },
            {
              key: "name",
              header: "Branch",
              render: (b) => (
                <div>
                  <strong>{b.name}</strong>
                  {b.address && <div className="muted small">{b.address}</div>}
                </div>
              ),
            },
            {
              key: "contact",
              header: "Contact",
              render: (b) =>
                b.phone || b.email ? (
                  <div className="small">
                    {b.phone && <div>{b.phone}</div>}
                    {b.email && <div className="muted">{b.email}</div>}
                  </div>
                ) : (
                  <span className="muted">—</span>
                ),
            },
            {
              key: "props",
              header: "Properties",
              render: (b) => {
                const cnt = allProps.filter((p) => p.branch_id === b.id).length;
                return <Badge tone="neutral">{cnt} parcels</Badge>;
              },
            },
            {
              key: "status",
              header: "Status",
              render: (b) => <Badge tone={b.is_active ? "success" : "danger"}>{b.is_active ? "Active" : "Inactive"}</Badge>,
            },
          ]}
        />
      </Card>

      {!me.is_system_admin && (
      <Card
        title="Bulk assign properties"
        actions={
          propertyIds.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setPropertyIds([])}>
              Clear selection ({propertyIds.length})
            </Button>
          ) : undefined
        }
      >
        <div className="stack" style={{ gap: "14px" }}>
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 200px", minWidth: "160px" }}>
              <Input
                placeholder="Search property code or name…"
                value={propQuery}
                onChange={(e) => setPropQuery(e.target.value)}
              />
            </div>
            <div style={{ flex: "0 1 170px", minWidth: "140px" }}>
              <Select
                aria-label="Filter current branch"
                value={propBranchFilter}
                onChange={(e) => setPropBranchFilter(e.target.value)}
                options={[
                  { value: "all", label: "All branches" },
                  { value: "unassigned", label: "Unassigned only" },
                  ...branchList.map((b) => ({ value: b.id, label: b.name })),
                ]}
              />
            </div>
            <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
              <Select
                aria-label="Destination branch"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                placeholder="Move selected to…"
                options={branchList.map((b) => ({ value: b.id, label: b.name }))}
              />
            </div>
            <Button
              variant="primary"
              disabled={!branchId || !propertyIds.length || assignProperties.isPending}
              onClick={() => assignProperties.mutate(undefined)}
            >
              Assign ({propertyIds.length})
            </Button>
          </div>

          <Table
            rows={properties.isLoading ? undefined : visibleProps}
            empty="No properties match your filter."
            columns={[
              {
                key: "select",
                header: "Pick",
                render: (property) => (
                  <input
                    type="checkbox"
                    aria-label={`Select ${property.name}`}
                    checked={propertyIds.includes(property.id)}
                    onChange={(event) =>
                      setPropertyIds(
                        event.target.checked
                          ? [...propertyIds, property.id]
                          : propertyIds.filter((id) => id !== property.id),
                      )
                    }
                  />
                ),
              },
              { key: "code", header: "Code", render: (property) => <span className="mono small bold">{property.code}</span> },
              { key: "name", header: "Property", render: (property) => <strong>{property.name}</strong> },
              {
                key: "branch",
                header: "Current Branch",
                render: (property) => {
                  const bName = branchList.find((branch) => branch.id === property.branch_id)?.name;
                  return bName ? <Badge tone="neutral">{bName}</Badge> : <span className="muted small">Unassigned</span>;
                },
              },
            ]}
          />

          {visibleProps.length > 0 && (
            <div className="row" style={{ justifyContent: "space-between" }}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (allVisibleSelected) {
                    setPropertyIds(propertyIds.filter((id) => !visibleProps.some((p) => p.id === id)));
                  } else {
                    const next = new Set(propertyIds);
                    visibleProps.forEach((p) => next.add(p.id));
                    setPropertyIds(Array.from(next));
                  }
                }}
              >
                {allVisibleSelected ? "Deselect all visible" : `Select all ${visibleProps.length} visible`}
              </Button>
              <span className="muted small">{visibleProps.length} properties shown</span>
            </div>
          )}
        </div>
      </Card>
      )}

      {creating && (
        <Modal title="Create branch" onClose={() => setCreating(false)}>
          <form
            className="stack guided-form"
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate(undefined);
            }}
          >
            <div className="grid grid-2">
              <Field label="Branch code" hint="Short unique identifier (e.g. BPL-SOUTH).">
                <Input required maxLength={32} placeholder="e.g. BPL-SOUTH" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
              </Field>
              <Field label="Branch name" hint="Display name shown in filters & org chart.">
                <Input required placeholder="e.g. Bhopal South Branch" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
            </div>
            <Field label="Address" hint="Office street address or locality.">
              <Input placeholder="e.g. Kolar Road, Bhopal, MP" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </Field>
            <div className="grid grid-2">
              <Field label="Phone" hint="Branch desk or manager contact.">
                <Input placeholder="e.g. +91 755 240 1234" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Field>
              <Field label="Email" hint="Branch inbox for notifications.">
                <Input type="email" placeholder="e.g. bhopal@company.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button type="button" onClick={() => setCreating(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={create.isPending}>
                {create.isPending ? "Creating…" : "Create branch"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "branches"
              ? "Active branches"
              : tileModal === "assigned"
                ? "Assigned properties"
                : "Unassigned properties"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {tileModal === "branches" ? (
              <Table
                rows={branchList.filter((b) => b.is_active)}
                empty="No active branches."
                columns={[
                  { key: "code", header: "Code", render: (b) => <span className="mono small">{b.code}</span> },
                  { key: "name", header: "Branch", render: (b) => <strong>{b.name}</strong> },
                  { key: "email", header: "Email", render: (b) => b.email ?? "—" },
                ]}
              />
            ) : (
              <Table
                rows={tileModal === "assigned" ? allProps.filter((p) => !!p.branch_id) : allProps.filter((p) => !p.branch_id)}
                empty="No matching properties."
                columns={[
                  { key: "code", header: "Code", render: (p) => <span className="mono small">{p.code}</span> },
                  { key: "name", header: "Property", render: (p) => <strong>{p.name}</strong> },
                  { key: "br", header: "Branch", render: (p) => branchList.find((b) => b.id === p.branch_id)?.name ?? "Unassigned" },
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
