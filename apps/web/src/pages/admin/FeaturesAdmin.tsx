import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { Badge, Button, Card, Empty, Input, LoadingState, Select, Stat, Table, useAction } from "../../components/ui";
import { api } from "../../lib/api";
import { useMe } from "../../lib/auth";

interface FeatureDefinition {
  key: string;
  name: string;
  category: string;
  description: string;
  defaultEnabled: boolean;
}

const FEATURE_CATALOG: FeatureDefinition[] = [
  {
    key: "messaging",
    name: "Team Messaging & Deal Discuss",
    category: "Collaboration",
    description: "Enables organization chat rooms, file & image sharing, @mention notifications, and automated Deal Discuss bot posts.",
    defaultEnabled: true,
  },
  {
    key: "custom_workflows",
    name: "Custom Workflow Authoring",
    category: "Workflows & Automation",
    description: "Allows tenant administrators to create, version, and publish custom deal workflow templates for their organization.",
    defaultEnabled: true,
  },
  {
    key: "partner_portal",
    name: "Channel Partner Portal",
    category: "Sales & Portals",
    description: "Enables the external broker self-service portal for lead submission, 90-day attribution tracking, live inventory, and commissions.",
    defaultEnabled: true,
  },
  {
    key: "project_sales",
    name: "Project Sales & CLP Billing",
    category: "Sales & Portals",
    description: "Enables post-acquisition project sales, unit inventory, leads, reservations, bookings, and construction-linked billing.",
    defaultEnabled: true,
  },
  {
    key: "pdf_exports",
    name: "Branded PDF Exports",
    category: "Exports & Analytics",
    description: "Enables one-click branded PDF exports for CLP Demand Notes, Deal Investment Memos, and Due Diligence Checklists.",
    defaultEnabled: true,
  },
  {
    key: "deal_scoring",
    name: "Deal Scoring & Models",
    category: "Exports & Analytics",
    description: "Enables automated deal scoring, score breakdowns, and configurable scoring weights in administration.",
    defaultEnabled: true,
  },
  {
    key: "gis_maps",
    name: "GIS Maps & Geometry",
    category: "GIS & Field Operations",
    description: "Enables the interactive GIS Map, map file uploads (GeoJSON/KML/PDF/images), parcel boundary tracing, and map layers.",
    defaultEnabled: true,
  },
  {
    key: "whatsapp_automation",
    name: "WhatsApp Automation & Billing",
    category: "Sales & Portals",
    description: "Enables Meta Cloud API 1:1 WhatsApp chat, templates, broadcasts, visual chatflows, and credit billing.",
    defaultEnabled: true,
  },
  {
    key: "field_operations",
    name: "Field Ops (Visits, Inventory & Sync)",
    category: "GIS & Field Operations",
    description: "Enables field site visits, site inventory capture/approvals, and offline mobile synchronization.",
    defaultEnabled: true,
  },
];

