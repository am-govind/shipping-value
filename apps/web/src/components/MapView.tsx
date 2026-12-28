import type { FeatureCollection } from "@landcrm/api-client";
import type { GeoJSONPolygon, MapPin } from "@landcrm/domain";
import maplibregl, { type GeoJSONSource, type LngLatBoundsLike, type StyleSpecification } from "maplibre-gl";
import { useEffect, useRef } from "react";

interface FocusLocation {
  lng: number;
  lat: number;
  label: string;
  radiusKm: number;
}

interface NearestTarget {
  pin: MapPin;
  from?: [number, number];
}

interface Props {
  pins?: MapPin[];
  parcels?: FeatureCollection;
  /** Polygon being drafted (lng/lat ring, not closed). */
  draft?: [number, number][];
  onMapClick?: (lngLat: [number, number]) => void;
  onPinClick?: (pin: MapPin) => void;
  onParcelClick?: (propertyId: string) => void;
  onCenterChange?: (lngLat: [number, number]) => void;
  small?: boolean;
  center?: [number, number];
  basemap?: "street" | "satellite";
  focusLocation?: FocusLocation | null;
  nearestTarget?: NearestTarget | null;
}

function circlePolygon(lng: number, lat: number, radiusKm: number, steps = 64): [number, number][] {
  const coords: [number, number][] = [];
  const earthRadiusKm = 6371;
  const latRad = (lat * Math.PI) / 180;
  const dLat = radiusKm / earthRadiusKm;
  const dLng = dLat / Math.cos(latRad);
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    coords.push([
      lng + (dLng * Math.cos(theta) * 180) / Math.PI,
      lat + (dLat * Math.sin(theta) * 180) / Math.PI,
    ]);
  }
  return coords;
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

const ENV_STYLE = import.meta.env.VITE_MAP_STYLE_URL as string | undefined;

function buildStyle(basemap: "street" | "satellite"): string | StyleSpecification {
  if (ENV_STYLE) return ENV_STYLE;
  if (basemap === "satellite") {
    return {
      version: 8,
      sources: {
        esri: {
          type: "raster",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256,
          attribution: "Tiles © Esri",
        },
      },
      layers: [{ id: "esri-satellite", type: "raster", source: "esri" }],
    };
  }
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors",
      },
    },
    layers: [{ id: "osm-streets", type: "raster", source: "osm" }],
  };
}

function boundsOf(points: [number, number][]): LngLatBoundsLike | null {
  if (points.length === 0) return null;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [
    [minX, minY],
    [maxX, maxY],
  ];
}

function ringsOf(g: GeoJSONPolygon): [number, number][] {
  const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as number[][][][];
  return polys.flatMap((p) => (p[0] ?? []).map((c) => [c[0]!, c[1]!] as [number, number]));
}

