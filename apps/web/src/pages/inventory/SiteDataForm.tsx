import { AREA_UNITS, INVENTORY_PROPERTY_TYPES, INVENTORY_STATUSES, LENGTH_UNITS, type Edge, type LandPlotData, type Measurement, type SiteData } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";

import { Button, Card, Field, Input, Select, TextArea } from "../../components/ui";
import { api } from "../../lib/api";

const AREA_OPTS = AREA_UNITS.map((u) => ({ value: u.key, label: u.label }));
const LENGTH_OPTS = LENGTH_UNITS.map((u) => ({ value: u.key, label: u.label }));

export function emptySiteData(type: SiteData["property_type"] = "land_plot"): SiteData {
  const common = { status: "available", source: {}, location: {} };
  if (type === "land_plot") return { ...common, property_type: "land_plot", cut_dimensions: [], edges: [] };
  if (type === "commercial_unit") return { ...common, property_type: "commercial_unit" };
  return { ...common, property_type: type };
}

/** Drops empty strings and incomplete measurements so the API receives only what was entered. */
export function normalizeSiteData(data: SiteData): SiteData {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk).filter((x) => x !== undefined);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if ("unit" in o && "value" in o && Object.keys(o).length === 2) return o.value === "" ? undefined : o;
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(o)) {
        const w = walk(val);
        if (w !== undefined && w !== "") out[k] = w;
      }
      return out;
    }
    return v;
  };
  const out = walk(data) as SiteData;
  if (out.property_type === "land_plot") {
    out.edges = (out.edges ?? []).filter((e) => e.name && e.length);
    out.cut_dimensions = (out.cut_dimensions ?? []).filter((e) => e.name && e.length);
  }
  const loc = out.location;
  if (loc.latitude !== undefined && loc.latitude !== null) loc.latitude = Number(loc.latitude);
  if (loc.longitude !== undefined && loc.longitude !== null) loc.longitude = Number(loc.longitude);
  return out;
}

function MeasureInput({
  label,
  hint,
  placeholder = "0.00",
  value,
  onChange,
  units,
}: {
  label: string;
  hint?: string;
  placeholder?: string;
  value?: Measurement | null;
  onChange: (m: Measurement | null) => void;
  units: { value: string; label: string }[];
}) {
  return (
    <Field label={label} hint={hint}>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <Input
          inputMode="decimal"
          placeholder={placeholder}
          value={value?.value ?? ""}
          onChange={(e) => onChange(e.target.value ? { value: e.target.value, unit: value?.unit ?? units[0]!.value } : null)}
        />
        <Select
          value={value?.unit ?? units[0]!.value}
          onChange={(e) => onChange({ value: value?.value ?? "", unit: e.target.value })}
          options={units}
          style={{ width: 140, flexShrink: 0 }}
        />
      </div>
    </Field>
  );
}

