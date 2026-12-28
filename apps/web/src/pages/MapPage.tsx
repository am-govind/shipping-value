import {
  formatMoney,
  formatMoneyCompact,
  humanize,
  LAND_TYPES,
  P,
  PROPERTY_STATUS_COLORS,
  PROPERTY_STATUSES,
  ROAD_ACCESS,
  TITLE_STATUSES,
  type MapPin,
  type Property,
} from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { MapView } from "../components/MapView";
import { Badge, Button, Card, Input, KV, Modal, PageHeader, Select, Stat, StatusBadge, Table, useAction } from "../components/ui";
import { api } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { loadUserPrefs } from "../lib/prefs";

interface PlaceCandidate {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

function pinPrice(pin: MapPin): number | null {
  const raw = pin.negotiated_price ?? pin.expected_price ?? pin.asking_price;
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function pinPriceRaw(pin: MapPin): string | null {
  return pin.negotiated_price ?? pin.expected_price ?? pin.asking_price ?? null;
}

function areaInAcres(p: Property | undefined): number | null {
  if (!p) return null;
  if (p.area_sqm_derived) return Number(p.area_sqm_derived) / 4046.86;
  const v = Number(p.area_value);
  if (!v) return null;
  if (p.area_unit === "acre") return v;
  if (p.area_unit === "hectare") return (v * 10000) / 4046.86;
  if (p.area_unit === "sqft") return (v * 0.092903) / 4046.86;
  if (p.area_unit === "sqyd") return (v * 0.836127) / 4046.86;
  if (p.area_unit === "sqm") return v / 4046.86;
  return null;
}

export function MapPage() {
  const navigate = useNavigate();
  const me = useMe();
  const canWriteProperty = useCan()(P.PROPERTY_WRITE);
  const [tagMode, setTagMode] = useState(false);
  const [tagPropertyId, setTagPropertyId] = useState("");
  const [pendingTagCoords, setPendingTagCoords] = useState<[number, number] | null>(null);
  const [status, setStatus] = useState("");
  const [landType, setLandType] = useState("");
  const [titleStatus, setTitleStatus] = useState("");
  const [roadAccess, setRoadAccess] = useState("");
  const [propQuery, setPropQuery] = useState("");
  const [minAcres, setMinAcres] = useState("");
  const [maxAcres, setMaxAcres] = useState("");
  const [minBudget, setMinBudget] = useState("");
  const [maxBudget, setMaxBudget] = useState("");
  const [boundaryOnly, setBoundaryOnly] = useState(false);
  const [dealOnly, setDealOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [basemap, setBasemap] = useState<"street" | "satellite">(() => loadUserPrefs(me.id).defaultBasemap);
  const [selected, setSelected] = useState<MapPin | null>(null);
  const [mapCenter, setMapCenter] = useState<[number, number] | null>(null);

  const [placeQuery, setPlaceQuery] = useState("");
  const [radiusKm, setRadiusKm] = useState("5");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceCandidate[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [focusPlace, setFocusPlace] = useState<{ lng: number; lat: number; label: string } | null>(null);
  const skipNextSuggest = useRef(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  useEffect(() => {
    if (skipNextSuggest.current) {
      skipNextSuggest.current = false;
      return;
    }
    const q = placeQuery.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setSuggestOpen(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as PlaceCandidate[];
        setSuggestions(data);
        setSuggestOpen(data.length > 0);
      } catch {
        // Ignore aborted or transient autocomplete errors while typing
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [placeQuery]);

  const [tileModal, setTileModal] = useState<"all" | "boundaries" | "deals" | null>(null);
  const pins = useQuery({ queryKey: ["map-pins", status], queryFn: () => api.properties.mapPins({ status: status ? [status] : undefined }) });
  const propsList = useQuery({ queryKey: ["properties", "map-meta"], queryFn: () => api.properties.list({ limit: 500 }) });
  const parcels = useQuery({ queryKey: ["map-layers"], queryFn: api.reports.mapLayers });

  const propById = useMemo(() => {
    const map = new Map<string, Property>();
    for (const p of propsList.data?.items ?? []) map.set(p.id, p);
    return map;
  }, [propsList.data]);

  const taggableProperties = useMemo(() => {
    const items = [...(propsList.data?.items ?? [])];
    items.sort((a, b) => {
      const aMissing = a.latitude && a.longitude ? 1 : 0;
      const bMissing = b.latitude && b.longitude ? 1 : 0;
      if (aMissing !== bMissing) return aMissing - bMissing;
      return a.code.localeCompare(b.code);
    });
    return items;
  }, [propsList.data]);

  const saveTag = useAction(
    async ({ propertyId, lng, lat }: { propertyId: string; lng: number; lat: number }) =>
      api.properties.update(propertyId, {
        latitude: lat.toFixed(6),
        longitude: lng.toFixed(6),
      }),
    {
      invalidate: [["map-pins"], ["map-layers"], ["properties"]],
      success: "Property coordinates saved on map",
      onSuccess: () => setPendingTagCoords(null),
    },
  );

  const filteredPins = useMemo(() => {
    const rawPins = pins.data ?? [];
    const qLower = propQuery.trim().toLowerCase();
    const minA = minAcres ? Number(minAcres) : null;
    const maxA = maxAcres ? Number(maxAcres) : null;
    const minB = minBudget ? Number(minBudget) : null;
    const maxB = maxBudget ? Number(maxBudget) : null;

    return rawPins.filter((pin) => {
      const prop = propById.get(pin.property_id);
      if (landType && prop?.land_type !== landType) return false;
      if (titleStatus && prop?.title_status !== titleStatus) return false;
      if (roadAccess && prop?.road_access !== roadAccess) return false;
      if (boundaryOnly && !pin.has_geometry) return false;
      if (dealOnly && !pin.deal_id) return false;
      if (minA !== null || maxA !== null) {
        const acres = areaInAcres(prop);
        if (acres === null) return false;
        if (minA !== null && acres < minA) return false;
        if (maxA !== null && acres > maxA) return false;
      }
      if (minB !== null || maxB !== null) {
        const price = pinPrice(pin);
        if (price === null) return false;
        if (minB !== null && price < minB) return false;
        if (maxB !== null && price > maxB) return false;
      }
      if (qLower) {
        const haystack = [
          pin.name,
          pin.code,
          pin.deal_stage_name,
          prop?.survey_number,
          prop?.khasra_number,
          prop?.address,
          prop?.pincode,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(qLower)) return false;
      }
      return true;
    });
  }, [pins.data, propById, landType, titleStatus, roadAccess, boundaryOnly, dealOnly, minAcres, maxAcres, minBudget, maxBudget, propQuery]);

  const budgetBounds = useMemo(() => {
    const prices = (pins.data ?? []).map(pinPrice).filter((p): p is number => p !== null && p > 0);
    const rawMax = prices.length > 0 ? Math.max(...prices) : 100_000_000;
    const step = rawMax <= 5_000_000 ? 100_000 : rawMax <= 25_000_000 ? 500_000 : rawMax <= 100_000_000 ? 1_000_000 : 2_500_000;
    const max = Math.max(step * 10, Math.ceil(rawMax / step) * step);
    return { min: 0, max, step };
  }, [pins.data]);

  const sliderMinVal = minBudget ? Math.max(budgetBounds.min, Math.min(Number(minBudget), budgetBounds.max)) : budgetBounds.min;
  const sliderMaxVal = maxBudget ? Math.min(budgetBounds.max, Math.max(Number(maxBudget), budgetBounds.min)) : budgetBounds.max;
  const minPct = ((sliderMinVal - budgetBounds.min) / (budgetBounds.max - budgetBounds.min)) * 100;
  const maxPct = ((sliderMaxVal - budgetBounds.min) / (budgetBounds.max - budgetBounds.min)) * 100;

  const budgetSummaryLabel = useMemo(() => {
    if (!minBudget && !maxBudget) return "Any budget";
    if (minBudget && maxBudget) return `${formatMoneyCompact(minBudget)} – ${formatMoneyCompact(maxBudget)}`;
    if (minBudget) return `${formatMoneyCompact(minBudget)}+`;
    return `Up to ${formatMoneyCompact(maxBudget)}`;
  }, [minBudget, maxBudget]);

  const budgetPresets = [
    { label: "Any", min: "", max: "" },
    { label: "≤ ₹50L", min: "", max: "5000000" },
    { label: "₹50L – ₹2Cr", min: "5000000", max: "20000000" },
    { label: "₹2Cr – ₹5Cr", min: "20000000", max: "50000000" },
    { label: "₹5Cr+", min: "50000000", max: "" },
  ];

  const approvedBoundaryCount = filteredPins.filter((p) => p.has_geometry).length;
  const activeDealCount = filteredPins.filter((p) => !!p.deal_id).length;
  const activeFilterCount = [status, landType, titleStatus, roadAccess, propQuery, minAcres, maxAcres, minBudget, maxBudget, boundaryOnly, dealOnly].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0;

  const focusLocation = useMemo(
    () => (focusPlace ? { ...focusPlace, radiusKm: Number(radiusKm) || 5 } : null),
    [focusPlace, radiusKm],
  );

  const nearbyPins = useMemo(() => {
    if (!focusLocation) return [];
    return filteredPins
      .map((pin) => ({
        pin,
        prop: propById.get(pin.property_id),
        dist: distanceKm(focusLocation.lat, focusLocation.lng, Number(pin.latitude), Number(pin.longitude)),
      }))
      .filter((x) => Number.isFinite(x.dist) && x.dist <= focusLocation.radiusKm)
      .sort((a, b) => a.dist - b.dist);
  }, [filteredPins, propById, focusLocation]);

  const nearestFallback = useMemo(() => {
    const allPins = pins.data ?? [];
    if (allPins.length === 0) return null;

    const noMatchesInRadius = !!focusLocation && nearbyPins.length === 0;
    const noMatchesFromFilters = !focusLocation && hasFilters && filteredPins.length === 0;
    if (!noMatchesInRadius && !noMatchesFromFilters) return null;

    const refLngLat: [number, number] = focusLocation
      ? [focusLocation.lng, focusLocation.lat]
      : (mapCenter ?? [78.9629, 22.5937]);

    const pool = filteredPins.length > 0 ? filteredPins : allPins;
    let best: { pin: MapPin; prop: Property | undefined; dist: number } | null = null;
    for (const pin of pool) {
      const dist = distanceKm(refLngLat[1], refLngLat[0], Number(pin.latitude), Number(pin.longitude));
      if (!Number.isFinite(dist)) continue;
      if (!best || dist < best.dist) {
        best = { pin, prop: propById.get(pin.property_id), dist };
      }
    }
    if (!best) return null;
    return {
      ...best,
      from: focusLocation || mapCenter ? refLngLat : undefined,
      matchedFilters: filteredPins.length > 0,
    };
  }, [pins.data, focusLocation, nearbyPins.length, hasFilters, filteredPins, mapCenter, propById]);

  async function handlePlaceSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = placeQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    setSuggestOpen(false);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error("Unable to search places right now");
      const data = (await res.json()) as PlaceCandidate[];
      if (data.length === 0) {
        setSearchError(`No places found for "${q}". Try adding a city or locality name.`);
      } else {
        pickPlace(data[0]!);
        setSuggestions(data);
      }
    } catch {
      setSearchError("Place search failed. Check your internet connection and try again.");
    } finally {
      setSearching(false);
    }
  }

  function pickPlace(c: PlaceCandidate) {
    skipNextSuggest.current = true;
    setPlaceQuery(c.display_name.split(",").slice(0, 2).join(", "));
    setFocusPlace({ lng: Number(c.lon), lat: Number(c.lat), label: c.display_name });
    setSuggestOpen(false);
    setSelected(null);
  }

  function clearPlaceSearch() {
    setPlaceQuery("");
    setFocusPlace(null);
    setSuggestions([]);
    setSuggestOpen(false);
    setSearchError(null);
  }

  function resetAllFilters() {
    setStatus("");
    setLandType("");
    setTitleStatus("");
    setRoadAccess("");
    setPropQuery("");
    setMinAcres("");
    setMaxAcres("");
    setMinBudget("");
    setMaxBudget("");
    setBoundaryOnly(false);
    setDealOnly(false);
  }

  return (
    <div className="stack" style={{ gap: "20px" }}>
      <PageHeader
        title="GIS property map"
        subtitle="Search any place or landmark to discover nearby properties, filter across all parcel attributes, and inspect boundaries."
        actions={
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {canWriteProperty && (
              <Button
                size="sm"
                variant={tagMode ? "primary" : "default"}
                onClick={() => {
                  setTagMode((prev) => !prev);
                  setPendingTagCoords(null);
                }}
              >
                {tagMode ? "Exit tag mode" : "Tag property on map"}
              </Button>
            )}
            <Button size="sm" variant={basemap === "street" ? "primary" : "default"} onClick={() => setBasemap("street")}>
              Street map
            </Button>
            <Button size="sm" variant={basemap === "satellite" ? "primary" : "default"} onClick={() => setBasemap("satellite")}>
              Satellite
            </Button>
          </div>
        }
      />

      <div className="grid grid-3">
        <Stat label="Matching Properties" value={filteredPins.length} hint="Parcels matching current filters" onClick={() => setTileModal("all")} />
        <Stat label="Approved Boundaries" value={approvedBoundaryCount} tone="success" hint="Verified GIS polygons" onClick={() => setTileModal("boundaries")} />
        <Stat label="Active Deals" value={activeDealCount} tone="info" hint="Properties in active negotiation" onClick={() => setTileModal("deals")} />
      </div>

      {/* Single Clean Search Bar + Collapsible Filters */}
      <div className="stack" style={{ gap: "10px" }}>
        <form className="filter-toolbar" onSubmit={handlePlaceSearch}>
          <div className="place-search-wrap" ref={searchWrapRef}>
            <Input
              placeholder="Search place or landmark (e.g. Kolar Road, Arera Colony, Bhopal)…"
              value={placeQuery}
              onFocus={() => suggestions.length > 0 && setSuggestOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSuggestOpen(false);
              }}
              onChange={(e) => setPlaceQuery(e.target.value)}
            />
            {suggestOpen && suggestions.length > 0 && (
              <div className="place-suggest-menu" role="listbox" aria-label="Place suggestions">
                {suggestions.map((c) => {
                  const parts = c.display_name.split(",").map((s) => s.trim());
                  const primary = parts[0] ?? c.display_name;
                  const rest = parts.slice(1).join(", ");
                  return (
                    <button
                      key={c.place_id}
                      type="button"
                      className="place-suggest-item"
                      onClick={() => pickPlace(c)}
                    >
                      <span className="place-suggest-title">{primary}</span>
                      {rest && <span className="place-suggest-sub">{rest}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div style={{ flex: "0 1 125px", minWidth: "108px" }}>
            <Select
              aria-label="Search radius"
              value={radiusKm}
              onChange={(e) => setRadiusKm(e.target.value)}
              options={[
                { value: "1", label: "Within 1 km" },
                { value: "3", label: "Within 3 km" },
                { value: "5", label: "Within 5 km" },
                { value: "10", label: "Within 10 km" },
                { value: "25", label: "Within 25 km" },
              ]}
            />
          </div>
          <Button type="submit" variant="primary" disabled={searching || !placeQuery.trim()}>
            {searching ? "Searching…" : "Search"}
          </Button>
          {focusPlace && (
            <Button type="button" variant="ghost" onClick={clearPlaceSearch}>
              Clear
            </Button>
          )}
          <Button
            type="button"
            variant={filtersOpen || hasFilters ? "primary" : "default"}
            onClick={() => setFiltersOpen((o) => !o)}
          >
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""} {filtersOpen ? "▴" : "▾"}
          </Button>
        </form>

        {searchError && <div className="inline-error">{searchError}</div>}

        {filtersOpen && (
          <Card
            title="Filter results"
            actions={
              <div className="row" style={{ gap: 6 }}>
                {hasFilters && (
                  <Button size="sm" variant="ghost" onClick={resetAllFilters}>
                    Reset all
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setFiltersOpen(false)}>
                  Done
                </Button>
              </div>
            }
          >
            <div className="stack" style={{ gap: "12px" }}>
              <div className="grid grid-4">
                <Input
                  placeholder="Name, code, survey, khasra…"
                  value={propQuery}
                  onChange={(e) => setPropQuery(e.target.value)}
                />
                <Select value={status} onChange={(e) => setStatus(e.target.value)} options={PROPERTY_STATUSES} placeholder="All statuses" />
                <Select value={landType} onChange={(e) => setLandType(e.target.value)} options={LAND_TYPES} placeholder="Any land type" />
                <Select value={titleStatus} onChange={(e) => setTitleStatus(e.target.value)} options={TITLE_STATUSES} placeholder="Any title status" />
              </div>
              <div className="row" style={{ gap: "12px", justifyContent: "space-between", flexWrap: "wrap" }}>
                <div className="row" style={{ gap: "8px", flex: 1 }}>
                  <div style={{ width: 165 }}>
                    <Select value={roadAccess} onChange={(e) => setRoadAccess(e.target.value)} options={ROAD_ACCESS} placeholder="Any road access" />
                  </div>
                  <div style={{ width: 110 }}>
                    <Input placeholder="Min acres" inputMode="decimal" value={minAcres} onChange={(e) => setMinAcres(e.target.value)} />
                  </div>
                  <div style={{ width: 110 }}>
                    <Input placeholder="Max acres" inputMode="decimal" value={maxAcres} onChange={(e) => setMaxAcres(e.target.value)} />
                  </div>
                </div>
                <div className="row" style={{ gap: "14px" }}>
                  <label className="row small" style={{ cursor: "pointer", userSelect: "none" }}>
                    <input type="checkbox" checked={boundaryOnly} onChange={(e) => setBoundaryOnly(e.target.checked)} />
                    Approved boundary
                  </label>
                  <label className="row small" style={{ cursor: "pointer", userSelect: "none" }}>
                    <input type="checkbox" checked={dealOnly} onChange={(e) => setDealOnly(e.target.checked)} />
                    Active deal
                  </label>
                </div>
              </div>
              <div className="budget-slider-box">
                <div className="budget-slider-header">
                  <span className="budget-slider-title">Budget range</span>
                  <span className="budget-range-pill">{budgetSummaryLabel}</span>
                </div>
                <div className="dual-range-wrap">
                  <div className="dual-range-track">
                    <div
                      className="dual-range-fill"
                      style={{ left: `${minPct}%`, width: `${Math.max(0, maxPct - minPct)}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    className="dual-range-input"
                    aria-label="Minimum budget"
                    min={budgetBounds.min}
                    max={budgetBounds.max}
                    step={budgetBounds.step}
                    value={sliderMinVal}
                    style={{ zIndex: sliderMinVal > budgetBounds.max - budgetBounds.step * 2 ? 4 : 2 }}
                    onChange={(e) => {
                      const next = Math.min(Number(e.target.value), sliderMaxVal - budgetBounds.step);
                      setMinBudget(next <= budgetBounds.min ? "" : String(next));
                    }}
                  />
                  <input
                    type="range"
                    className="dual-range-input"
                    aria-label="Maximum budget"
                    min={budgetBounds.min}
                    max={budgetBounds.max}
                    step={budgetBounds.step}
                    value={sliderMaxVal}
                    style={{ zIndex: 3 }}
                    onChange={(e) => {
                      const next = Math.max(Number(e.target.value), sliderMinVal + budgetBounds.step);
                      setMaxBudget(next >= budgetBounds.max ? "" : String(next));
                    }}
                  />
                </div>
                <div className="budget-presets">
                  {budgetPresets.map((preset) => {
                    const active = minBudget === preset.min && maxBudget === preset.max;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={`budget-preset-chip ${active ? "active" : ""}`}
                        onClick={() => {
                          setMinBudget(preset.min);
                          setMaxBudget(preset.max);
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </Card>
        )}
      </div>

      {tagMode && (
        <Card>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div className="row" style={{ gap: 10, flexWrap: "wrap", flex: 1 }}>
              <Select
                value={tagPropertyId}
                onChange={(e) => {
                  setTagPropertyId(e.target.value);
                  setPendingTagCoords(null);
                }}
                options={[
                  { value: "", label: "Select property to tag…" },
                  ...taggableProperties.map((p) => ({
                    value: p.id,
                    label: `${p.code} · ${p.name}${p.latitude && p.longitude ? "" : " (needs pin)"}`,
                  })),
                ]}
              />
              <span className="small muted">
                {!tagPropertyId
                  ? "Choose a property, then click anywhere on the map to place its pin."
                  : !pendingTagCoords
                    ? "Click anywhere on the map to set this property's coordinates."
                    : `Selected: ${pendingTagCoords[1].toFixed(6)}, ${pendingTagCoords[0].toFixed(6)}`}
              </span>
            </div>
            {tagPropertyId && pendingTagCoords && (
              <div className="row" style={{ gap: 8 }}>
                <Button size="sm" onClick={() => setPendingTagCoords(null)}>
                  Clear
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={saveTag.isPending}
                  onClick={() =>
                    saveTag.mutate({
                      propertyId: tagPropertyId,
                      lng: pendingTagCoords[0],
                      lat: pendingTagCoords[1],
                    })
                  }
                >
                  {saveTag.isPending ? "Saving…" : "Save pin"}
                </Button>
              </div>
            )}
          </div>
        </Card>
      )}

      <div className="grid map-layout">
        <Card>
          <MapView
            basemap={basemap}
            pins={filteredPins}
            parcels={parcels.data}
            focusLocation={focusLocation}
            nearestTarget={nearestFallback ? { pin: nearestFallback.pin, from: nearestFallback.from } : null}
            onCenterChange={setMapCenter}
            onMapClick={
              tagMode
                ? ([lng, lat]) => {
                    if (tagPropertyId) setPendingTagCoords([lng, lat]);
                  }
                : undefined
            }
            onPinClick={setSelected}
            onParcelClick={(id) => navigate(`/properties/${id}`)}
          />
          <div className="row" style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--border)", gap: 14 }}>
            <span className="muted small bold">Legend:</span>
            {Object.entries(PROPERTY_STATUS_COLORS).map(([k, c]) => (
              <span key={k} className="row small" style={{ gap: 6 }}>
                <span style={{ width: 9, height: 9, borderRadius: 999, background: c, display: "inline-block" }} />
                <span>{humanize(k)}</span>
              </span>
            ))}
          </div>
        </Card>
        <div className="stack">
          {focusLocation && (
            <Card
              title={
                <span className="row" style={{ gap: 8 }}>
                  <span>Nearby properties</span>
                  <Badge tone="info">{nearbyPins.length}</Badge>
                </span>
              }
              actions={
                <Button size="sm" variant="ghost" onClick={() => setFiltersOpen((o) => !o)}>
                  Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                </Button>
              }
            >
              <div className="muted small" style={{ marginBottom: 10 }}>
                Within {focusLocation.radiusKm} km of <strong>{focusLocation.label.split(",").slice(0, 2).join(", ")}</strong>
              </div>
              {nearbyPins.length === 0 ? (
                <div className="stack" style={{ gap: 10 }}>
                  <div className="empty">
                    No matching properties found within {focusLocation.radiusKm} km.
                  </div>
                  {nearestFallback && (
                    <div className="stack" style={{ gap: 8, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                        <span className="small bold">
                          {nearestFallback.matchedFilters ? "Nearest matching property" : "Nearest available property"}
                        </span>
                        <Badge tone="warning">{formatDistance(nearestFallback.dist)} away</Badge>
                      </div>
                      <button
                        type="button"
                        className="pq-row"
                        style={{ borderLeftColor: "#f59e0b" }}
                        onClick={() => navigate(`/properties/${nearestFallback.pin.property_id}`)}
                      >
                        <div className="pq-row-main">
                          <div className="pq-row-top">
                            <span className="pq-kind mono">{nearestFallback.pin.code}</span>
                            <span className="pq-title">{nearestFallback.pin.name}</span>
                          </div>
                          <div className="pq-sub">
                            {formatDistance(nearestFallback.dist)} from searched place
                            {pinPriceRaw(nearestFallback.pin) ? ` · ${formatMoneyCompact(pinPriceRaw(nearestFallback.pin))}` : ""}
                            {nearestFallback.pin.deal_stage_name ? ` · ${nearestFallback.pin.deal_stage_name}` : ` · ${humanize(nearestFallback.pin.status)}`}
                          </div>
                        </div>
                        <span className="pq-arrow" aria-hidden="true">→</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="pq-list" style={{ maxHeight: 480, overflowY: "auto", paddingRight: 2 }}>
                  {nearbyPins.map(({ pin, prop, dist }) => (
                    <button
                      key={pin.property_id}
                      type="button"
                      className="pq-row"
                      style={{ borderLeftColor: pin.color }}
                      onClick={() => navigate(`/properties/${pin.property_id}`)}
                    >
                      <div className="pq-row-main">
                        <div className="pq-row-top">
                          <span className="pq-kind mono">{pin.code}</span>
                          <span className="pq-title">{pin.name}</span>
                        </div>
                        <div className="pq-sub">
                          {formatDistance(dist)} · {pin.deal_stage_name ?? humanize(pin.status)}
                          {pinPriceRaw(pin) ? ` · ${formatMoneyCompact(pinPriceRaw(pin))}` : ""}
                          {prop?.land_type ? ` · ${humanize(prop.land_type)}` : ""}
                          {prop?.area_value ? ` · ${Number(prop.area_value).toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${prop.area_unit}` : ""}
                        </div>
                      </div>
                      <span className="pq-arrow" aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
              )}
            </Card>
          )}

          {!focusLocation && nearestFallback && (
            <Card
              title={
                <span className="row" style={{ gap: 8 }}>
                  <span>No filter matches</span>
                  <Badge tone="warning">{formatDistance(nearestFallback.dist)} away</Badge>
                </span>
              }
              actions={
                <Button size="sm" variant="ghost" onClick={resetAllFilters}>
                  Reset filters
                </Button>
              }
            >
              <div className="muted small" style={{ marginBottom: 10 }}>
                No properties match your active filters. Navigated to the nearest available property ({formatDistance(nearestFallback.dist)} from map center):
              </div>
              <button
                type="button"
                className="pq-row"
                style={{ borderLeftColor: "#f59e0b" }}
                onClick={() => navigate(`/properties/${nearestFallback.pin.property_id}`)}
              >
                <div className="pq-row-main">
                  <div className="pq-row-top">
                    <span className="pq-kind mono">{nearestFallback.pin.code}</span>
                    <span className="pq-title">{nearestFallback.pin.name}</span>
                  </div>
                  <div className="pq-sub">
                    {formatDistance(nearestFallback.dist)} away
                    {pinPriceRaw(nearestFallback.pin) ? ` · ${formatMoneyCompact(pinPriceRaw(nearestFallback.pin))}` : ""}
                    {nearestFallback.pin.deal_stage_name ? ` · ${nearestFallback.pin.deal_stage_name}` : ` · ${humanize(nearestFallback.pin.status)}`}
                    {nearestFallback.prop?.land_type ? ` · ${humanize(nearestFallback.prop.land_type)}` : ""}
                  </div>
                </div>
                <span className="pq-arrow" aria-hidden="true">→</span>
              </button>
            </Card>
          )}

          {selected ? (
            <Card title={selected.name} actions={<Link to={`/properties/${selected.property_id}`} className="btn btn-primary btn-sm">Open</Link>}>
              <KV
                items={[
                  ["Code", <span className="mono">{selected.code}</span>],
                  ["Status", <StatusBadge status={selected.status} />],
                  ["Deal stage", selected.deal_stage_name ?? "No active deal"],
                  ...(pinPriceRaw(selected) ? [["Deal price", <span className="mono">{formatMoney(pinPriceRaw(selected))}</span>] as [string, JSX.Element]] : []),
                  ["Boundary", selected.has_geometry ? "Approved" : "Not approved yet"],
                  ["Coordinates", <span className="mono small">{selected.latitude}, {selected.longitude}</span>],
                ]}
              />
              {selected.deal_id && (
                <div style={{ marginTop: 12 }}>
                  <Link to={`/deals/${selected.deal_id}`} className="btn btn-sm" style={{ width: "100%" }}>
                    Open deal control center →
                  </Link>
                </div>
              )}
            </Card>
          ) : !focusLocation && !nearestFallback ? (
            <Card title="Parcel inspector">
              <div className="empty">
                {filteredPins.length > 0
                  ? "Click any pin or parcel boundary on the map to inspect its details, or search a place above to discover nearby properties."
                  : "No properties match the selected filters."}
              </div>
            </Card>
          ) : null}
        </div>
      </div>
      {tileModal && (
        <Modal
          title={
            tileModal === "all"
              ? "Matching properties"
              : tileModal === "boundaries"
                ? "Properties with approved boundaries"
                : "Properties with active deals"
          }
          onClose={() => setTileModal(null)}
        >
          <div className="stack" style={{ gap: 14 }}>
            <Table
              rows={
                tileModal === "all"
                  ? filteredPins
                  : tileModal === "boundaries"
                    ? filteredPins.filter((p) => p.has_geometry)
                    : filteredPins.filter((p) => !!p.deal_id)
              }
              empty="No matching properties."
              columns={[
                { key: "code", header: "Code", render: (p) => <span className="mono small">{p.code}</span> },
                { key: "name", header: "Property", render: (p) => <strong>{p.name}</strong> },
                { key: "status", header: "Status", render: (p) => <StatusBadge status={p.status} /> },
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
