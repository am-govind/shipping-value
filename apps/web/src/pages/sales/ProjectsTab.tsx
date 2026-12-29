import { addMoney, P, formatMoney, formatMoneyCompact, type SalesBroker, type SalesDemandNote, type SalesMilestone, type SalesReceipt, type SalesUnit } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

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
  Select,
  Stat,
  StatusBadge,
  Table,
  useAction,
} from "../../components/ui";
import { api, openAuthenticatedFile } from "../../lib/api";
import { useCan, useMe } from "../../lib/auth";
import { LocalDate } from "./LocalDate";

export function Projects({ canWrite, canConvert }: { canWrite: boolean; canConvert: boolean }) {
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
                value={<MoneyText value={addMoney(selectedUnit.base_price, selectedUnit.plc_charges || "0")} />}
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
                          <MoneyText value={addMoney(note.principal_amount, note.tax_amount)} />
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
                  ["Total unit value", <MoneyText value={addMoney(selectedUnit.base_price, selectedUnit.plc_charges || "0")} />],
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