function EdgeList({
  title,
  subtitle,
  edges,
  onChange,
}: {
  title: string;
  subtitle: string;
  edges: Edge[];
  onChange: (e: Edge[]) => void;
}) {
  return (
    <Card
      title={title}
      actions={
        <Button size="sm" variant="primary" type="button" onClick={() => onChange([...edges, { name: "", length: { value: "", unit: "ft" } }])}>
          + Add edge
        </Button>
      }
    >
      <p className="section-lead">{subtitle}</p>
      {edges.length === 0 && <div className="empty">No entries added yet. Click “+ Add edge” to record individual boundaries.</div>}
      <div className="stack" style={{ gap: "10px" }}>
        {edges.map((e, i) => (
          <div key={i} className="filter-toolbar">
            <div style={{ flex: "1 1 180px", minWidth: "150px" }}>
              <Input placeholder="Side name (e.g. North, Front, Cut 1)" value={e.name} onChange={(ev) => onChange(edges.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} />
            </div>
            <div style={{ flex: "0 1 110px", minWidth: "90px" }}>
              <Input placeholder="Length" inputMode="decimal" value={e.length.value} onChange={(ev) => onChange(edges.map((x, j) => (j === i ? { ...x, length: { ...x.length, value: ev.target.value } } : x)))} />
            </div>
            <div style={{ flex: "0 1 100px", minWidth: "85px" }}>
              <Select value={e.length.unit} onChange={(ev) => onChange(edges.map((x, j) => (j === i ? { ...x, length: { ...x.length, unit: ev.target.value } } : x)))} options={LENGTH_OPTS} />
            </div>
            <div style={{ flex: "0 1 130px", minWidth: "110px" }}>
              <Input placeholder="Direction (e.g. NNE)" value={e.direction ?? ""} onChange={(ev) => onChange(edges.map((x, j) => (j === i ? { ...x, direction: ev.target.value } : x)))} />
            </div>
            <Button size="sm" variant="danger" type="button" onClick={() => onChange(edges.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function SiteDataForm({ value, onChange, lockType }: { value: SiteData; onChange: (d: SiteData) => void; lockType?: boolean }) {
  const properties = useQuery({ queryKey: ["properties", "picker"], queryFn: () => api.properties.list({ limit: 500 }) });
  const propertyId = value.location.property_id ?? "";
  const uploads = useQuery({ queryKey: ["map-uploads", propertyId], queryFn: () => api.maps.uploads(propertyId), enabled: !!propertyId });
  const docs = useQuery({ queryKey: ["documents", { property_id: propertyId }], queryFn: () => api.documents.list({ property_id: propertyId, limit: 500 }), enabled: !!propertyId });
  const set = (patch: Partial<SiteData>) => onChange({ ...value, ...patch } as SiteData);
  const setAny = (k: string, v: unknown) => onChange({ ...value, [k]: v } as SiteData);
  const setLoc = (k: string, v: unknown) => onChange({ ...value, location: { ...value.location, [k]: v } });
  const setSrc = (k: string, v: unknown) => onChange({ ...value, source: { ...value.source, [k]: v } });
  const d = value as SiteData & Record<string, unknown>;

  return (
    <div className="stack guided-form" style={{ gap: "18px" }}>
      <Card title="1. Site classification">
        <p className="section-lead">Choose the asset type and current availability status before entering dimensions.</p>
        <div className="grid grid-2">
          <Field label="Property type" hint="Determines which dimension and unit fields are shown below.">
            <Select
              disabled={lockType}
              value={value.property_type}
              onChange={(e) => onChange({ ...emptySiteData(e.target.value as SiteData["property_type"]), location: value.location, source: value.source, status: value.status })}
              options={INVENTORY_PROPERTY_TYPES}
            />
          </Field>
          <Field label="Inventory status" hint="Current market/allocation state (Available, Reserved, Sold, etc.).">
            <Select value={value.status} onChange={(e) => set({ status: e.target.value })} options={INVENTORY_STATUSES} />
          </Field>
        </div>
      </Card>

      <Card title="2. Location &amp; parent property">
        <p className="section-lead">Specify where this site is located and optionally link it to an existing CRM parcel.</p>
        <div className="grid grid-3">
          <Field label="Linked property" hint="Parent land parcel in CRM (enables linking its documents & maps).">
            <Select
              value={propertyId}
              onChange={(e) => setLoc("property_id", e.target.value || undefined)}
              placeholder="None (standalone site)"
              options={(properties.data?.items ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
            />
          </Field>
          <Field label="Project / layout name" hint="Name of the colony, township, or layout (e.g. Green Valley Phase 2).">
            <Input placeholder="e.g. Green Valley Phase 2" value={value.location.project_name ?? ""} onChange={(e) => setLoc("project_name", e.target.value)} />
          </Field>
          <Field label="Address" hint="Street, sector, village, or locality name.">
            <Input placeholder="e.g. Sector 4, Kolar Road, Bhopal" value={value.location.address ?? ""} onChange={(e) => setLoc("address", e.target.value)} />
          </Field>
          <Field label="Latitude" hint="Decimal degrees north/south (e.g. 23.2599).">
            <Input placeholder="e.g. 23.2599" inputMode="decimal" value={value.location.latitude ?? ""} onChange={(e) => setLoc("latitude", e.target.value === "" ? undefined : e.target.value)} />
          </Field>
          <Field label="Longitude" hint="Decimal degrees east/west (e.g. 77.4126).">
            <Input placeholder="e.g. 77.4126" inputMode="decimal" value={value.location.longitude ?? ""} onChange={(e) => setLoc("longitude", e.target.value === "" ? undefined : e.target.value)} />
          </Field>
          <Field label="Location description" hint="Nearby landmark or approach note (e.g. Opposite Central Park).">
            <Input placeholder="e.g. 200m from main highway" value={value.location.description ?? ""} onChange={(e) => setLoc("description", e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card title="3. Source &amp; map references">
        <p className="section-lead">Record the layout plan, survey document, or map label where these measurements originate.</p>
        <div className="grid grid-3">
          <Field label="Source document" hint="Select a document from the linked property.">
            <Select
              value={value.source.document_id ?? ""}
              onChange={(e) => setSrc("document_id", e.target.value || undefined)}
              placeholder={propertyId ? "None selected" : "Link a property first"}
              options={(docs.data?.items ?? []).filter((x) => !x.is_redacted).map((x) => ({ value: x.id, label: x.title ?? x.class_name }))}
            />
          </Field>
          <Field label="Source site map" hint="Uploaded layout/map file from the linked property.">
            <Select
              value={value.source.map_upload_id ?? ""}
              onChange={(e) => setSrc("map_upload_id", e.target.value || undefined)}
              placeholder={propertyId ? "None selected" : "Link a property first"}
              options={(uploads.data ?? []).map((u) => ({ value: u.id, label: u.filename }))}
            />
          </Field>
          <Field label="Page number" hint="Page in the PDF or multi-page layout (1 or higher).">
            <Input placeholder="e.g. 1" type="number" min={1} value={value.source.page_number ?? ""} onChange={(e) => setSrc("page_number", e.target.value ? Number(e.target.value) : undefined)} />
          </Field>
          <Field label="Label on map" hint="Exact text/number printed on the site map (e.g. P-14).">
            <Input placeholder="e.g. P-14" value={value.source.map_label ?? ""} onChange={(e) => setSrc("map_label", e.target.value)} />
          </Field>
          <Field label="Region reference" hint="Khasra, survey, block, or sector code.">
            <Input placeholder="e.g. Khasra 112/3" value={value.source.region_reference ?? ""} onChange={(e) => setSrc("region_reference", e.target.value)} />
          </Field>
          <Field label="Layout reference" hint="Drawing sheet or revision ID (e.g. Sheet A-02).">
            <Input placeholder="e.g. Layout Rev 3" value={value.source.layout_reference ?? ""} onChange={(e) => setSrc("layout_reference", e.target.value)} />
          </Field>
        </div>
      </Card>

      {value.property_type === "land_plot" && (
        <>
          <Card title="4. Plot dimensions (as recorded)">
            <p className="section-lead">Enter exact measurements from the plan. For irregular plots, record each edge and cut below instead of forcing length × width.</p>
            <div className="grid grid-3">
              <Field label="Plot label / number" hint="Official plot identifier (e.g. Plot 42-A).">
                <Input placeholder="e.g. Plot 42-A" value={value.plot_label ?? ""} onChange={(e) => set({ plot_label: e.target.value } as Partial<LandPlotData>)} />
              </Field>
              <MeasureInput label="Area" placeholder="e.g. 2400" hint="Total plot area in the recorded unit." value={value.area} onChange={(m) => setAny("area", m)} units={AREA_OPTS} />
              <MeasureInput label="Frontage" placeholder="e.g. 40" hint="Width of the plot facing the primary road." value={value.frontage} onChange={(m) => setAny("frontage", m)} units={LENGTH_OPTS} />
              <MeasureInput label="Length" placeholder="e.g. 60" hint="Plot depth (leave blank if irregular)." value={value.length} onChange={(m) => setAny("length", m)} units={LENGTH_OPTS} />
              <MeasureInput label="Width" placeholder="e.g. 40" hint="Plot width (leave blank if irregular)." value={value.width} onChange={(m) => setAny("width", m)} units={LENGTH_OPTS} />
              <Field label="Road type" hint="Surface or hierarchy (e.g. Paved, Sector Road, Corner).">
                <Input placeholder="e.g. Paved 2-lane road" value={value.road_access?.road_type ?? ""} onChange={(e) => setAny("road_access", { ...value.road_access, road_type: e.target.value })} />
              </Field>
              <MeasureInput label="Road width" placeholder="e.g. 12" hint="Width of the abutting access road." value={value.road_access?.road_width} onChange={(m) => setAny("road_access", { ...value.road_access, road_width: m })} units={LENGTH_OPTS} />
            </div>
          </Card>
          <EdgeList
            title="Boundary edges"
            subtitle="Record individual boundary lengths and compass directions for irregular or multi-sided plots."
            edges={value.edges}
            onChange={(e) => setAny("edges", e)}
          />
          <EdgeList
            title="Cut / setback dimensions"
            subtitle="Record any corner chamfers, road-widening cuts, or deductions."
            edges={value.cut_dimensions}
            onChange={(e) => setAny("cut_dimensions", e)}
          />
        </>
      )}

      {(value.property_type === "apartment" || value.property_type === "studio_flat" || value.property_type === "commercial_unit") && (
        <Card title="4. Unit details (as recorded)">
          <p className="section-lead">Enter unit identifiers, floor, and recorded area breakdown.</p>
          <div className="grid grid-3">
            <Field label="Unit number" hint="Flat, suite, or shop number (e.g. A-402).">
              <Input placeholder="e.g. A-402" value={(d.unit_number as string) ?? ""} onChange={(e) => setAny("unit_number", e.target.value)} />
            </Field>
            <Field label="Floor" hint="Floor level (e.g. Ground, 4th, Penthouse).">
              <Input placeholder="e.g. 4th" value={(d.floor as string) ?? ""} onChange={(e) => setAny("floor", e.target.value)} />
            </Field>
            <MeasureInput label="Total area" placeholder="e.g. 1450" hint="Overall recorded unit area." value={d.total_area as Measurement} onChange={(m) => setAny("total_area", m)} units={AREA_OPTS} />
            <MeasureInput label="Carpet area" placeholder="e.g. 1020" hint="Net usable floor area inside walls." value={d.carpet_area as Measurement} onChange={(m) => setAny("carpet_area", m)} units={AREA_OPTS} />
            <MeasureInput label="Built-up area" placeholder="e.g. 1220" hint="Carpet area plus wall thickness & balconies." value={d.built_up_area as Measurement} onChange={(m) => setAny("built_up_area", m)} units={AREA_OPTS} />
            {value.property_type !== "commercial_unit" ? (
              <>
                <MeasureInput label="Super built-up area" placeholder="e.g. 1450" hint="Built-up area plus proportionate common areas." value={d.super_built_up_area as Measurement} onChange={(m) => setAny("super_built_up_area", m)} units={AREA_OPTS} />
                <Field label="Rooms" hint="Number of bedrooms / main rooms.">
                  <Input placeholder="e.g. 3" type="number" min={0} value={(d.rooms as number | undefined) ?? ""} onChange={(e) => setAny("rooms", e.target.value === "" ? undefined : Number(e.target.value))} />
                </Field>
                <Field label="Bathrooms" hint="Number of bathrooms / washrooms.">
                  <Input placeholder="e.g. 2" type="number" min={0} value={(d.bathrooms as number | undefined) ?? ""} onChange={(e) => setAny("bathrooms", e.target.value === "" ? undefined : Number(e.target.value))} />
                </Field>
              </>
            ) : (
              <>
                <MeasureInput label="Frontage" placeholder="e.g. 25" hint="Shopfront or showroom width." value={d.frontage as Measurement} onChange={(m) => setAny("frontage", m)} units={LENGTH_OPTS} />
                <Field label="Access" hint="Entry type (e.g. Main Atrium, High Street).">
                  <Input placeholder="e.g. High Street frontage" value={(d.access as string) ?? ""} onChange={(e) => setAny("access", e.target.value)} />
                </Field>
                <Field label="Usage type" hint="Intended commercial use (e.g. Retail, Office, F&B).">
                  <Input placeholder="e.g. Retail / Office" value={(d.usage_type as string) ?? ""} onChange={(e) => setAny("usage_type", e.target.value)} />
                </Field>
              </>
            )}
          </div>
        </Card>
      )}

      <Card title="Additional notes">
        <p className="section-lead">Optional remarks, encumbrances, or verification context for the approver.</p>
        <Field label="Notes" hint="Visible to reviewers during approval.">
          <TextArea placeholder="Add any observations, corner-plot notes, or special conditions…" value={value.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </Card>
    </div>
  );
}