export function MapView({ pins, parcels, draft, onMapClick, onPinClick, onParcelClick, onCenterChange, small, center, basemap = "street", focusLocation, nearestTarget }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loaded = useRef(false);
  const handlers = useRef({ onMapClick, onPinClick, onParcelClick, onCenterChange });
  handlers.current = { onMapClick, onPinClick, onParcelClick, onCenterChange };
  const pinsRef = useRef<MapPin[]>([]);
  pinsRef.current = pins ?? [];
  const nearestPinRef = useRef<MapPin | null>(null);
  nearestPinRef.current = nearestTarget?.pin ?? null;
  const lastFlyKey = useRef<string | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    const map = new maplibregl.Map({
      container: ref.current!,
      style: buildStyle(basemap),
      center: center ?? [78.9629, 22.5937],
      zoom: center ? 14 : 4,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }));

    const attachLayers = () => {
      if (!map.getSource("parcels")) {
        map.addSource("parcels", { type: "geojson", data: EMPTY as never });
        map.addLayer({ id: "parcels-fill", type: "fill", source: "parcels", paint: { "fill-color": ["coalesce", ["get", "color"], "#2563eb"], "fill-opacity": 0.28 } });
        map.addLayer({ id: "parcels-line", type: "line", source: "parcels", paint: { "line-color": ["coalesce", ["get", "color"], "#2563eb"], "line-width": 2.5 } });
      }
      if (!map.getSource("pins")) {
        map.addSource("pins", { type: "geojson", data: EMPTY as never });
        map.addLayer({
          id: "pins",
          type: "circle",
          source: "pins",
          paint: { "circle-radius": 8, "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 },
        });
      }
      if (!map.getSource("draft")) {
        map.addSource("draft", { type: "geojson", data: EMPTY as never });
        map.addLayer({ id: "draft-line", type: "line", source: "draft", paint: { "line-color": "#f59e0b", "line-width": 2.5, "line-dasharray": [2, 1] } });
        map.addLayer({ id: "draft-pts", type: "circle", source: "draft", filter: ["==", "$type", "Point"], paint: { "circle-radius": 4.5, "circle-color": "#f59e0b" } });
      }
      if (!map.getSource("search-focus")) {
        map.addSource("search-focus", { type: "geojson", data: EMPTY as never });
        map.addLayer({ id: "search-radius-fill", type: "fill", source: "search-focus", filter: ["==", "$type", "Polygon"], paint: { "fill-color": "#2563eb", "fill-opacity": 0.08 } });
        map.addLayer({ id: "search-radius-line", type: "line", source: "search-focus", filter: ["==", "$type", "Polygon"], paint: { "line-color": "#2563eb", "line-width": 2, "line-dasharray": [3, 2] } });
        map.addLayer({ id: "search-center-pt", type: "circle", source: "search-focus", filter: ["==", "$type", "Point"], paint: { "circle-radius": 7, "circle-color": "#0f172a", "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 } });
      }
      if (!map.getSource("nearest-fallback")) {
        map.addSource("nearest-fallback", { type: "geojson", data: EMPTY as never });
        map.addLayer({ id: "nearest-line", type: "line", source: "nearest-fallback", filter: ["==", "$type", "LineString"], paint: { "line-color": "#f59e0b", "line-width": 2.5, "line-dasharray": [3, 2] } });
        map.addLayer({ id: "nearest-pin-halo", type: "circle", source: "nearest-fallback", filter: ["==", "$type", "Point"], paint: { "circle-radius": 15, "circle-color": "#f59e0b", "circle-opacity": 0.25 } });
        map.addLayer({ id: "nearest-pin", type: "circle", source: "nearest-fallback", filter: ["==", "$type", "Point"], paint: { "circle-radius": 9, "circle-color": "#f59e0b", "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 } });
      }
    };

    map.on("load", () => {
      attachLayers();
      map.on("click", "pins", (e) => {
        const id = e.features?.[0]?.properties?.property_id as string | undefined;
        const pin = pinsRef.current.find((p) => p.property_id === id);
        if (pin) handlers.current.onPinClick?.(pin);
      });
      map.on("click", "nearest-pin", () => {
        if (nearestPinRef.current) handlers.current.onPinClick?.(nearestPinRef.current);
      });
      map.on("click", "parcels-fill", (e) => {
        const id = e.features?.[0]?.properties?.property_id as string | undefined;
        if (id) handlers.current.onParcelClick?.(id);
      });
      map.on("click", (e) => handlers.current.onMapClick?.([e.lngLat.lng, e.lngLat.lat]));
      map.on("moveend", () => {
        const c = map.getCenter();
        handlers.current.onCenterChange?.([c.lng, c.lat]);
      });
      for (const layer of ["pins", "nearest-pin", "parcels-fill"]) {
        map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
      }
      loaded.current = true;
      map.fire("landcrm:data");
    });
    mapRef.current = map;
    return () => {
      loaded.current = false;
      fitted.current = false;
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basemap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      if (!loaded.current) return;
      (map.getSource("pins") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: (pins ?? []).map((p) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [Number(p.longitude), Number(p.latitude)] },
          properties: { property_id: p.property_id, color: p.color, name: p.name },
        })),
      });
      (map.getSource("parcels") as GeoJSONSource | undefined)?.setData((parcels ?? EMPTY) as never);
      const ring = draft ?? [];
      (map.getSource("draft") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: [
          ...ring.map((c) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: c }, properties: {} })),
          ...(ring.length > 1
            ? [{ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: [...ring, ring[0]!] }, properties: {} }]
            : []),
        ],
      });
      (map.getSource("search-focus") as GeoJSONSource | undefined)?.setData(
        focusLocation
          ? ({
              type: "FeatureCollection",
              features: [
                {
                  type: "Feature",
                  geometry: { type: "Polygon", coordinates: [circlePolygon(focusLocation.lng, focusLocation.lat, focusLocation.radiusKm)] },
                  properties: {},
                },
                {
                  type: "Feature",
                  geometry: { type: "Point", coordinates: [focusLocation.lng, focusLocation.lat] },
                  properties: { label: focusLocation.label },
                },
              ],
            } as never)
          : (EMPTY as never),
      );
      (map.getSource("nearest-fallback") as GeoJSONSource | undefined)?.setData(
        nearestTarget
          ? ({
              type: "FeatureCollection",
              features: [
                ...(nearestTarget.from
                  ? [
                      {
                        type: "Feature",
                        geometry: {
                          type: "LineString",
                          coordinates: [
                            nearestTarget.from,
                            [Number(nearestTarget.pin.longitude), Number(nearestTarget.pin.latitude)],
                          ],
                        },
                        properties: {},
                      },
                    ]
                  : []),
                {
                  type: "Feature",
                  geometry: {
                    type: "Point",
                    coordinates: [Number(nearestTarget.pin.longitude), Number(nearestTarget.pin.latitude)],
                  },
                  properties: { property_id: nearestTarget.pin.property_id, name: nearestTarget.pin.name },
                },
              ],
            } as never)
          : (EMPTY as never),
      );
      if (nearestTarget) {
        const flyKey = `nearest:${nearestTarget.pin.property_id}:${nearestTarget.from?.join(",") ?? ""}`;
        if (lastFlyKey.current !== flyKey) {
          lastFlyKey.current = flyKey;
          map.flyTo({
            center: [Number(nearestTarget.pin.longitude), Number(nearestTarget.pin.latitude)],
            zoom: 13,
            duration: 700,
          });
        }
      } else if (focusLocation) {
        const flyKey = `focus:${focusLocation.lng},${focusLocation.lat},${focusLocation.radiusKm}`;
        if (lastFlyKey.current !== flyKey) {
          lastFlyKey.current = flyKey;
          const zoom = focusLocation.radiusKm <= 1 ? 14 : focusLocation.radiusKm <= 3 ? 13 : focusLocation.radiusKm <= 5 ? 12 : focusLocation.radiusKm <= 10 ? 11 : 10;
          map.flyTo({ center: [focusLocation.lng, focusLocation.lat], zoom, duration: 700 });
        }
      } else {
        lastFlyKey.current = null;
        if (!fitted.current) {
          const pts: [number, number][] = [
            ...(pins ?? []).map((p) => [Number(p.longitude), Number(p.latitude)] as [number, number]),
            ...(parcels?.features ?? []).flatMap((f) => ringsOf(f.geometry)),
          ];
          const b = boundsOf(pts);
          if (b) {
            map.fitBounds(b, { padding: 48, maxZoom: 16, duration: 0 });
            fitted.current = true;
          }
        }
      }
    };
    apply();
    map.on("landcrm:data", apply);
    return () => {
      map.off("landcrm:data", apply);
    };
  }, [pins, parcels, draft, basemap, focusLocation, nearestTarget]);

  return <div ref={ref} className={`map ${small ? "map-sm" : ""}`} />;
}
