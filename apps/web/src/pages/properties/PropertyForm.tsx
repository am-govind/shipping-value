import { AREA_UNITS, LAND_TYPES, LENGTH_UNITS, PROPERTY_STATUSES, ROAD_ACCESS, TITLE_STATUSES, type Property } from "@landcrm/domain";
import { useState } from "react";

import { GeoPicker, type GeoValue } from "../../components/GeoPicker";
import { Button, clean, Field, Input, Modal, Select, TextArea, useAction, useForm } from "../../components/ui";
import { api } from "../../lib/api";

const DECIMAL = /^\d+(\.\d+)?$/;
const COORD = /^-?\d+(\.\d+)?$/;

export function PropertyForm({ property, onClose, onSaved }: { property?: Property; onClose: () => void; onSaved?: (p: Property) => void }) {
  const [v, set, setValues] = useForm({
    name: property?.name ?? "",
    land_type: property?.land_type ?? "agricultural",
    status: property?.status ?? "prospect",
    survey_number: property?.survey_number ?? "",
    khasra_number: property?.khasra_number ?? "",
    khata_number: property?.khata_number ?? "",
    address: property?.address ?? "",
    pincode: property?.pincode ?? "",
    latitude: property?.latitude ?? "",
    longitude: property?.longitude ?? "",
    area_value: property?.area_value ?? "",
    area_unit: property?.area_unit ?? "acre",
    land_use: property?.land_use ?? "",
    road_access: property?.road_access ?? "unknown",
    road_frontage_value: property?.road_frontage_value ?? "",
    road_frontage_unit: property?.road_frontage_unit ?? "ft",
    title_status: property?.title_status ?? "unknown",
    notes: property?.notes ?? "",
  });
  const [geo, setGeo] = useState<GeoValue>({
    state_id: property?.state_id ?? undefined,
    district_id: property?.district_id ?? undefined,
    tehsil_id: property?.tehsil_id ?? undefined,
    village_id: property?.village_id ?? undefined,
  });
  const [error, setError] = useState<string | null>(null);
  const [geoLookupLoading, setGeoLookupLoading] = useState(false);
  const [geoLookupMsg, setGeoLookupMsg] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  async function lookupCoordinatesFromOsm() {
    const query = [v.address, v.pincode, v.name]
      .map((part) => String(part ?? "").trim())
      .filter(Boolean)
      .join(", ");
    if (!query) {
      setGeoLookupMsg({ tone: "error", text: "Enter an address, PIN code, or property name first." });
      return;
    }
    setGeoLookupLoading(true);
    setGeoLookupMsg(null);
    try {
      let match: { lat: number; lon: number; label: string } | null = null;
      try {
        const apiHits = await api.maps.geocode(query);
        if (apiHits.length > 0) {
          match = {
            lat: Number(apiHits[0]!.latitude),
            lon: Number(apiHits[0]!.longitude),
            label: apiHits[0]!.label,
          };
        }
      } catch {
        // Fall through to direct OSM Nominatim lookup
      }
      if (!match) {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`);
        if (res.ok) {
          const data = (await res.json()) as { display_name: string; lat: string; lon: string }[];
          if (data.length > 0) {
            match = {
              lat: Number(data[0]!.lat),
              lon: Number(data[0]!.lon),
              label: data[0]!.display_name,
            };
          }
        }
      }
      if (!match || !Number.isFinite(match.lat) || !Number.isFinite(match.lon)) {
        setGeoLookupMsg({
          tone: "error",
          text: "No matching location found on OpenStreetMap. Try a more specific address or tag it on the GIS Map.",
        });
        return;
      }
      setValues((prev) => ({
        ...prev,
        latitude: match!.lat.toFixed(6),
        longitude: match!.lon.toFixed(6),
      }));
      setGeoLookupMsg({ tone: "info", text: `Filled from OSM: ${match.label}` });
    } catch {
      setGeoLookupMsg({ tone: "error", text: "Could not reach OpenStreetMap lookup. Please try again." });
    } finally {
      setGeoLookupLoading(false);
    }
  }

  const save = useAction(
    async () => {
      const { status, ...rest } = v;
      const body: Record<string, unknown> = { ...clean(rest), ...geo };
      if (!v.area_value) delete body.area_unit;
      if (!v.road_frontage_value) delete body.road_frontage_unit;
      if (property) return api.properties.update(property.id, { ...body, status });
      return api.properties.create(body);
    },
    { invalidate: [["properties"], ["map-pins"]], success: property ? "Property updated" : "Property created", onSuccess: (p) => { onSaved?.(p); onClose(); } },
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    for (const [k, re] of [["area_value", DECIMAL], ["road_frontage_value", DECIMAL], ["latitude", COORD], ["longitude", COORD]] as const) {
      if (v[k] && !re.test(String(v[k]))) return setError(`${k.replace(/_/g, " ")} must be a plain number`);
    }
    setError(null);
    save.mutate(undefined);
  }

  return (
    <Modal title={property ? `Edit ${property.code}` : "New property"} onClose={onClose} wide>
      <form className="stack" style={{ gap: 18 }} onSubmit={submit}>
        <div className="stack" style={{ gap: 12 }}>
          <div className={property ? "grid grid-3" : "grid grid-2"}>
            <Field label="Property name"><Input required placeholder="e.g. Kolar Highway Parcel 04" value={v.name} onChange={set("name")} /></Field>
            <Field label="Land type"><Select value={v.land_type} onChange={set("land_type")} options={LAND_TYPES} /></Field>
            {property && <Field label="Status"><Select value={v.status} onChange={set("status")} options={PROPERTY_STATUSES} /></Field>}
          </div>
          <GeoPicker value={geo} onChange={setGeo} />
          <div className="grid grid-3">
            <Field label="Address"><Input placeholder="Locality, road, or landmark" value={v.address} onChange={set("address")} /></Field>
            <Field label="PIN code"><Input placeholder="e.g. 462042" value={v.pincode} onChange={set("pincode")} /></Field>
            <Field label="Land use"><Input placeholder="e.g. Residential / Mixed" value={v.land_use} onChange={set("land_use")} /></Field>
          </div>
        </div>

        <div className="stack" style={{ gap: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div className="small bold muted" style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}>
              Revenue records &amp; coordinates
            </div>
            <Button type="button" size="sm" disabled={geoLookupLoading} onClick={lookupCoordinatesFromOsm}>
              {geoLookupLoading ? "Looking up OSM…" : "Lookup coordinates from OSM"}
            </Button>
          </div>
          <div className="grid grid-3">
            <Field label="Survey number"><Input value={v.survey_number} onChange={set("survey_number")} /></Field>
            <Field label="Khasra number"><Input value={v.khasra_number} onChange={set("khasra_number")} /></Field>
            <Field label="Khata number"><Input value={v.khata_number} onChange={set("khata_number")} /></Field>
          </div>
          <div className="grid grid-2">
            <Field label="Latitude" hint="Filled automatically from an approved boundary if left empty"><Input inputMode="decimal" placeholder="e.g. 23.1685" value={v.latitude} onChange={set("latitude")} /></Field>
            <Field label="Longitude" hint="Optional if drawing boundary later"><Input inputMode="decimal" placeholder="e.g. 77.4126" value={v.longitude} onChange={set("longitude")} /></Field>
          </div>
          {geoLookupMsg && (
            <div className="small" style={{ color: geoLookupMsg.tone === "error" ? "var(--danger)" : "var(--muted)" }}>
              {geoLookupMsg.text}
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
          <div className="small bold muted" style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Measurements, access &amp; title
          </div>
          <div className="grid grid-2">
            <Field label="Area (as recorded)"><Input inputMode="decimal" placeholder="e.g. 2.5" value={v.area_value} onChange={set("area_value")} /></Field>
            <Field label="Area unit" hint="Regional units are stored as entered and never converted">
              <Select value={v.area_unit} onChange={set("area_unit")} options={AREA_UNITS.map((u) => ({ value: u.key, label: u.label }))} />
            </Field>
          </div>
          <div className="grid grid-4">
            <Field label="Road frontage"><Input inputMode="decimal" placeholder="e.g. 60" value={v.road_frontage_value} onChange={set("road_frontage_value")} /></Field>
            <Field label="Frontage unit"><Select value={v.road_frontage_unit} onChange={set("road_frontage_unit")} options={LENGTH_UNITS.map((u) => ({ value: u.key, label: u.label }))} /></Field>
            <Field label="Road access"><Select value={v.road_access} onChange={set("road_access")} options={ROAD_ACCESS} /></Field>
            <Field label="Title status"><Select value={v.title_status} onChange={set("title_status")} options={TITLE_STATUSES} /></Field>
          </div>
        </div>

        <Field label="Notes"><TextArea placeholder="Any observations, encumbrances, or site remarks…" value={v.notes} onChange={set("notes")} /></Field>
        {error && <div className="error-text">{error}</div>}
        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save property"}</Button>
        </div>
      </form>
    </Modal>
  );
}
