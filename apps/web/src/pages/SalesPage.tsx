import { P, formatMoney, formatMoneyCompact } from "@landcrm/domain";
import type { SalesBroker, SalesDemandNote, SalesMilestone, SalesReceipt, SalesUnit } from "@landcrm/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  Badge,
  Button,
  Card,
  DateText,
  Field,
  Input,
  KV,
  Modal,
  MoneyText,
  PageHeader,
  Select,
  Stat,
  StatusBadge,
  Table,
  useAction,
} from "../components/ui";
import { api, openAuthenticatedFile } from "../lib/api";
import { useCan, useMe } from "../lib/auth";

type Tab = "projects" | "brokers" | "reservations" | "billing";

function SalesSectionIcon({ name }: { name: Tab }) {
  const props = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (name) {
    case "projects":
      return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
    case "brokers":
      return <svg {...props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
    case "reservations":
      return <svg {...props}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>;
    case "billing":
      return <svg {...props}><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>;
  }
}

function LocalDate({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="muted">—</span>;
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return <span>{date.toLocaleDateString("en-IN")}</span>;
}

export function SalesPage() {
  const allowed = useCan();
  const me = useMe();
  const [searchParams, setSearchParams] = useSearchParams();
  const isBuilder = me.role_keys.includes("builder");
  const isSalesperson = me.role_keys.includes("salesperson");
  const requestedTab = searchParams.get("tab") as Tab | null;

  const sections: {
    key: Tab;
    label: string;
    tag: string;
    tone: "dir" | "crm" | "gov";
    description: string;
  }[] = (
    [
      {
        key: "projects" as const,
        label: "Projects & units",
        tag: "Inventory",
        tone: "dir" as const,
        description: "Browse converted developments, visual unit availability grids, pricing specs, and branch assignments.",
      },
      {
        key: "brokers" as const,
        label: "Channel partners",
        tag: "Brokers",
        tone: "crm" as const,
        description: "Register real estate brokers, manage referral codes, portal invitations, and commission payouts.",
      },
      {
        key: "reservations" as const,
        label: "Reservations",
        tag: "Holds & Bookings",
        tone: "gov" as const,
        description: "Review active unit holds, approve token reservations, and manage confirmed buyer bookings.",
      },
      {
        key: "billing" as const,
        label: "CLP billing",
        tag: "Demand Notes",
        tone: "crm" as const,
        description: "Configure construction-linked milestones, issue GST demand notes, export PDFs, and verify receipts.",
      },
    ] as const
  ).filter((item) => {
    if (item.key === "brokers" && me.features?.partner_portal === false) return false;
    if (isBuilder || isSalesperson) return item.key === "projects";
    return true;
  });

  if (!allowed(P.SALES_READ) && !allowed(P.PROJECT_WRITE)) {
    return <PageHeader title="Project sales" subtitle="You do not have access to project sales." />;
  }

  const singleSection = sections.length === 1 ? sections[0]! : null;
  const activeSection = singleSection ?? (requestedTab ? sections.find((s) => s.key === requestedTab) ?? null : null);

  if (!activeSection) {
    return (
      <div className="stack" style={{ gap: "22px" }}>
        <PageHeader
          title="Project sales"
          subtitle="Select an area below to manage converted projects, channel partners, reservations, and construction-linked billing."
        />
        <section className="admin-dir-group sales-dir-wrap">
          <div className="admin-dir-group-head">
            <h2 className="admin-dir-heading">Sales &amp; Billing Workspace</h2>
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
                    <SalesSectionIcon name={s.key} />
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
  const title = isSalesperson ? "Inventory" : isBuilder ? "Projects" : activeSection.label;
  const subtitle = isSalesperson
    ? "View units assigned to you in your branch."
    : isBuilder
      ? "Review projects and convert closed acquisition deals."
      : `Project sales · ${activeSection.description}`;

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          !singleSection ? (
            <Button size="sm" onClick={() => setSearchParams({})}>
              ← All project sales
            </Button>
          ) : undefined
        }
      />
      {tab === "projects" && <Projects canWrite={allowed(P.SALES_WRITE)} canConvert={allowed(P.PROJECT_WRITE)} />}
      {tab === "brokers" && <Brokers canWrite={allowed(P.SALES_WRITE)} />}
      {tab === "reservations" && <Reservations canApprove={allowed(P.SALES_APPROVE)} />}
      {tab === "billing" && <Billing canWrite={allowed(P.BILLING_WRITE)} canApprove={allowed(P.SALES_APPROVE)} />}
    </div>
  );
}

function Projects({ canWrite, canConvert }: { canWrite: boolean; canConvert: boolean }) {
  const allowed = useCan();
  const me = useMe();
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects });
  const wonDeals = useQuery({ queryKey: ["sales", "won-deals"], queryFn: () => api.deals.list({ status: "won", limit: 100 }), enabled: canConvert });
  const [selected, setSelected] = useState("");
  const projectId = selected || projects.data?.[0]?.id || "";
  const currentProject = projects.data?.find((p) => p.id === projectId);

  // Modals & selection
  const [selectedUnit, setSelectedUnit] = useState<SalesUnit | null>(null);
  const [projTileModal, setProjTileModal] = useState<"projects" | "units" | "available" | "reserved" | "unit_value" | null>(null);
  const [showInlineAssign, setShowInlineAssign] = useState(false);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [createProjectModalOpen, setCreateProjectModalOpen] = useState(false);
  const [addUnitModalOpen, setAddUnitModalOpen] = useState(false);
  const [assigningUnit, setAssigningUnit] = useState<{ id: string; label: string; branchId?: string | null } | null>(null);
  const [assignBranchId, setAssignBranchId] = useState("");

  // Forms
  const [projectForm, setProjectForm] = useState({ code: "", name: "", project_type: "residential", rera_number: "" });
  const [dealId, setDealId] = useState("");
  const [salespersonId, setSalespersonId] = useState("");
  const [unitForm, setUnitForm] = useState({ unit_number: "", unit_type: "apartment", area_sqft: "", base_price: "", plc_charges: "0" });

  // Filter
  const [unitSearch, setUnitSearch] = useState("");
  const [unitStatusFilter, setUnitStatusFilter] = useState("all");

  const units = useQuery({ queryKey: ["sales", "units", projectId], queryFn: () => api.sales.units(projectId), enabled: !!projectId });
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list, enabled: allowed(P.BRANCH_READ) });
  const branchId = assignBranchId || assigningUnit?.branchId || selectedUnit?.branch_id || currentProject?.branch_id || me.active_branch_id || me.branch_id || branches.data?.[0]?.id || "";
  const canAssignInventory = !me.is_system_admin && allowed(P.INVENTORY_ASSIGN);
  const salespeople = useQuery({ queryKey: ["branch-salespeople", branchId], queryFn: () => api.branches.salespeople(branchId), enabled: !!branchId && allowed(P.INVENTORY_ASSIGN) });
  const unitAssignments = useQuery({ queryKey: ["branch-unit-assignments", branchId, assigningUnit?.id], queryFn: () => api.branches.unitAssignments(branchId, assigningUnit!.id), enabled: !!branchId && !!assigningUnit && canAssignInventory });

  // Context queries for the selected unit detail card
  const reservations = useQuery({ queryKey: ["sales", "reservations"], queryFn: api.sales.reservations });
  const bookings = useQuery({ queryKey: ["sales", "bookings"], queryFn: api.sales.bookings });
  const leads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads });
  const brokers = useQuery({ queryKey: ["sales", "brokers"], queryFn: api.sales.brokers });
  const demandNotes = useQuery({ queryKey: ["sales", "demand-notes"], queryFn: api.sales.demandNotes });
  const selectedUnitAssignments = useQuery({
    queryKey: ["branch-unit-assignments", branchId, selectedUnit?.id],
    queryFn: () => api.branches.unitAssignments(branchId!, selectedUnit!.id),
    enabled: !!branchId && !!selectedUnit,
  });

  const create = useAction(
    () => api.sales.createProject(projectForm),
    {
      invalidate: [["sales", "projects"]],
      success: "Project created successfully",
      onSuccess: (p) => {
        setCreateProjectModalOpen(false);
        setProjectForm({ code: "", name: "", project_type: "residential", rera_number: "" });
        if (p?.id) setSelected(p.id);
      },
    },
  );

  const convert = useAction(
    () => api.sales.convertDeal(dealId, projectForm),
    {
      invalidate: [["sales", "projects"], ["sales", "won-deals"]],
      success: "Won land deal converted into a sales project",
      onSuccess: (p) => {
        setConvertModalOpen(false);
        setDealId("");
        setProjectForm({ code: "", name: "", project_type: "residential", rera_number: "" });
        if (p?.id) setSelected(p.id);
      },
    },
  );

  const addUnit = useAction(
    () => api.sales.createUnit(projectId, unitForm),
    {
      invalidate: [["sales", "units", projectId]],
      success: "Unit added to project inventory",
      onSuccess: () => {
        setAddUnitModalOpen(false);
        setUnitForm({ unit_number: "", unit_type: "apartment", area_sqft: "", base_price: "", plc_charges: "0" });
      },
    },
  );

  const assign = useAction(
    () => api.branches.assign(branchId!, salespersonId, assigningUnit ? assigningUnit.id : selectedUnit!.id),
    {
      invalidate: [["sales", "units", projectId], ["branch-unit-assignments"]],
      success: "Unit assigned to salesperson",
      onSuccess: () => {
        setAssigningUnit(null);
        setShowInlineAssign(false);
        setSalespersonId("");
      },
    },
  );

  const removeAssignment = useAction(
    ({ userId, unitId }: { userId: string; unitId: string }) => api.branches.unassign(branchId!, userId, unitId),
    {
      invalidate: [["sales", "units", projectId], ["branch-unit-assignments"]],
      success: "Unit assignment removed",
    },
  );

  const allUnits = units.data ?? [];
  const availableUnits = allUnits.filter((u) => u.status === "available");
  const heldUnits = allUnits.filter((u) => ["soft_blocked", "reserved"].includes(u.status));
  const bookedUnits = allUnits.filter((u) => ["booked", "sold"].includes(u.status));

  const filteredUnits = allUnits.filter((u) => {
    if (unitSearch) {
      const q = unitSearch.toLowerCase();
      const matchNo = u.unit_number?.toLowerCase().includes(q);
      const matchType = u.unit_type?.toLowerCase().includes(q);
      if (!matchNo && !matchType) return false;
    }
    if (unitStatusFilter !== "all" && u.status !== unitStatusFilter) return false;
    return true;
  });

  // Selected unit details
  const unitBooking = bookings.data?.find((b) => b.unit_id === selectedUnit?.id);
  const unitReservation =
    reservations.data?.find((r) => r.unit_id === selectedUnit?.id && r.status === "active") ||
    reservations.data?.find((r) => r.unit_id === selectedUnit?.id);
  const unitLead = leads.data?.find((l) => l.id === (unitBooking?.lead_id || unitReservation?.lead_id));
  const unitBroker = brokers.data?.find((b) => b.id === (unitLead?.broker_id || unitReservation?.broker_id));
  const unitNotes = (demandNotes.data ?? []).filter(
    (n) => n.unit_number === selectedUnit?.unit_number && n.project_id === selectedUnit?.project_id,
  );

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Project Context & Action Bar */}
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 320px", minWidth: "260px" }}>
            <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "4px" }}>
              Active Project
            </label>
            <Select
              value={projectId}
              onChange={(e) => setSelected(e.target.value)}
              options={(projects.data ?? []).map((p) => ({
                value: p.id,
                label: `${p.code} · ${p.name}`,
              }))}
              placeholder="Select project"
            />
          </div>
          <div className="row" style={{ gap: "8px" }}>
            {canConvert && (
              <Button onClick={() => setConvertModalOpen(true)}>
                Convert won deal
              </Button>
            )}
            {canWrite && (
              <Button onClick={() => setCreateProjectModalOpen(true)}>
                + New project
              </Button>
            )}
            {canWrite && projectId && (
              <Button variant="primary" onClick={() => setAddUnitModalOpen(true)}>
                + Add unit
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* 2. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Total Projects"
          value={projects.data?.length ?? 0}
          tone="neutral"
          hint="Active sales developments"
          onClick={() => setProjTileModal("projects")}
        />
        <Stat
          label="Total Units"
          value={allUnits.length}
          tone="neutral"
          hint={currentProject ? `In ${currentProject.name}` : "Across project"}
          onClick={() => setProjTileModal("units")}
        />
        <Stat
          label="Available Inventory"
          value={availableUnits.length}
          tone="success"
          hint={`${allUnits.length > 0 ? Math.round((availableUnits.length / allUnits.length) * 100) : 0}% available for sale`}
          onClick={() => setProjTileModal("available")}
        />
        <Stat
          label="Reserved & Sold"
          value={heldUnits.length + bookedUnits.length}
          tone={heldUnits.length + bookedUnits.length > 0 ? "warning" : "neutral"}
          hint={`${heldUnits.length} reserved · ${bookedUnits.length} booked/sold`}
          onClick={() => setProjTileModal("reserved")}
        />
      </div>

      {/* 3. Project Inventory Workspace */}
      {!!projectId && (
        <Card
          title={`Unit inventory · ${currentProject?.name ?? "Project"}`}
          actions={
            <div className="row" style={{ gap: "8px" }}>
              {canWrite && (
                <Button size="sm" variant="primary" onClick={() => setAddUnitModalOpen(true)}>
                  + Add unit
                </Button>
              )}
            </div>
          }
        >
          <div className="stack" style={{ gap: "12px" }}>
            {/* Filter toolbar */}
            <div className="filter-toolbar">
              <div style={{ flex: "1 1 240px", minWidth: "200px" }}>
                <Input
                  placeholder="Search unit number or type…"
                  value={unitSearch}
                  onChange={(e) => setUnitSearch(e.target.value)}
                />
              </div>
              <div className="row" style={{ gap: "4px" }}>
                {(["all", "available", "reserved", "booked", "sold"] as const).map((st) => (
                  <Button
                    key={st}
                    size="sm"
                    variant={unitStatusFilter === st ? "primary" : "default"}
                    onClick={() => setUnitStatusFilter(st)}
                  >
                    {st === "all"
                      ? `All (${allUnits.length})`
                      : st === "available"
                        ? `Available (${availableUnits.length})`
                        : st === "reserved"
                          ? `Reserved (${heldUnits.length})`
                          : st === "booked"
                            ? `Booked (${allUnits.filter((u) => u.status === "booked").length})`
                            : `Sold (${allUnits.filter((u) => u.status === "sold").length})`}
                  </Button>
                ))}
              </div>
            </div>

            <Table
              rows={filteredUnits}
              onRowClick={(u) => setSelectedUnit(u)}
              empty="No units match your filter criteria."
              columns={[
                {
                  key: "unit",
                  header: "Unit #",
                  render: (u) => (
                    <div style={{ cursor: "pointer" }}>
                      <strong style={{ display: "block", color: "var(--primary)" }}>{u.unit_number}</strong>
                      <span className="muted small">{currentProject?.code}</span>
                    </div>
                  ),
                },
                {
                  key: "type",
                  header: "Configuration",
                  render: (u) => <span style={{ textTransform: "capitalize" }}>{u.unit_type.replace(/_/g, " ")}</span>,
                },
                {
                  key: "area",
                  header: "Super Area",
                  render: (u) => <span>{Number(u.area_sqft).toLocaleString("en-IN")} sq ft</span>,
                },
                {
                  key: "price",
                  header: "Base Price",
                  render: (u) => <MoneyText value={u.base_price} />,
                },
                {
                  key: "plc",
                  header: "PLC",
                  render: (u) => <MoneyText value={u.plc_charges || "0"} />,
                },
                {
                  key: "status",
                  header: "Status",
                  render: (u) => <StatusBadge status={u.status} />,
                },
                {
                  key: "actions",
                  header: "Action",
                  render: (u: SalesUnit) => (
                    <div className="row" style={{ gap: "6px", justifyContent: "flex-end" }}>
                      <Button
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedUnit(u);
                        }}
                      >
                        View card
                      </Button>
                      {canAssignInventory && (
                        <Button
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSalespersonId("");
                            setAssignBranchId("");
                            setAssigningUnit({ id: u.id, label: u.unit_number, branchId: u.branch_id });
                          }}
                        >
                          Assign rep
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </Card>
      )}

      {/* Convert Won Deal Modal */}
      {convertModalOpen && (
        <Modal title="Convert closed land deal into project" onClose={() => setConvertModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              convert.mutate(undefined);
            }}
          >
            <Field label="Won acquisition deal" hint="Select the closed land acquisition">
              <Select
                value={dealId}
                onChange={(e) => setDealId(e.target.value)}
                options={(wonDeals.data?.items ?? []).map((d) => ({
                  value: d.id,
                  label: `${d.code} · ${d.title}`,
                }))}
                placeholder="Choose won deal"
                required
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Project code">
                <Input
                  placeholder="e.g. KOLAR-RESIDENCES"
                  value={projectForm.code}
                  onChange={(e) => setProjectForm({ ...projectForm, code: e.target.value.toUpperCase() })}
                  required
                />
              </Field>
              <Field label="Project name">
                <Input
                  placeholder="e.g. Kolar Residences Phase 1"
                  value={projectForm.name}
                  onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
                  required
                />
              </Field>
            </div>
            <div className="grid grid-2">
              <Field label="Project type">
                <Select
                  value={projectForm.project_type}
                  onChange={(e) => setProjectForm({ ...projectForm, project_type: e.target.value })}
                  options={[
                    { value: "residential", label: "Residential" },
                    { value: "commercial", label: "Commercial" },
                    { value: "plotted", label: "Plotted Development" },
                    { value: "mixed", label: "Mixed Use" },
                  ]}
                />
              </Field>
              <Field label="RERA registration #">
                <Input
                  placeholder="e.g. PRM/KA/RERA/..."
                  value={projectForm.rera_number}
                  onChange={(e) => setProjectForm({ ...projectForm, rera_number: e.target.value })}
                />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setConvertModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={!dealId || convert.isPending}>
                {convert.isPending ? "Converting…" : "Convert into Project"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* New Project Modal */}
      {createProjectModalOpen && (
        <Modal title="Create sales project" onClose={() => setCreateProjectModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(undefined);
            }}
          >
            <div className="grid grid-2">
              <Field label="Project code">
                <Input
                  placeholder="e.g. PEARL-HEIGHTS"
                  value={projectForm.code}
                  onChange={(e) => setProjectForm({ ...projectForm, code: e.target.value.toUpperCase() })}
                  required
                />
              </Field>
              <Field label="Project name">
                <Input
                  placeholder="e.g. Pearl Heights"
                  value={projectForm.name}
                  onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
                  required
                />
              </Field>
            </div>
            <div className="grid grid-2">
              <Field label="Project type">
                <Select
                  value={projectForm.project_type}
                  onChange={(e) => setProjectForm({ ...projectForm, project_type: e.target.value })}
                  options={[
                    { value: "residential", label: "Residential" },
                    { value: "commercial", label: "Commercial" },
                    { value: "plotted", label: "Plotted Development" },
                    { value: "mixed", label: "Mixed Use" },
                  ]}
                />
              </Field>
              <Field label="RERA registration #">
                <Input
                  placeholder="e.g. PRM/KA/RERA/..."
                  value={projectForm.rera_number}
                  onChange={(e) => setProjectForm({ ...projectForm, rera_number: e.target.value })}
                />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setCreateProjectModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={create.isPending}>
                {create.isPending ? "Creating…" : "Create Project"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Add Unit Modal */}
      {addUnitModalOpen && (
        <Modal title={`Add unit · ${currentProject?.name}`} onClose={() => setAddUnitModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              addUnit.mutate(undefined);
            }}
          >
            <div className="grid grid-2">
              <Field label="Unit number">
                <Input
                  placeholder="e.g. A-402 or Plot-12"
                  value={unitForm.unit_number}
                  onChange={(e) => setUnitForm({ ...unitForm, unit_number: e.target.value })}
                  required
                />
              </Field>
              <Field label="Unit type">
                <Select
                  value={unitForm.unit_type}
                  onChange={(e) => setUnitForm({ ...unitForm, unit_type: e.target.value })}
                  options={[
                    { value: "apartment", label: "Apartment" },
                    { value: "villa", label: "Villa" },
                    { value: "plot", label: "Plot" },
                    { value: "penthouse", label: "Penthouse" },
                    { value: "commercial_shop", label: "Commercial Shop" },
                    { value: "office_space", label: "Office Space" },
                  ]}
                />
              </Field>
            </div>
            <div className="grid grid-3">
              <Field label="Area (sq ft)">
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="e.g. 1450"
                  value={unitForm.area_sqft}
                  onChange={(e) => setUnitForm({ ...unitForm, area_sqft: e.target.value })}
                  required
                />
              </Field>
              <Field label="Base price (₹)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 8500000"
                  value={unitForm.base_price}
                  onChange={(e) => setUnitForm({ ...unitForm, base_price: e.target.value })}
                  required
                />
              </Field>
              <Field label="PLC charges (₹)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 250000"
                  value={unitForm.plc_charges}
                  onChange={(e) => setUnitForm({ ...unitForm, plc_charges: e.target.value })}
                />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setAddUnitModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={addUnit.isPending}>
                {addUnit.isPending ? "Adding…" : "Add Unit to Inventory"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Assign Unit Modal (standalone table action) */}
      {!selectedUnit && assigningUnit && (
        <Modal
          title={`Assign unit ${assigningUnit.label}`}
          onClose={() => {
            setAssigningUnit(null);
            setAssignBranchId("");
            setSalespersonId("");
          }}
        >
          <div className="stack" style={{ gap: "16px" }}>
            {!assigningUnit.branchId && !currentProject?.branch_id && !me.branch_id && (branches.data?.length ?? 0) > 0 && (
              <Field label="Branch">
                <Select
                  value={branchId}
                  onChange={(e) => {
                    setAssignBranchId(e.target.value);
                    setSalespersonId("");
                  }}
                  options={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
                  placeholder="Select branch"
                />
              </Field>
            )}
            <div style={{ display: "flex", gap: "8px", alignItems: "flex-end" }}>
              <div style={{ flex: 1 }}>
                <Field label="Branch salesperson">
                  <Select
                    value={salespersonId}
                    onChange={(e) => setSalespersonId(e.target.value)}
                    options={(salespeople.data ?? []).map((person) => ({
                      value: person.id,
                      label: person.display_name ?? person.email ?? person.id,
                    }))}
                    placeholder={salespeople.isLoading ? "Loading salespeople…" : "Choose salesperson"}
                  />
                </Field>
              </div>
              <Button variant="primary" disabled={!branchId || !salespersonId || assign.isPending} onClick={() => assign.mutate(undefined)}>
                Assign
              </Button>
            </div>
            {!salespeople.isLoading && branchId && (salespeople.data ?? []).length === 0 && (
              <div className="warn small">
                No active users with the <strong>Salesperson</strong> role in this branch yet. Assign the Salesperson role in Administration → Team &amp; Roles.
              </div>
            )}
            <Card title="Current active assignments">
              <Table
                rows={unitAssignments.data}
                empty="No salesperson assigned yet."
                columns={[
                  {
                    key: "name",
                    header: "Representative",
                    render: (a) => salespeople.data?.find((p) => p.id === a.salesperson_user_id)?.display_name ?? "Assigned salesperson",
                  },
                  {
                    key: "action",
                    header: "",
                    render: (a) => (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => removeAssignment.mutate({ userId: a.salesperson_user_id, unitId: a.unit_id })}
                      >
                        Remove
                      </Button>
                    ),
                  },
                ]}
              />
            </Card>
          </div>
        </Modal>
      )}

      {/* Comprehensive Unit Details Card Modal */}
      {selectedUnit && (
        <Modal
          title={`Unit ${selectedUnit.unit_number} · ${currentProject?.name}`}
          onClose={() => {
            setSelectedUnit(null);
            setShowInlineAssign(false);
            setSalespersonId("");
          }}
          wide
        >
          <div className="stack" style={{ gap: "16px" }}>
            {/* Header info badge */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                background: "var(--muted-bg)",
                padding: "12px 16px",
                borderRadius: "8px",
                flexWrap: "wrap",
                gap: "10px",
              }}
            >
              <div className="row" style={{ gap: "8px" }}>
                <span style={{ fontSize: "16px", fontWeight: 700 }}>
                  Unit {selectedUnit.unit_number}
                </span>
                <span className="badge" style={{ background: "#f1f5f9", color: "#09090b", textTransform: "capitalize" }}>
                  {selectedUnit.unit_type.replace(/_/g, " ")}
                </span>
                <StatusBadge status={selectedUnit.status} />
              </div>
              <div className="row" style={{ gap: "6px" }}>
                <span className="muted small">Project:</span>
                <strong>{currentProject?.name} ({currentProject?.code})</strong>
              </div>
            </div>

            {/* Financial & Specification KPI Cards */}
            <div className="grid grid-4">
              <Stat
                label="Total Unit Value"
                value={<MoneyText value={String(Number(selectedUnit.base_price) + Number(selectedUnit.plc_charges || 0))} />}
                tone="neutral"
                hint="Base price + PLC charges"
                onClick={() => setProjTileModal("unit_value")}
              />
              <Stat
                label="Super Built-up Area"
                value={`${Number(selectedUnit.area_sqft).toLocaleString("en-IN")} sq ft`}
                tone="neutral"
                hint="Carpet area + common loading"
                onClick={() => setProjTileModal("unit_value")}
              />
              <Stat
                label="Base Agreement Price"
                value={<MoneyText value={selectedUnit.base_price} />}
                tone="neutral"
                hint={`PLC: ${formatMoney(selectedUnit.plc_charges || "0")}`}
                onClick={() => setProjTileModal("unit_value")}
              />
              <Stat
                label="Calculated Rate / Sq Ft"
                value={
                  Number(selectedUnit.area_sqft) > 0
                    ? `₹${Math.round((Number(selectedUnit.base_price) + Number(selectedUnit.plc_charges || 0)) / Number(selectedUnit.area_sqft)).toLocaleString("en-IN")}`
                    : "—"
                }
                tone="info"
                hint="Per square foot effective"
                onClick={() => setProjTileModal("unit_value")}
              />
            </div>

            {/* 2-Column Detail Cards */}
            <div className="grid grid-2">
              {/* Card 1: Assigned Sales Representatives */}
              <Card
                title={`Assigned sales representatives (${selectedUnitAssignments.data?.length ?? 0})`}
                actions={
                  canAssignInventory && !showInlineAssign && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setSalespersonId("");
                        setShowInlineAssign(true);
                      }}
                    >
                      + Assign rep
                    </Button>
                  )
                }
              >
                {/* Inline rep assignment bar */}
                {showInlineAssign && (
                  <div
                    style={{
                      background: "var(--muted-bg)",
                      border: "1px solid var(--border)",
                      borderRadius: "6px",
                      padding: "10px 12px",
                      marginBottom: "12px",
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      flexWrap: "wrap",
                    }}
                  >
                    {!selectedUnit?.branch_id && !currentProject?.branch_id && !me.branch_id && (branches.data?.length ?? 0) > 0 && (
                      <div style={{ flex: "1 1 160px" }}>
                        <Select
                          value={branchId}
                          onChange={(e) => {
                            setAssignBranchId(e.target.value);
                            setSalespersonId("");
                          }}
                          options={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
                          placeholder="Select branch"
                        />
                      </div>
                    )}
                    <div style={{ flex: "1 1 200px" }}>
                      <Select
                        value={salespersonId}
                        onChange={(e) => setSalespersonId(e.target.value)}
                        options={(salespeople.data ?? []).map((person) => ({
                          value: person.id,
                          label: person.display_name ?? person.email ?? person.id,
                        }))}
                        placeholder={salespeople.isLoading ? "Loading salespeople…" : "Choose branch salesperson"}
                      />
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!branchId || !salespersonId || assign.isPending}
                      onClick={() => assign.mutate(undefined)}
                    >
                      {assign.isPending ? "Assigning…" : "Assign rep"}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setShowInlineAssign(false);
                        setAssignBranchId("");
                        setSalespersonId("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                )}

                {(selectedUnitAssignments.data ?? []).length === 0 ? (
                  <div className="stack" style={{ gap: "8px", padding: "6px 0" }}>
                    <div className="muted small">
                      No sales representative is currently assigned to this unit.
                    </div>
                    {canAssignInventory && !showInlineAssign && (
                      <div>
                        <Button
                          size="sm"
                          onClick={() => {
                            setSalespersonId("");
                            setShowInlineAssign(true);
                          }}
                        >
                          Assign representative now
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="stack" style={{ gap: "8px" }}>
                    {(selectedUnitAssignments.data ?? []).map((assignment) => {
                      const rep = salespeople.data?.find((person) => person.id === assignment.salesperson_user_id);
                      return (
                        <div
                          key={assignment.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "8px 12px",
                            border: "1px solid var(--border)",
                            borderRadius: "6px",
                            background: "var(--surface)",
                          }}
                        >
                          <div>
                            <strong style={{ display: "block" }}>{rep?.display_name ?? rep?.email ?? "Assigned salesperson"}</strong>
                            <span className="muted small">
                              Assigned <DateText value={assignment.assigned_at} />
                            </span>
                          </div>
                          {canAssignInventory && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => removeAssignment.mutate({ userId: assignment.salesperson_user_id, unitId: assignment.unit_id })}
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* Card 2: Buyer & Commercial Allocation Status */}
              <Card title="Buyer & booking status">
                {selectedUnit.status === "available" ? (
                  <div className="stack" style={{ gap: "8px", padding: "6px 0" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", color: "#059669", fontWeight: 600 }}>
                      ✓ Unit is available for reservation
                    </div>
                    <div className="muted small">
                      This unit is in available stock. Sales representatives can place a 48-hour reservation hold with token payment reference.
                    </div>
                  </div>
                ) : unitBooking ? (
                  <div className="stack" style={{ gap: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="muted small">Confirmed Buyer:</span>
                      <strong>{unitLead?.name ?? "Booked Buyer"}</strong>
                    </div>
                    {unitLead?.phone && (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="muted small">Phone Contact:</span>
                        <span>{unitLead.phone}</span>
                      </div>
                    )}
                    {unitLead?.email && (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="muted small">Email:</span>
                        <span>{unitLead.email}</span>
                      </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="muted small">Agreement Reference:</span>
                      <span className="mono">{unitBooking.agreement_reference ?? "Pending execution"}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="muted small">Booked On:</span>
                      <DateText value={unitBooking.booked_at} />
                    </div>
                    {unitBroker && (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="muted small">Channel Partner:</span>
                        <span>{unitBroker.name} ({unitBroker.referral_code})</span>
                      </div>
                    )}
                  </div>
                ) : unitReservation ? (
                  <div className="stack" style={{ gap: "10px" }}>
                    <div className="warn" style={{ fontSize: "12px", margin: 0 }}>
                      Unit is currently in a 48-hour temporary reservation hold.
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="muted small">Prospective Buyer:</span>
                      <strong>{unitLead?.name ?? "Buyer Lead"}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="muted small">Token Advance:</span>
                      <strong><MoneyText value={unitReservation.token_amount} /></strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="muted small">UTR / Instrument Ref:</span>
                      <span className="mono">{unitReservation.receipt_reference}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="muted small">Hold Expires:</span>
                      <DateText value={unitReservation.expires_at} time />
                    </div>
                  </div>
                ) : (
                  <div className="muted small">Current status: {selectedUnit.status}</div>
                )}
              </Card>
            </div>

            {/* Card 3: Demand Notes for this unit */}
            {unitNotes.length > 0 && (
              <Card title={`Issued demand notes (${unitNotes.length})`}>
                <Table
                  rows={unitNotes}
                  empty="No demand notes issued for this unit."
                  columns={[
                    {
                      key: "desc",
                      header: "Milestone Stage",
                      render: (note) => <strong>{note.description}</strong>,
                    },
                    {
                      key: "principal",
                      header: "Principal",
                      render: (note) => <MoneyText value={note.principal_amount} />,
                    },
                    {
                      key: "tax",
                      header: "GST Tax",
                      render: (note) => <MoneyText value={note.tax_amount} />,
                    },
                    {
                      key: "total",
                      header: "Total Demanded",
                      render: (note) => (
                        <strong>
                          <MoneyText value={String(Number(note.principal_amount) + Number(note.tax_amount))} />
                        </strong>
                      ),
                    },
                    {
                      key: "due",
                      header: "Payment Due",
                      render: (note) => <LocalDate value={note.due_at} />,
                    },
                    {
                      key: "status",
                      header: "Status",
                      render: (note) => <StatusBadge status={note.status} />,
                    },
                  ]}
                />
              </Card>
            )}

            <div className="row" style={{ justifyContent: "flex-end", marginTop: "4px" }}>
              <Button onClick={() => setSelectedUnit(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
      {projTileModal && (
        <Modal
          title={
            projTileModal === "projects"
              ? "Active sales projects"
              : projTileModal === "units"
                ? "All units"
                : projTileModal === "available"
                  ? "Available inventory"
                  : projTileModal === "reserved"
                    ? "Reserved & sold units"
                    : `Unit ${selectedUnit?.unit_number ?? ""} pricing & specs`
          }
          onClose={() => setProjTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {projTileModal === "projects" ? (
              <Table
                rows={projects.data ?? []}
                empty="No projects."
                columns={[
                  { key: "code", header: "Code", render: (p) => <span className="mono small">{p.code}</span> },
                  { key: "name", header: "Project", render: (p) => <strong>{p.name}</strong> },
                  { key: "type", header: "Type", render: (p) => p.project_type },
                  { key: "status", header: "Status", render: (p) => <StatusBadge status={p.status} /> },
                ]}
              />
            ) : projTileModal === "unit_value" && selectedUnit ? (
              <KV
                items={[
                  ["Unit", selectedUnit.unit_number],
                  ["Type", selectedUnit.unit_type.replaceAll("_", " ")],
                  ["Super built-up area", `${Number(selectedUnit.area_sqft).toLocaleString("en-IN")} sq ft`],
                  ["Base agreement price", <MoneyText value={selectedUnit.base_price} />],
                  ["PLC charges", <MoneyText value={selectedUnit.plc_charges || "0"} />],
                  ["Total unit value", <MoneyText value={String(Number(selectedUnit.base_price) + Number(selectedUnit.plc_charges || 0))} />],
                ]}
              />
            ) : (
              <Table
                rows={
                  projTileModal === "units"
                    ? allUnits
                    : projTileModal === "available"
                      ? availableUnits
                      : [...heldUnits, ...bookedUnits]
                }
                empty="No matching units."
                columns={[
                  { key: "unit", header: "Unit", render: (u) => <strong>{u.unit_number}</strong> },
                  { key: "type", header: "Type", render: (u) => u.unit_type.replaceAll("_", " ") },
                  { key: "status", header: "Status", render: (u) => <StatusBadge status={u.status} /> },
                  { key: "price", header: "Base price", render: (u) => <MoneyText value={u.base_price} /> },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setProjTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Leads({ canWrite }: { canWrite: boolean }) {
  const leads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads });
  const brokers = useQuery({ queryKey: ["sales", "brokers"], queryFn: api.sales.brokers });
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects });

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", source: "direct", broker_id: "", project_id: "" });
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tileModal, setTileModal] = useState<"all" | "direct" | "broker" | "active" | null>(null);

  const create = useAction(
    () => api.sales.createLead({ ...form, broker_id: form.broker_id || null, project_id: form.project_id || null }),
    {
      invalidate: [["sales", "leads"]],
      success: "Lead created successfully",
      onSuccess: () => {
        setCreateModalOpen(false);
        setForm({ name: "", email: "", phone: "", source: "direct", broker_id: "", project_id: "" });
      },
    },
  );

  const allLeads = leads.data ?? [];
  const directLeads = allLeads.filter((l) => l.source === "direct" || !l.broker_id);
  const brokerLeads = allLeads.filter((l) => !!l.broker_id);
  const activeLeads = allLeads.filter((l) => l.status === "active" || l.status === "contacted");

  const filteredLeads = allLeads.filter((l) => {
    if (search) {
      const q = search.toLowerCase();
      const matchName = l.name?.toLowerCase().includes(q);
      const matchEmail = l.email?.toLowerCase().includes(q);
      const matchPhone = l.phone?.toLowerCase().includes(q);
      if (!matchName && !matchEmail && !matchPhone) return false;
    }
    if (sourceFilter !== "all" && l.source !== sourceFilter) return false;
    if (statusFilter !== "all" && l.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Total Leads"
          value={allLeads.length}
          tone="neutral"
          hint="Registered prospect buyers"
          onClick={() => setTileModal("all")}
        />
        <Stat
          label="Direct Inquiries"
          value={directLeads.length}
          tone="info"
          hint="Walk-ins, web, and direct portals"
          onClick={() => setTileModal("direct")}
        />
        <Stat
          label="Channel Attributed"
          value={brokerLeads.length}
          tone="neutral"
          hint="Sourced via partner brokers"
          onClick={() => setTileModal("broker")}
        />
        <Stat
          label="Active Pipeline"
          value={activeLeads.length}
          tone="success"
          hint={`${allLeads.length - activeLeads.length} converted or closed`}
          onClick={() => setTileModal("active")}
        />
      </div>

      {/* 2. Leads Workspace Card */}
      <Card
        title={`Buyer leads (${filteredLeads.length})`}
        actions={
          canWrite && (
            <Button variant="primary" onClick={() => setCreateModalOpen(true)}>
              + Capture lead
            </Button>
          )
        }
      >
        <div className="stack" style={{ gap: "12px" }}>
          {/* Filter toolbar */}
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 240px", minWidth: "200px" }}>
              <Input
                placeholder="Search buyer name, phone, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div style={{ flex: "0 1 180px", minWidth: "150px" }}>
              <Select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                options={[
                  { value: "all", label: "All lead sources" },
                  { value: "direct", label: "Direct" },
                  { value: "portal", label: "Real Estate Portal" },
                  { value: "walk_in", label: "Site Walk-in" },
                  { value: "broker", label: "Broker Referral" },
                ]}
              />
            </div>
            <div className="row" style={{ gap: "4px" }}>
              {(["all", "active", "contacted", "qualified", "lost"] as const).map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={statusFilter === st ? "primary" : "default"}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all" ? `All (${allLeads.length})` : `${st.charAt(0).toUpperCase() + st.slice(1)} (${allLeads.filter((l) => l.status === st).length})`}
                </Button>
              ))}
            </div>
          </div>

          <Table
            rows={filteredLeads}
            empty="No leads match your filter criteria."
            columns={[
              {
                key: "name",
                header: "Buyer",
                render: (l) => (
                  <div>
                    <strong style={{ display: "block" }}>{l.name}</strong>
                    <span className="muted small">{l.email || l.phone || "—"}</span>
                  </div>
                ),
              },
              {
                key: "source",
                header: "Source",
                render: (l) => <Badge tone="info">{l.source.replace(/_/g, " ")}</Badge>,
              },
              {
                key: "project",
                header: "Project Interest",
                render: (l) => projects.data?.find((p) => p.id === l.project_id)?.name ?? "—",
              },
              {
                key: "broker",
                header: "Channel Partner",
                render: (l) => {
                  const b = brokers.data?.find((item) => item.id === l.broker_id);
                  return b ? (
                    <div>
                      <strong>{b.name}</strong>
                      {b.referral_code && <div className="muted small mono">{b.referral_code}</div>}
                    </div>
                  ) : (
                    <span className="muted">—</span>
                  );
                },
              },
              {
                key: "expiry",
                header: "Attribution Valid To",
                render: (l) => (l.attribution_expires_at ? <DateText value={l.attribution_expires_at} /> : "—"),
              },
              {
                key: "status",
                header: "Status",
                render: (l) => <StatusBadge status={l.status} />,
              },
            ]}
          />
        </div>
      </Card>

      {/* Capture Lead Modal */}
      {createModalOpen && (
        <Modal title="Capture new buyer lead" onClose={() => setCreateModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(undefined);
            }}
          >
            <Field label="Buyer full name">
              <Input
                placeholder="e.g. Ramesh Patel"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Phone number">
                <Input
                  placeholder="e.g. +91 98765 43210"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </Field>
              <Field label="Email address">
                <Input
                  type="email"
                  placeholder="e.g. ramesh@example.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid grid-3">
              <Field label="Lead source">
                <Select
                  value={form.source}
                  onChange={(e) => setForm({ ...form, source: e.target.value })}
                  options={[
                    { value: "direct", label: "Direct" },
                    { value: "portal", label: "Portal" },
                    { value: "walk_in", label: "Walk-in" },
                    { value: "broker", label: "Broker" },
                    { value: "referral", label: "Referral" },
                  ]}
                />
              </Field>
              <Field label="Project interest">
                <Select
                  value={form.project_id}
                  onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                  options={(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
                  placeholder="Select project"
                />
              </Field>
              <Field label="Channel partner (optional)">
                <Select
                  value={form.broker_id}
                  onChange={(e) => setForm({ ...form, broker_id: e.target.value })}
                  options={(brokers.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
                  placeholder="Attributed broker"
                />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setCreateModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={create.isPending}>
                {create.isPending ? "Saving…" : "Save Lead"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All buyer leads"
              : tileModal === "direct"
                ? "Direct inquiries"
                : tileModal === "broker"
                  ? "Channel-attributed leads"
                  : "Active pipeline leads"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? allLeads
                  : tileModal === "direct"
                    ? directLeads
                    : tileModal === "broker"
                      ? brokerLeads
                      : activeLeads
              }
              empty="No matching leads."
              columns={[
                { key: "name", header: "Buyer", render: (l) => <strong>{l.name}</strong> },
                { key: "phone", header: "Phone", render: (l) => l.phone ?? "—" },
                { key: "source", header: "Source", render: (l) => l.source.replaceAll("_", " ") },
                { key: "status", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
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

function Brokers({ canWrite }: { canWrite: boolean }) {
  const allowed = useCan();
  const canManagePartner = allowed(P.PARTNER_MANAGE);
  const brokers = useQuery({ queryKey: ["sales", "brokers"], queryFn: api.sales.brokers });
  const commissions = useQuery({ queryKey: ["sales", "commissions"], queryFn: api.sales.commissions });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", rera_number: "", commission_percent: "", referral_code: "" });
  const [search, setSearch] = useState("");
  const [tileModal, setTileModal] = useState<"all" | "active" | "commission" | "referral" | null>(null);

  const inviteBroker = useAction(
    (b: SalesBroker) => {
      const email = b.email || window.prompt(`Enter email to invite ${b.name} to the Partner Portal:`) || "";
      return email ? api.sales.inviteBroker(b.id, email) : Promise.resolve(null);
    },
    { invalidate: [["sales", "brokers"]], success: "Partner portal invitation sent / linked" },
  );
  const approveComm = useAction((id: string) => api.sales.approveCommission(id), {
    invalidate: [["sales", "commissions"]],
    success: "Commission approved",
  });
  const payComm = useAction(
    (id: string) => {
      const ref = window.prompt("Enter payout reference / UTR:") || "";
      return ref.trim().length >= 2 ? api.sales.payCommission(id, ref.trim()) : Promise.resolve(null);
    },
    { invalidate: [["sales", "commissions"]], success: "Commission payout recorded" },
  );

  const create = useAction(
    () => api.sales.createBroker({ ...form, commission_percent: form.commission_percent || "0" }),
    {
      invalidate: [["sales", "brokers"]],
      success: "Channel partner registered successfully",
      onSuccess: () => {
        setCreateModalOpen(false);
        setForm({ name: "", email: "", phone: "", rera_number: "", commission_percent: "", referral_code: "" });
      },
    },
  );

  const allBrokers = brokers.data ?? [];
  const activeBrokers = allBrokers.filter((b) => b.is_active);

  const filteredBrokers = allBrokers.filter((b) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return b.name?.toLowerCase().includes(q) || b.referral_code?.toLowerCase().includes(q) || b.rera_number?.toLowerCase().includes(q);
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Channel Partners"
          value={allBrokers.length}
          tone="neutral"
          hint="Registered real estate brokers"
          onClick={() => setTileModal("all")}
        />
        <Stat
          label="Active Partners"
          value={activeBrokers.length}
          tone="success"
          hint="Eligible for lead attribution"
          onClick={() => setTileModal("active")}
        />
        <Stat
          label="Avg Commission"
          value={
            allBrokers.length > 0
              ? `${(allBrokers.reduce((sum, b) => sum + Number(b.commission_percent || 0), 0) / allBrokers.length).toFixed(1)}%`
              : "0%"
          }
          tone="info"
          hint="Standard agreement payout"
          onClick={() => setTileModal("commission")}
        />
        <Stat
          label="Referral Codes"
          value={allBrokers.filter((b) => !!b.referral_code).length}
          tone="neutral"
          hint="Direct lead tracking enabled"
          onClick={() => setTileModal("referral")}
        />
      </div>

      {/* 2. Partners Workspace Card */}
      <Card
        title={`Channel partners (${filteredBrokers.length})`}
        actions={
          canWrite && (
            <Button variant="primary" onClick={() => setCreateModalOpen(true)}>
              + Register partner
            </Button>
          )
        }
      >
        <div className="stack" style={{ gap: "12px" }}>
          {/* Filter toolbar */}
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 280px", minWidth: "220px" }}>
              <Input
                placeholder="Search partner name, agency, referral code, or RERA…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <Table
            rows={filteredBrokers}
            empty="No channel partners match your search."
            columns={[
              {
                key: "name",
                header: "Partner Agency",
                render: (b) => (
                  <div>
                    <strong style={{ display: "block" }}>{b.name}</strong>
                    <span className="muted small">{b.email || b.phone || "—"}</span>
                  </div>
                ),
              },
              {
                key: "ref",
                header: "Referral Code",
                render: (b) => <span className="mono badge" style={{ background: "#eff6ff", color: "#1e40af" }}>{b.referral_code}</span>,
              },
              {
                key: "rera",
                header: "RERA ID",
                render: (b) => <span className="mono">{b.rera_number ?? "—"}</span>,
              },
              {
                key: "commission",
                header: "Commission",
                render: (b) => <strong>{b.commission_percent}%</strong>,
              },
              {
                key: "state",
                header: "Status",
                render: (b) => (
                  <span className="row" style={{ gap: 6 }}>
                    <StatusBadge status={b.is_active ? "active" : "inactive"} />
                    {b.user_id && <Badge tone="info">Portal active</Badge>}
                  </span>
                ),
              },
              {
                key: "portal",
                header: "Portal",
                render: (b) =>
                  b.user_id ? (
                    <span className="muted small">Linked</span>
                  ) : canManagePartner ? (
                    <Button size="sm" onClick={() => inviteBroker.mutate(b)} disabled={inviteBroker.isPending}>
                      Invite to Portal
                    </Button>
                  ) : (
                    <span className="muted small">Not invited</span>
                  ),
              },
            ]}
          />
        </div>
      </Card>

      <Card title={`Partner commissions (${(commissions.data ?? []).length})`}>
        <Table
          rows={commissions.data}
          empty="No broker commissions recorded yet."
          columns={[
            { key: "b", header: "Partner", render: (c) => <strong>{c.broker_name ?? "Partner"}</strong> },
            { key: "u", header: "Unit", render: (c) => `${c.project_name ?? "Project"} · ${c.unit_number ?? ""}` },
            { key: "l", header: "Buyer", render: (c) => c.lead_name ?? "—" },
            { key: "amt", header: "Commission", render: (c) => <strong>{formatMoneyCompact(c.commission_amount)} ({c.commission_percent}%)</strong> },
            { key: "st", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
            {
              key: "act",
              header: "",
              render: (c) =>
                canManagePartner ? (
                  <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                    {c.status === "pending" && (
                      <Button size="sm" variant="primary" onClick={() => approveComm.mutate(c.id)}>Approve</Button>
                    )}
                    {c.status === "approved" && (
                      <Button size="sm" variant="primary" onClick={() => payComm.mutate(c.id)}>Record payout</Button>
                    )}
                    {c.status === "paid" && <span className="muted small mono">{c.payout_reference}</span>}
                  </div>
                ) : null,
            },
          ]}
        />
      </Card>

      {/* Register Partner Modal */}
      {createModalOpen && (
        <Modal title="Register channel partner" onClose={() => setCreateModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(undefined);
            }}
          >
            <Field label="Agency / Broker name">
              <Input
                placeholder="e.g. Apex Realty Partners"
                value={form.name}
                onChange={(e) => {
                  const name = e.target.value;
                  if (!form.referral_code || form.referral_code === form.name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8)) {
                    setForm({ ...form, name, referral_code: name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) });
                  } else {
                    setForm({ ...form, name });
                  }
                }}
                required
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Phone number">
                <Input
                  placeholder="e.g. +91 98765 12345"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </Field>
              <Field label="Email address">
                <Input
                  type="email"
                  placeholder="e.g. contact@apexrealty.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid grid-3">
              <Field label="Referral tracking code">
                <Input
                  placeholder="e.g. APEX10"
                  value={form.referral_code}
                  onChange={(e) => setForm({ ...form, referral_code: e.target.value.toUpperCase() })}
                  required
                />
              </Field>
              <Field label="Commission %">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  placeholder="e.g. 2.50"
                  value={form.commission_percent}
                  onChange={(e) => setForm({ ...form, commission_percent: e.target.value })}
                />
              </Field>
              <Field label="RERA registration #">
                <Input
                  placeholder="e.g. A518000..."
                  value={form.rera_number}
                  onChange={(e) => setForm({ ...form, rera_number: e.target.value })}
                />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setCreateModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={create.isPending}>
                {create.isPending ? "Registering…" : "Register Partner"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "All channel partners"
              : tileModal === "active"
                ? "Active channel partners"
                : tileModal === "commission"
                  ? "Partner commission rates"
                  : "Partners with referral codes"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "active"
                  ? activeBrokers
                  : tileModal === "referral"
                    ? allBrokers.filter((b) => !!b.referral_code)
                    : allBrokers
              }
              empty="No matching partners."
              columns={[
                { key: "name", header: "Partner", render: (b) => <strong>{b.name}</strong> },
                { key: "comm", header: "Commission", render: (b) => `${b.commission_percent ?? "0"}%` },
                { key: "ref", header: "Referral code", render: (b) => b.referral_code ?? "—" },
                { key: "st", header: "Status", render: (b) => <Badge tone={b.is_active ? "success" : "neutral"}>{b.is_active ? "Active" : "Inactive"}</Badge> },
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

function Reservations({ canApprove }: { canApprove: boolean }) {
  const reservations = useQuery({ queryKey: ["sales", "reservations"], queryFn: api.sales.reservations });
  const bookings = useQuery({ queryKey: ["sales", "bookings"], queryFn: api.sales.bookings });
  const leads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads });
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects });

  const [projectId, setProjectId] = useState("");
  const project = projectId || projects.data?.[0]?.id || "";
  const units = useQuery({ queryKey: ["sales", "units", project], queryFn: () => api.sales.units(project), enabled: !!project });

  const [reserveModalOpen, setReserveModalOpen] = useState(false);
  const [resTileModal, setResTileModal] = useState<"holds" | "booked" | "sold" | "volume" | null>(null);
  const [form, setForm] = useState({ unit_id: "", lead_id: "", token_amount: "", receipt_reference: "" });

  const reserve = useAction(
    () => api.sales.reserve(form.unit_id, { lead_id: form.lead_id, token_amount: form.token_amount, receipt_reference: form.receipt_reference }),
    {
      invalidate: [["sales", "reservations"], ["sales", "units", project]],
      success: "Unit soft-blocked for 48 hours pending manager approval",
      onSuccess: () => {
        setReserveModalOpen(false);
        setForm({ unit_id: "", lead_id: "", token_amount: "", receipt_reference: "" });
      },
    },
  );

  const decision = useAction(
    ({ id, approve }: { id: string; approve: boolean }) => api.sales.decideReservation(id, approve),
    {
      invalidate: [["sales", "reservations"], ["sales", "bookings"], ["sales", "units"]],
      success: "Reservation review updated",
    },
  );

  const markSold = useAction(
    (id: string) => api.sales.markSold(id),
    {
      invalidate: [["sales", "bookings"], ["sales", "units"]],
      success: "Unit marked officially sold",
    },
  );

  const allRes = reservations.data ?? [];
  const activeRes = allRes.filter((r) => r.status === "active");
  const allBookings = bookings.data ?? [];
  const bookedCount = allBookings.filter((b) => b.status === "booked").length;
  const soldCount = allBookings.filter((b) => b.status === "sold").length;

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Executive KPI Cards */}
      <div className="grid grid-4">
        <Stat
          label="Active 48h Holds"
          value={activeRes.length}
          tone={activeRes.length > 0 ? "warning" : "neutral"}
          hint="Units currently locked for token review"
          onClick={() => setResTileModal("holds")}
        />
        <Stat
          label="Confirmed Bookings"
          value={bookedCount}
          tone="info"
          hint="Approved token & agreement signed"
          onClick={() => setResTileModal("booked")}
        />
        <Stat
          label="Sold & Delivered"
          value={soldCount}
          tone="success"
          hint="Final sale deed executed"
          onClick={() => setResTileModal("sold")}
        />
        <Stat
          label="Total Hold Volume"
          value={formatMoneyCompact(String(activeRes.reduce((s, r) => s + Number(r.token_amount || 0), 0)))}
          tone="neutral"
          hint="Token amounts held"
          onClick={() => setResTileModal("volume")}
        />
      </div>

      {/* 2. Active Holds Queue Card */}
      <Card
        title={`48-hour reservation queue (${activeRes.length})`}
        actions={
          <Button variant="primary" onClick={() => setReserveModalOpen(true)}>
            + Place 48h hold
          </Button>
        }
      >
        <Table
          rows={allRes}
          empty="No reservations placed yet."
          columns={[
            {
              key: "lead",
              header: "Buyer Lead",
              render: (r) => {
                const l = leads.data?.find((item) => item.id === r.lead_id);
                return (
                  <div>
                    <strong style={{ display: "block" }}>{l?.name ?? r.lead_id}</strong>
                    <span className="muted small">{l?.phone || l?.email || "—"}</span>
                  </div>
                );
              },
            },
            {
              key: "amount",
              header: "Token Amount",
              render: (r) => <strong><MoneyText value={r.token_amount} /></strong>,
            },
            {
              key: "ref",
              header: "Receipt / UTR",
              render: (r) => <span className="mono">{r.receipt_reference}</span>,
            },
            {
              key: "expiry",
              header: "Hold Expires",
              render: (r) => <DateText value={r.expires_at} time />,
            },
            {
              key: "status",
              header: "Hold Status",
              render: (r) => <StatusBadge status={r.status} />,
            },
            ...(canApprove
              ? [
                  {
                    key: "decision",
                    header: "Review",
                    render: (r: NonNullable<typeof reservations.data>[number]) =>
                      r.status === "active" ? (
                        <div className="row" style={{ gap: "6px" }}>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={decision.isPending}
                            onClick={() => decision.mutate({ id: r.id, approve: true })}
                          >
                            Approve & Book
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={decision.isPending}
                            onClick={() => decision.mutate({ id: r.id, approve: false })}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="muted small">—</span>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {/* 3. Confirmed Bookings & Final Sale Card */}
      <Card title={`Confirmed bookings & sold units (${allBookings.length})`}>
        <Table
          rows={allBookings}
          empty="No bookings approved yet."
          columns={[
            {
              key: "buyer",
              header: "Buyer",
              render: (b) => {
                const l = leads.data?.find((item) => item.id === b.lead_id);
                return <strong>{l?.name ?? b.lead_id}</strong>;
              },
            },
            {
              key: "date",
              header: "Booked On",
              render: (b) => <DateText value={b.booked_at} />,
            },
            {
              key: "ref",
              header: "Agreement Ref",
              render: (b) => <span className="mono">{b.agreement_reference ?? "Pending execution"}</span>,
            },
            {
              key: "status",
              header: "Sale Status",
              render: (b) => <StatusBadge status={b.status} />,
            },
            ...(canApprove
              ? [
                  {
                    key: "action",
                    header: "Action",
                    render: (b: NonNullable<typeof bookings.data>[number]) =>
                      b.status === "booked" ? (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={markSold.isPending}
                          onClick={() => markSold.mutate(b.id)}
                        >
                          Mark Sold
                        </Button>
                      ) : (
                        <span className="muted small">✓ Closed Sale</span>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {/* Place Reservation Modal */}
      {reserveModalOpen && (
        <Modal title="Place 48-hour reservation hold" onClose={() => setReserveModalOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              reserve.mutate(undefined);
            }}
          >
            <div className="grid grid-2">
              <Field label="Project">
                <Select
                  value={project}
                  onChange={(e) => setProjectId(e.target.value)}
                  options={(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
                  placeholder="Select project"
                  required
                />
              </Field>
              <Field label="Available unit">
                <Select
                  value={form.unit_id}
                  onChange={(e) => setForm({ ...form, unit_id: e.target.value })}
                  options={(units.data ?? [])
                    .filter((u) => u.status === "available")
                    .map((u) => ({ value: u.id, label: `${u.unit_number} (${u.unit_type}) · Base: ₹${u.base_price}` }))}
                  placeholder="Choose available unit"
                  required
                />
              </Field>
            </div>
            <Field label="Buyer lead">
              <Select
                value={form.lead_id}
                onChange={(e) => setForm({ ...form, lead_id: e.target.value })}
                options={(leads.data ?? []).map((l) => ({
                  value: l.id,
                  label: `${l.name}${l.phone ? ` · ${l.phone}` : ""}`,
                }))}
                placeholder="Select registered buyer lead"
                required
              />
            </Field>
            <div className="grid grid-2">
              <Field label="Token advance amount (₹)">
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="e.g. 100000"
                  value={form.token_amount}
                  onChange={(e) => setForm({ ...form, token_amount: e.target.value })}
                  required
                />
              </Field>
              <Field label="UTR / Cheque reference">
                <Input
                  placeholder="e.g. UTR827364182"
                  value={form.receipt_reference}
                  onChange={(e) => setForm({ ...form, receipt_reference: e.target.value })}
                  required
                />
              </Field>
            </div>
            <div className="warn" style={{ fontSize: "12px" }}>
              Placing this hold locks the unit in <strong>soft_blocked</strong> status for 48 hours. If not approved by sales management within 48 hours, the hold expires automatically.
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "10px", gap: "8px" }}>
              <Button type="button" onClick={() => setReserveModalOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={reserve.isPending || !form.unit_id || !form.lead_id}>
                {reserve.isPending ? "Reserving…" : "Confirm 48h Hold"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {resTileModal && (
        <Modal
          title={
            resTileModal === "holds"
              ? "Active 48h holds"
              : resTileModal === "booked"
                ? "Confirmed bookings"
                : resTileModal === "sold"
                  ? "Sold & delivered"
                  : "Active hold token volume"
          }
          onClose={() => setResTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {resTileModal === "holds" || resTileModal === "volume" ? (
              <Table
                rows={activeRes}
                empty="No active 48h holds."
                columns={[
                  { key: "ref", header: "Receipt ref", render: (r) => <span className="mono small">{r.receipt_reference}</span> },
                  { key: "tok", header: "Token", render: (r) => <MoneyText value={r.token_amount} /> },
                  { key: "exp", header: "Expires", render: (r) => <LocalDate value={r.expires_at} /> },
                  { key: "st", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
                ]}
              />
            ) : (
              <Table
                rows={
                  resTileModal === "booked"
                    ? (bookings.data ?? []).filter((b) => b.status === "booked")
                    : (bookings.data ?? []).filter((b) => b.status === "sold")
                }
                empty="No matching bookings."
                columns={[
                  { key: "ref", header: "Agreement ref", render: (b) => <span className="mono small">{b.agreement_reference}</span> },
                  { key: "dt", header: "Booked on", render: (b) => <LocalDate value={b.booked_at} /> },
                  { key: "st", header: "Status", render: (b) => <StatusBadge status={b.status} /> },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setResTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Billing({ canWrite, canApprove }: { canWrite: boolean; canApprove: boolean }) {
  const me = useMe();
  const projects = useQuery({ queryKey: ["sales", "projects"], queryFn: api.sales.projects });
  const leads = useQuery({ queryKey: ["sales", "leads"], queryFn: api.sales.leads });
  const notes = useQuery({ queryKey: ["sales", "demand-notes"], queryFn: api.sales.demandNotes });
  const [projectId, setProjectId] = useState("");
  const project = projectId || projects.data?.[0]?.id || "";
  const currentProject = projects.data?.find((p) => p.id === project);
  const units = useQuery({ queryKey: ["sales", "units", project], queryFn: () => api.sales.units(project), enabled: !!project });
  const milestones = useQuery({
    queryKey: ["sales", "milestones", project],
    queryFn: () => api.sales.milestones(project),
    enabled: !!project,
  });

  // Modal & selection states
  const [isMilestoneModalOpen, setIsMilestoneModalOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<SalesMilestone | null>(null);
  const [completingMilestone, setCompletingMilestone] = useState<SalesMilestone | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [noteTileModal, setNoteTileModal] = useState<"demanded" | "approved" | "awaiting" | "balance" | null>(null);
  const [billTileModal, setBillTileModal] = useState<"clp" | "milestones" | "billed" | "settlement" | null>(null);

  // Form states
  const [form, setForm] = useState({
    key: "",
    name: "",
    percentage: "",
    position: "0",
    trigger: "construction",
    due_date: "",
    scope: "project",
    unit_id: "",
    lead_id: "",
  });
  const [receiptForm, setReceiptForm] = useState({ amount: "", mode: "bank_transfer", reference: "" });

  // Demand note filter states
  const [noteSearch, setNoteSearch] = useState("");
  const [noteMilestoneFilter, setNoteMilestoneFilter] = useState("all");
  const [noteStatusFilter, setNoteStatusFilter] = useState("all");

  const selectedNote = notes.data?.find((note) => note.id === selectedNoteId);
  const projectNotes = (notes.data ?? []).filter((note) => note.project_id === project);
  const milestoneList = [...(milestones.data ?? [])].sort((a, b) => a.position - b.position);
  const milestoneScopeLabel = (item: SalesMilestone) => item.unit_id
    ? `Unit ${(units.data ?? []).find((unit) => unit.id === item.unit_id)?.unit_number ?? "(unavailable)"}`
    : item.lead_id
      ? `Person ${(leads.data ?? []).find((lead) => lead.id === item.lead_id)?.name ?? "(unavailable)"}`
      : "Project / property";

  const receipts = useQuery({
    queryKey: ["sales", "receipts", selectedNoteId],
    queryFn: () => api.sales.receipts(selectedNoteId!),
    enabled: !!selectedNoteId,
  });

  const saveMilestone = useAction(
    () => {
      const body = {
        ...form,
        unit_id: form.scope === "unit" ? form.unit_id || null : null,
        lead_id: form.scope === "person" ? form.lead_id || null : null,
        position: Number(form.position),
        due_date: form.due_date || null,
      };
      return editingMilestone
        ? api.sales.updateMilestone(project, editingMilestone.id, body)
        : api.sales.createMilestone(project, { ...body, due_date: form.due_date });
    },
    {
      invalidate: [["sales", "milestones", project], ["sales", "demand-notes"]],
      success: editingMilestone ? "Milestone updated successfully" : "Payment milestone created",
      onSuccess: () => {
        setIsMilestoneModalOpen(false);
        setEditingMilestone(null);
        setForm({ key: "", name: "", percentage: "", position: "0", trigger: "construction", due_date: "", scope: "project", unit_id: "", lead_id: "" });
      },
    },
  );

  const complete = useAction(
    (id: string) => api.sales.completeMilestone(id),
    {
      invalidate: [["sales", "demand-notes"], ["sales", "milestones", project]],
      success: "Milestone marked complete; demand notes issued for its configured scope",
      onSuccess: () => setCompletingMilestone(null),
    },
  );

  const receipt = useAction(
    () => api.sales.recordReceipt(selectedNoteId!, receiptForm),
    {
      invalidate: [["sales", "receipts", selectedNoteId], ["sales", "demand-notes"]],
      success: "Payment receipt recorded for review",
      onSuccess: () => setReceiptForm({ amount: "", mode: "bank_transfer", reference: "" }),
    },
  );

  const receiptDecision = useAction(
    ({ id, approve }: { id: string; approve: boolean }) => api.sales.decideReceipt(id, approve),
    {
      invalidate: [["sales", "receipts", selectedNoteId], ["sales", "demand-notes"]],
      success: "Receipt verification recorded",
    },
  );

  function openAddMilestone() {
    setEditingMilestone(null);
    const maxPos = milestoneList.reduce((max, m) => Math.max(max, m.position), 0);
    const nextPos = maxPos + 1;
    setForm({
      key: "",
      name: "",
      percentage: "",
      position: String(nextPos),
      trigger: "construction",
      due_date: "",
      scope: "project",
      unit_id: "",
      lead_id: "",
    });
    setIsMilestoneModalOpen(true);
  }

  function editMilestone(item: SalesMilestone) {
    setEditingMilestone(item);
    setForm({
      key: item.key,
      name: item.name,
      percentage: item.percentage,
      position: String(item.position),
      trigger: item.trigger,
      due_date: item.due_date ?? "",
      scope: item.unit_id ? "unit" : item.lead_id ? "person" : "project",
      unit_id: item.unit_id ?? "",
      lead_id: item.lead_id ?? "",
    });
    setIsMilestoneModalOpen(true);
  }

  // Financial & analytics computations
  const totalPercentage = milestoneList.filter((item) => !item.unit_id && !item.lead_id).reduce((sum, item) => sum + Number(item.percentage || 0), 0);
  const selectedScopePercentage = milestoneList
    .filter((item) => form.scope === "unit" ? item.unit_id === form.unit_id : form.scope === "person" ? item.lead_id === form.lead_id : !item.unit_id && !item.lead_id)
    .filter((item) => item.id !== editingMilestone?.id)
    .reduce((sum, item) => sum + Number(item.percentage || 0), 0);
  const completedMilestones = milestoneList.filter((m) => !!m.completed_at);
  const totalDemanded = projectNotes.reduce(
    (sum, n) => sum + Number(n.principal_amount || 0) + Number(n.tax_amount || 0),
    0,
  );
  const paidNotes = projectNotes.filter((n) => n.status === "paid");
  const partiallyPaidNotes = projectNotes.filter((n) => n.status === "partially_paid");
  const dueNotes = projectNotes.filter((n) => n.status === "due");

  // Selected demand note computations
  const approvedAmount = (receipts.data ?? [])
    .filter((item) => item.status === "approved")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const awaitingReviewAmount = (receipts.data ?? [])
    .filter((item) => item.status === "recorded")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const totalDue = selectedNote
    ? Number(selectedNote.principal_amount) + Number(selectedNote.tax_amount)
    : 0;
  const balance = Math.max(0, totalDue - approvedAmount);
  const maxRecordable = Math.max(0, balance - awaitingReviewAmount);

  // Filtered buyer demand notes
  const searchLower = noteSearch.trim().toLowerCase();
  const filteredNotes = projectNotes.filter((note) => {
    if (searchLower) {
      const matchBuyer = note.buyer_name?.toLowerCase().includes(searchLower);
      const matchUnit = note.unit_number?.toLowerCase().includes(searchLower);
      if (!matchBuyer && !matchUnit) return false;
    }
    if (noteMilestoneFilter !== "all" && note.milestone_key !== noteMilestoneFilter) {
      return false;
    }
    if (noteStatusFilter !== "all" && note.status !== noteStatusFilter) {
      return false;
    }
    return true;
  });

  return (
    <div className="stack" style={{ gap: "20px" }}>
      {/* 1. Project Selector Bar & Actions */}
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 320px", minWidth: "260px" }}>
            <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "4px" }}>
              Active Project
            </label>
            <Select
              value={project}
              onChange={(e) => {
                setProjectId(e.target.value);
                setSelectedNoteId(null);
                setEditingMilestone(null);
              }}
              options={(projects.data ?? []).map((item) => ({
                value: item.id,
                label: `${item.code} · ${item.name}`,
              }))}
              placeholder="Select project"
            />
          </div>
          <div className="row" style={{ gap: "8px" }}>
            {canWrite && project && (
              <Button variant="primary" onClick={openAddMilestone}>
                + Add milestone
              </Button>
            )}
          </div>
        </div>
      </Card>

      {project && (
        <>
          {/* 2. CLP High-Level Executive KPI Overview */}
          <div className="grid grid-4">
            <Stat
              label="CLP Plan Allocation"
              value={`${totalPercentage.toFixed(1)}%`}
              tone={totalPercentage === 100 ? "success" : totalPercentage > 100 ? "danger" : "warning"}
              hint={
                totalPercentage === 100
                  ? "✓ 100% Fully Allocated"
                  : totalPercentage < 100
                    ? `${(100 - totalPercentage).toFixed(1)}% unallocated`
                    : `Exceeds 100% by ${(totalPercentage - 100).toFixed(1)}%`
              }
              onClick={() => setBillTileModal("clp")}
            />
            <Stat
              label="Milestones Progress"
              value={`${completedMilestones.length} of ${milestoneList.length}`}
              tone={completedMilestones.length === milestoneList.length && milestoneList.length > 0 ? "success" : "neutral"}
              hint={`${milestoneList.length - completedMilestones.length} stages pending trigger`}
              onClick={() => setBillTileModal("milestones")}
            />
            <Stat
              label="Demands Billed"
              value={formatMoneyCompact(String(totalDemanded))}
              tone="neutral"
              hint={`${projectNotes.length} demand notes issued`}
              onClick={() => setBillTileModal("billed")}
            />
            <Stat
              label="Settlement Status"
              value={`${paidNotes.length} / ${projectNotes.length}`}
              tone={paidNotes.length === projectNotes.length && projectNotes.length > 0 ? "success" : "neutral"}
              hint={`${dueNotes.length} due · ${partiallyPaidNotes.length} partial`}
              onClick={() => setBillTileModal("settlement")}
            />
          </div>

          {/* 3. Visual Construction-Linked Plan (CLP) Progress Stepper */}
          {milestoneList.length > 0 && (
            <Card title="Construction-linked timeline (CLP stages)">
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" }}>
                {milestoneList.map((m, idx) => (
                  <div
                    key={m.id}
                    style={{
                      border: m.completed_at ? "1.5px solid #10b981" : "1px solid var(--border)",
                      background: m.completed_at ? "rgba(16, 185, 129, 0.1)" : "var(--surface)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "11px", fontWeight: 700, color: m.completed_at ? "#10b981" : "var(--muted)", textTransform: "uppercase" }}>
                        Stage {idx + 1}
                      </span>
                      <span
                        style={{
                          fontSize: "12px",
                          fontWeight: 700,
                          background: m.completed_at ? "rgba(16, 185, 129, 0.18)" : "var(--muted-bg)",
                          color: m.completed_at ? "#10b981" : "var(--text-secondary)",
                          padding: "2px 8px",
                          borderRadius: "12px",
                        }}
                      >
                        {m.percentage}%
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: "13px", lineHeight: "1.3", color: "var(--text)" }}>
                      {m.name}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: "auto",
                        paddingTop: "6px",
                        borderTop: "1px dashed var(--border)",
                        fontSize: "11px",
                      }}
                    >
                      <span style={{ textTransform: "capitalize", color: "var(--muted)" }}>
                        {m.trigger === "booking" ? "⚡ Booking" : "🏗 On-site"}
                      </span>
                      {m.completed_at ? (
                        <span style={{ color: "#059669", fontWeight: 600 }}>✓ Demands Issued</span>
                      ) : (
                        <span style={{ color: "#d97706", fontWeight: 500 }}>Pending</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* 4. Payment Milestones Schedule Table */}
          <Card
            title="Payment milestones schedule"
            actions={
              canWrite && (
                <Button size="sm" variant="primary" onClick={openAddMilestone}>
                  + Add milestone
                </Button>
              )
            }
          >
            <Table
              rows={milestoneList}
              empty="No billing milestones configured for this project."
              columns={[
                {
                  key: "seq",
                  header: "#",
                  render: (_item, index) => (
                    <span style={{ fontWeight: 700, color: "var(--muted)", fontSize: "12px" }}>
                      #{index + 1}
                    </span>
                  ),
                },
                {
                  key: "name",
                  header: "Milestone",
                  render: (item) => (
                    <div>
                      <strong style={{ display: "block" }}>{item.name}</strong>
                      <span className="muted small mono">{item.key}</span>
                    </div>
                  ),
                },
                {
                  key: "scope",
                  header: "Applies to",
                  render: (item) => <span>{milestoneScopeLabel(item)}</span>,
                },
                {
                  key: "percent",
                  header: "Allocation",
                  render: (item) => (
                    <div style={{ minWidth: "90px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "3px" }}>
                        <strong>{item.percentage}%</strong>
                      </div>
                      <div className="progress" style={{ height: "6px" }}>
                        <div style={{ width: `${Math.min(100, Number(item.percentage))}%` }} />
                      </div>
                    </div>
                  ),
                },
                {
                  key: "trigger",
                  header: "Trigger",
                  render: (item) => (
                    <Badge tone={item.trigger === "booking" ? "info" : "neutral"}>
                      {item.trigger === "booking" ? "⚡ On Booking" : "🏗 Construction"}
                    </Badge>
                  ),
                },
                {
                  key: "date",
                  header: "Planned target",
                  render: (item) => <LocalDate value={item.due_date} />,
                },
                {
                  key: "state",
                  header: "Status & action",
                  render: (item) =>
                    item.completed_at ? (
                      <Badge tone="success">✓ Complete</Badge>
                    ) : canWrite && item.trigger === "construction" ? (
                      <Button size="sm" variant="primary" onClick={() => setCompletingMilestone(item)}>
                        Complete & Issue Demands
                      </Button>
                    ) : (
                      <Badge tone="warning">Pending</Badge>
                    ),
                },
                ...(canWrite
                  ? [
                      {
                        key: "actions",
                        header: "",
                        render: (item: SalesMilestone) => (
                          <Button size="sm" onClick={() => editMilestone(item)}>
                            Edit
                          </Button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </Card>

          {/* 5. Buyer Demand Notes Workspace */}
          <Card
            title={`Buyer demand notes (${filteredNotes.length})`}
            actions={
              projectNotes.length > 0 ? (
                <span className="muted small">
                  Total billed: <strong><MoneyText value={totalDemanded.toFixed(2)} /></strong>
                </span>
              ) : undefined
            }
          >
            <div className="stack" style={{ gap: "12px" }}>
              {/* Filter Toolbar */}
              <div
                style={{
                  display: "flex",
                  gap: "10px",
                  flexWrap: "wrap",
                  alignItems: "center",
                  background: "var(--muted-bg)",
                  padding: "10px 12px",
                  borderRadius: "8px",
                }}
              >
                <div style={{ flex: "1 1 220px", minWidth: "180px" }}>
                  <Input
                    placeholder="Search buyer name or unit number…"
                    value={noteSearch}
                    onChange={(e) => setNoteSearch(e.target.value)}
                  />
                </div>
                <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
                  <Select
                    value={noteMilestoneFilter}
                    onChange={(e) => setNoteMilestoneFilter(e.target.value)}
                    options={[
                      { value: "all", label: "All milestones" },
                      ...milestoneList.map((m) => ({ value: m.key, label: `${m.name} (${m.percentage}%)` })),
                    ]}
                  />
                </div>
                <div className="row" style={{ gap: "4px" }}>
                  {(["all", "due", "partially_paid", "paid"] as const).map((st) => (
                    <Button
                      key={st}
                      size="sm"
                      variant={noteStatusFilter === st ? "primary" : "default"}
                      onClick={() => setNoteStatusFilter(st)}
                    >
                      {st === "all"
                        ? `All (${projectNotes.length})`
                        : st === "due"
                          ? `Due (${dueNotes.length})`
                          : st === "partially_paid"
                            ? `Partial (${partiallyPaidNotes.length})`
                            : `Paid (${paidNotes.length})`}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Demand Notes Table */}
              <Table
                rows={filteredNotes}
                empty={
                  projectNotes.length === 0
                    ? "No demand notes issued yet for this project. Demand notes are automatically created upon booking or when a construction milestone is completed."
                    : "No demand notes match your filter criteria."
                }
                columns={[
                  {
                    key: "buyer",
                    header: "Buyer / unit",
                    render: (note) => (
                      <div>
                        <strong style={{ display: "block" }}>{note.buyer_name}</strong>
                        <span className="badge" style={{ fontSize: "11px", marginTop: "2px" }}>
                          Unit {note.unit_number}
                        </span>
                      </div>
                    ),
                  },
                  {
                    key: "desc",
                    header: "Milestone",
                    render: (note) => <span>{note.description}</span>,
                  },
                  {
                    key: "principal",
                    header: "Principal",
                    render: (note) => <MoneyText value={note.principal_amount} />,
                  },
                  {
                    key: "tax",
                    header: "GST Tax",
                    render: (note) => <MoneyText value={note.tax_amount} />,
                  },
                  {
                    key: "total",
                    header: "Total Due",
                    render: (note) => (
                      <strong>
                        <MoneyText value={String(Number(note.principal_amount) + Number(note.tax_amount))} />
                      </strong>
                    ),
                  },
                  {
                    key: "due",
                    header: "Payment due",
                    render: (note) => <LocalDate value={note.due_at} />,
                  },
                  {
                    key: "state",
                    header: "Status",
                    render: (note) => <StatusBadge status={note.status} />,
                  },
                  {
                    key: "receipts",
                    header: "",
                    render: (note) => (
                      <div className="row" style={{ gap: "6px" }}>
                        {me.features?.pdf_exports !== false && (
                          <button
                            className="btn btn-sm"
                            onClick={() => void openAuthenticatedFile(api.sales.demandNotePdfUrl(note.id), `demand-note-${note.id}.pdf`)}
                          >
                            PDF
                          </button>
                        )}
                        <Button
                          size="sm"
                          variant={note.status === "paid" ? "default" : "primary"}
                          onClick={() => setSelectedNoteId(note.id)}
                        >
                          Collections / Receipts
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          </Card>
        </>
      )}

      {/* MODAL 1: Add / Edit Milestone */}
      {isMilestoneModalOpen && (
        <Modal
          title={editingMilestone ? `Edit Milestone · ${editingMilestone.name}` : "Add billing milestone"}
          onClose={() => setIsMilestoneModalOpen(false)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              saveMilestone.mutate(undefined);
            }}
          >
            {editingMilestone?.has_demand_notes && (
              <div className="warn" role="status">
                Demand notes have already been issued for this milestone. Milestone key, percentage, and trigger are locked for ledger integrity; label and planned date changes will apply to future demand notes.
              </div>
            )}
            {!editingMilestone && (
              <div style={{ background: "var(--muted-bg)", padding: "10px 12px", borderRadius: "6px", fontSize: "13px" }}>
                Current {form.scope === "project" ? "project/property" : form.scope === "unit" ? "unit" : "person"} allocation: <strong>{selectedScopePercentage.toFixed(1)}%</strong> of 100%.{" "}
                {100 - selectedScopePercentage > 0 ? (
                  <span>(Remaining to allocate: <strong>{(100 - selectedScopePercentage).toFixed(1)}%</strong>)</span>
                ) : selectedScopePercentage === 100 ? (
                  <span style={{ color: "#059669" }}>✓ Plan is fully allocated</span>
                ) : (
                  <span style={{ color: "#dc2626" }}>⚠ Exceeds 100% by {(selectedScopePercentage - 100).toFixed(1)}%</span>
                )}
              </div>
            )}
            <div className="grid grid-2">
              <Field label="Milestone name" hint="e.g. 5th Floor Slab Casting or Possession">
                <Input
                  placeholder="e.g. 5th Floor Slab Casting"
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    if (!editingMilestone && (!form.key || form.key === form.name.toLowerCase().replace(/[^a-z0-9]/g, "_"))) {
                      setForm({ ...form, name, key: name.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 32) });
                    } else {
                      setForm({ ...form, name });
                    }
                  }}
                  required
                />
              </Field>
              <Field label="Key identifier" hint="Unique machine key">
                <Input
                  placeholder="e.g. slab_5"
                  value={form.key}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })}
                  required
                />
              </Field>
            </div>
            <div className="grid grid-3">
              <Field label="Milestone scope" hint="Project/property applies to all booked units and buyers">
                <Select
                  value={form.scope}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, scope: e.target.value, unit_id: "", lead_id: "" })}
                  options={[
                    { value: "project", label: "Project / property (all buyers)" },
                    { value: "unit", label: "Individual unit" },
                    { value: "person", label: "Individual person" },
                  ]}
                />
              </Field>
              {form.scope === "unit" && (
                <Field label="Unit">
                  <Select
                    value={form.unit_id}
                    onChange={(e) => setForm({ ...form, unit_id: e.target.value })}
                    options={(units.data ?? []).map((unit) => ({ value: unit.id, label: `${unit.unit_number} · ${unit.unit_type}` }))}
                    placeholder="Select unit"
                    required
                  />
                </Field>
              )}
              {form.scope === "person" && (
                <Field label="Person">
                  <Select
                    value={form.lead_id}
                    onChange={(e) => setForm({ ...form, lead_id: e.target.value })}
                    options={(leads.data ?? []).filter((lead) => !lead.project_id || lead.project_id === project).map((lead) => ({ value: lead.id, label: lead.name }))}
                    placeholder="Select person"
                    required
                  />
                </Field>
              )}
              <Field label="Allocation percentage (%)">
                <Input
                  type="number"
                  min="0.01"
                  max="100"
                  step="0.01"
                  placeholder="e.g. 10.00"
                  value={form.percentage}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, percentage: e.target.value })}
                  required
                />
              </Field>
              <Field label="Trigger type">
                <Select
                  value={form.trigger}
                  disabled={!!editingMilestone?.has_demand_notes}
                  onChange={(e) => setForm({ ...form, trigger: e.target.value })}
                  options={[
                    { value: "construction", label: "Construction stage (on-site completion)" },
                    { value: "booking", label: "Booking stage (auto on booking)" },
                  ]}
                />
              </Field>
              <Field label="Sequence position">
                <Input
                  type="number"
                  step="1"
                  min="0"
                  value={form.position}
                  onChange={(e) => setForm({ ...form, position: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Target planned date" hint="Estimated target completion date">
              <Input
                type="date"
                value={form.due_date}
                onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                required={!editingMilestone}
              />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "8px", gap: "8px" }}>
              <Button type="button" onClick={() => setIsMilestoneModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" disabled={saveMilestone.isPending}>
                {saveMilestone.isPending ? "Saving…" : editingMilestone ? "Save changes" : "Create milestone"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: Confirm Milestone Completion & Demands Generation */}
      {completingMilestone && (
        <Modal
          title={`Complete milestone · ${completingMilestone.name}`}
          onClose={() => setCompletingMilestone(null)}
        >
          <div className="stack" style={{ gap: "14px" }}>
            <p style={{ margin: 0 }}>
              Completing <strong>{completingMilestone.name}</strong> ({completingMilestone.percentage}%) will issue demand notes for <strong>{milestoneScopeLabel(completingMilestone)}</strong> in <strong>{currentProject?.name}</strong>.
            </p>
            <div className="warn">
              Once demand notes are generated, the milestone percentage, trigger, and key are permanently locked to preserve accounting and ledger audit history.
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: "12px", gap: "8px" }}>
              <Button onClick={() => setCompletingMilestone(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={complete.isPending}
                onClick={() => complete.mutate(completingMilestone.id)}
              >
                {complete.isPending ? "Generating demands…" : "Confirm & Issue Demands"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 3: Demand Note Collections & Receipt Details */}
      {selectedNote && (
        <Modal
          title={`Demand note · ${selectedNote.buyer_name} (Unit ${selectedNote.unit_number})`}
          onClose={() => setSelectedNoteId(null)}
          wide
        >
          <div className="stack" style={{ gap: "16px" }}>
            {/* Header info badge */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                background: "var(--muted-bg)",
                padding: "10px 14px",
                borderRadius: "8px",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <div>
                <span className="muted small">Milestone stage: </span>
                <strong>{selectedNote.description}</strong>
              </div>
              <div>
                <span className="muted small">Due date: </span>
                <LocalDate value={selectedNote.due_at} />
              </div>
              <div>
                <StatusBadge status={selectedNote.status} />
              </div>
            </div>

            {/* Financial Overview Cards */}
            <div className="grid grid-4">
              <Stat label="Total Demanded" value={<MoneyText value={totalDue.toFixed(2)} />} onClick={() => setNoteTileModal("demanded")} />
              <Stat label="Approved Collections" value={<MoneyText value={approvedAmount.toFixed(2)} />} tone="success" onClick={() => setNoteTileModal("approved")} />
              <Stat
                label="Awaiting Review"
                value={<MoneyText value={awaitingReviewAmount.toFixed(2)} />}
                tone={awaitingReviewAmount > 0 ? "warning" : undefined}
                hint={awaitingReviewAmount > 0 ? "Pending verification" : "No pending receipts"}
                onClick={() => setNoteTileModal("awaiting")}
              />
              <Stat
                label="Remaining Balance"
                value={<MoneyText value={balance.toFixed(2)} />}
                tone={balance === 0 ? "success" : "danger"}
                hint={balance === 0 ? "Fully settled" : "Outstanding due"}
                onClick={() => setNoteTileModal("balance")}
              />
            </div>

            {/* Record Payment Form */}
            {canWrite && selectedNote.status !== "paid" && (
              <Card title="Record payment receipt">
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    receipt.mutate(undefined);
                  }}
                >
                  <div className="grid grid-3">
                    <Field
                      label="Amount received (₹)"
                      hint={
                        maxRecordable > 0 ? (
                          <button
                            type="button"
                            style={{
                              border: "none",
                              background: "none",
                              color: "var(--primary)",
                              cursor: "pointer",
                              padding: 0,
                              textDecoration: "underline",
                              fontSize: "11px",
                            }}
                            onClick={() => setReceiptForm({ ...receiptForm, amount: maxRecordable.toFixed(2) })}
                          >
                            Fill remaining balance (₹{maxRecordable.toFixed(2)})
                          </button>
                        ) : (
                          "Unreviewed receipts cover remaining balance"
                        )
                      }
                    >
                      <Input
                        type="number"
                        min="0.01"
                        max={maxRecordable}
                        step="0.01"
                        placeholder="e.g. 500000"
                        value={receiptForm.amount}
                        onChange={(e) => setReceiptForm({ ...receiptForm, amount: e.target.value })}
                        required
                      />
                    </Field>
                    <Field label="Payment method">
                      <Select
                        value={receiptForm.mode}
                        onChange={(e) => setReceiptForm({ ...receiptForm, mode: e.target.value })}
                        options={[
                          { value: "bank_transfer", label: "Bank Transfer (NEFT/RTGS/IMPS)" },
                          { value: "cheque", label: "Cheque" },
                          { value: "upi", label: "UPI" },
                          { value: "cash", label: "Cash" },
                          { value: "other", label: "Other" },
                        ]}
                      />
                    </Field>
                    <Field label="UTR / Instrument reference">
                      <Input
                        placeholder="e.g. UTR192837482"
                        value={receiptForm.reference}
                        onChange={(e) => setReceiptForm({ ...receiptForm, reference: e.target.value })}
                        required
                      />
                    </Field>
                  </div>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <Button
                      variant="primary"
                      disabled={receipt.isPending || maxRecordable <= 0}
                    >
                      {receipt.isPending ? "Recording…" : "Submit receipt for verification"}
                    </Button>
                  </div>
                </form>
              </Card>
            )}

            {/* Receipts History & Approvals */}
            <Card title="Payment receipt history & verification">
              <Table
                rows={receipts.data}
                empty="No payment receipts submitted for this demand note."
                columns={[
                  {
                    key: "date",
                    header: "Recorded",
                    render: (item) => <DateText value={item.paid_at} time />,
                  },
                  {
                    key: "amount",
                    header: "Amount",
                    render: (item) => <MoneyText value={item.amount} />,
                  },
                  {
                    key: "mode",
                    header: "Method",
                    render: (item) => item.mode.replace(/_/g, " "),
                  },
                  {
                    key: "ref",
                    header: "Reference",
                    render: (item) => <span className="mono">{item.reference}</span>,
                  },
                  {
                    key: "status",
                    header: "Status",
                    render: (item) => <StatusBadge status={item.status} />,
                  },
                  ...(canApprove
                    ? [
                        {
                          key: "decision",
                          header: "Accounting Review",
                          render: (item: NonNullable<typeof receipts.data>[number]) =>
                            item.status === "recorded" ? (
                              <div className="row" style={{ gap: "6px" }}>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={receiptDecision.isPending}
                                  onClick={() => receiptDecision.mutate({ id: item.id, approve: true })}
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={receiptDecision.isPending}
                                  onClick={() => receiptDecision.mutate({ id: item.id, approve: false })}
                                >
                                  Reject
                                </Button>
                              </div>
                            ) : (
                              <span className="muted small">
                                {item.status === "approved" ? "Approved" : "Rejected"}
                              </span>
                            ),
                        },
                      ]
                    : []),
                ]}
              />
            </Card>
          </div>
        </Modal>
      )}
      {noteTileModal && selectedNote && (
        <Modal
          title={
            noteTileModal === "demanded"
              ? "Total demanded breakdown"
              : noteTileModal === "approved"
                ? "Approved collections"
                : noteTileModal === "awaiting"
                  ? "Receipts awaiting review"
                  : "Remaining balance"
          }
          onClose={() => setNoteTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <KV
              items={[
                ["Buyer", selectedNote.buyer_name],
                ["Unit", selectedNote.unit_number],
                ["Principal", <MoneyText value={selectedNote.principal_amount} />],
                ["Tax / GST", <MoneyText value={selectedNote.tax_amount} />],
                ["Total demanded", <MoneyText value={totalDue.toFixed(2)} />],
                ["Approved collections", <MoneyText value={approvedAmount.toFixed(2)} />],
                ["Awaiting review", <MoneyText value={awaitingReviewAmount.toFixed(2)} />],
                ["Remaining balance", <MoneyText value={balance.toFixed(2)} />],
              ]}
            />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setNoteTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
      {billTileModal && (
        <Modal
          title={
            billTileModal === "clp"
              ? "CLP plan allocation"
              : billTileModal === "milestones"
                ? "Construction milestones"
                : billTileModal === "billed"
                  ? "Issued demand notes"
                  : "Settlement status"
          }
          onClose={() => setBillTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            {billTileModal === "clp" || billTileModal === "milestones" ? (
              <Table
                rows={milestoneList}
                empty="No milestones defined."
                columns={[
                  { key: "n", header: "Milestone", render: (m) => <strong>{m.name}</strong> },
                  { key: "p", header: "%", render: (m) => `${m.percentage}%` },
                  { key: "c", header: "Status", render: (m) => <Badge tone={m.completed_at ? "success" : "neutral"}>{m.completed_at ? "Completed" : "Pending"}</Badge> },
                ]}
              />
            ) : (
              <Table
                rows={projectNotes}
                empty="No demand notes issued."
                columns={[
                  { key: "b", header: "Buyer", render: (n) => <strong>{n.buyer_name}</strong> },
                  { key: "u", header: "Unit", render: (n) => n.unit_number },
                  { key: "amt", header: "Amount", render: (n) => <MoneyText value={String(Number(n.principal_amount) + Number(n.tax_amount))} /> },
                  { key: "st", header: "Status", render: (n) => <StatusBadge status={n.status} /> },
                ]}
              />
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button onClick={() => setBillTileModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