export function FeaturesAdmin() {
  const me = useMe();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tenants = useQuery({ queryKey: ["admin-tenants"], queryFn: api.admin.tenants });

  const allTenants = tenants.data ?? [];
  const paramTenant = params.get("tenant") ?? "";
  const [selectedTenantId, setSelectedTenantId] = useState(paramTenant || me.tenant_id || "");
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | "on" | "off">("all");

  useEffect(() => {
    if (paramTenant && allTenants.some((t) => t.id === paramTenant)) {
      setSelectedTenantId(paramTenant);
    } else if (me.tenant_id && allTenants.some((t) => t.id === me.tenant_id) && !paramTenant) {
      setSelectedTenantId(me.tenant_id);
    } else if (!selectedTenantId && allTenants.length > 0) {
      setSelectedTenantId(allTenants[0]!.id);
    }
  }, [paramTenant, me.tenant_id, allTenants, selectedTenantId]);

  const selectedTenant = allTenants.find((t) => t.id === selectedTenantId) ?? allTenants[0] ?? null;

  const setTenantFeatures = useAction(
    ({ tenantId, features }: { tenantId: string; features: Record<string, boolean> }) =>
      api.admin.setTenantFeatures(tenantId, features),
    {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: ["admin-tenants"] });
        void qc.invalidateQueries({ queryKey: ["me"] });
      },
      success: "Feature settings updated",
    },
  );

  if (tenants.isLoading) return <LoadingState label="Loading tenant features…" />;
  if (!selectedTenant) return <Empty>No tenants found. Create a tenant first under System & Governance → Tenants.</Empty>;

  const rawFeatures = (selectedTenant.settings?.features as Record<string, boolean> | undefined) ?? {};
  const isEnabled = (f: FeatureDefinition) => (f.key in rawFeatures ? Boolean(rawFeatures[f.key]) : f.defaultEnabled);

  const enabledCount = FEATURE_CATALOG.filter(isEnabled).length;
  const disabledCount = FEATURE_CATALOG.length - enabledCount;

  const qLower = search.trim().toLowerCase();
  const filtered = FEATURE_CATALOG.filter((f) => {
    const on = isEnabled(f);
    if (stateFilter === "on" && !on) return false;
    if (stateFilter === "off" && on) return false;
    if (qLower && !`${f.name} ${f.key} ${f.category} ${f.description}`.toLowerCase().includes(qLower)) return false;
    return true;
  });

  function toggleFeature(key: string, nextValue: boolean) {
    if (!selectedTenant) return;
    setTenantFeatures.mutate({ tenantId: selectedTenant.id, features: { [key]: nextValue } });
  }

  function setAll(nextValue: boolean) {
    if (!selectedTenant) return;
    const payload: Record<string, boolean> = {};
    for (const f of FEATURE_CATALOG) payload[f.key] = nextValue;
    setTenantFeatures.mutate({ tenantId: selectedTenant.id, features: payload });
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Card
        title="Tenant Feature Management"
        actions={
          <div className="row" style={{ gap: 8 }}>
            <Button size="sm" disabled={setTenantFeatures.isPending} onClick={() => setAll(true)}>
              Enable all
            </Button>
            <Button size="sm" disabled={setTenantFeatures.isPending} onClick={() => setAll(false)}>
              Disable all
            </Button>
          </div>
        }
      >
        <div className="stack" style={{ gap: 14 }}>
          <p className="section-lead" style={{ margin: 0 }}>
            Control which platform capabilities are enabled for each organization. Changes take effect immediately for all users in the selected tenant.
          </p>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ minWidth: 260, flex: "1 1 280px" }}>
              <Select
                aria-label="Select tenant"
                value={selectedTenant.id}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedTenantId(nextId);
                  setParams({ tab: "features", tenant: nextId });
                }}
                options={allTenants.map((t) => ({
                  value: t.id,
                  label: `${t.name} (${t.slug})${t.is_active ? "" : " — Inactive"}`,
                }))}
              />
            </div>
            <Badge tone={selectedTenant.is_active ? "success" : "danger"}>
              {selectedTenant.is_active ? "Active tenant" : "Inactive tenant"}
            </Badge>
          </div>
        </div>
      </Card>

      <div className="grid grid-3">
        <Stat label="Enabled Features" value={enabledCount} tone="success" hint={`Active for ${selectedTenant.name}`} />
        <Stat label="Disabled Features" value={disabledCount} tone={disabledCount > 0 ? "warning" : "neutral"} hint="Hidden from tenant UI & API" />
        <Stat label="Total Flags" value={FEATURE_CATALOG.length} tone="neutral" hint="Platform feature catalog" />
      </div>

      <Card title={`Feature list (${filtered.length})`}>
        <div className="stack" style={{ gap: 12 }}>
          <div className="filter-toolbar">
            <div style={{ flex: "1 1 240px", minWidth: 200 }}>
              <Input
                placeholder="Search features by name, key, or category…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="row" style={{ gap: 4 }}>
              {(["all", "on", "off"] as const).map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={stateFilter === st ? "primary" : "default"}
                  onClick={() => setStateFilter(st)}
                >
                  {st === "all" ? `All (${FEATURE_CATALOG.length})` : st === "on" ? `On (${enabledCount})` : `Off (${disabledCount})`}
                </Button>
              ))}
            </div>
          </div>

          <Table
            rows={filtered}
            empty="No features match your filter."
            columns={[
              {
                key: "name",
                header: "Feature",
                render: (f) => (
                  <div className="stack" style={{ gap: 4 }}>
                    <div className="row" style={{ gap: 8, alignItems: "center" }}>
                      <strong>{f.name}</strong>
                      <Badge tone="neutral">{f.category}</Badge>
                    </div>
                    <span className="mono muted small">{f.key}</span>
                  </div>
                ),
              },
              {
                key: "desc",
                header: "Description",
                render: (f) => <span className="muted small">{f.description}</span>,
              },
              {
                key: "status",
                header: "Status",
                render: (f) => (isEnabled(f) ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Off</Badge>),
              },
              {
                key: "toggle",
                header: "Access",
                align: "right",
                render: (f) => {
                  const on = isEnabled(f);
                  return (
                    <div className="row" style={{ justifyContent: "flex-end", gap: 4, flexWrap: "nowrap" }}>
                      <Button
                        size="sm"
                        variant={on ? "primary" : "default"}
                        disabled={setTenantFeatures.isPending || on}
                        onClick={() => toggleFeature(f.key, true)}
                      >
                        On
                      </Button>
                      <Button
                        size="sm"
                        variant={!on ? "danger" : "default"}
                        disabled={setTenantFeatures.isPending || !on}
                        onClick={() => toggleFeature(f.key, false)}
                      >
                        Off
                      </Button>
                    </div>
                  );
                },
              },
            ]}
          />
        </div>
      </Card>
    </div>
  );
}
