"use client";

import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
// Sets the global `L` the two plugins below extend; must stay before them.
import L from "./leaflet-global";
import "leaflet.markercluster";
import "leaflet.heat";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useRef } from "react";
import { PILOT_CENTER } from "@/lib/geo";
import { heatWeight } from "@/lib/hotspot-rules";

export type MapPoint = { id: number; lat: number; lng: number; severity: number; reportCount: number; label: string };
export type MapHotspot = { id: number; lat: number; lng: number; radiusM: number; open: boolean; label: string };
export type MapLayers = { clusters: boolean; heat: boolean; hotspots: boolean };
/** Fly to a hotspot; `seq` changes on every request so the same hotspot can be shown twice. */
export type MapFocus = { hotspotId: number; seq: number };

type Tone = "critical" | "high" | "normal";

function tone(severity: number): Tone {
  if (severity >= 8) return "critical";
  if (severity >= 5) return "high";
  return "normal";
}

/** Severity of each pin, read back when a cluster picks its colour. */
const pinSeverity = new WeakMap<L.Marker, number>();

function pinIcon(severity: number, selected: boolean): L.DivIcon {
  const size = selected ? 26 : Math.round(16 + severity * 0.6);
  return L.divIcon({
    className: `issue-pin issue-pin--${tone(severity)}${selected ? " is-selected" : ""}`,
    iconSize: [size, size],
    html: "",
  });
}

/** Cluster bubble: issue count, coloured by the most severe issue inside. */
function clusterIcon(cluster: L.MarkerCluster): L.DivIcon {
  const count = cluster.getChildCount();
  const worst = Math.max(...cluster.getAllChildMarkers().map((m) => pinSeverity.get(m) ?? 1));
  const size = count < 5 ? 36 : count < 20 ? 42 : 48;
  return L.divIcon({
    // `count` is a number we computed, so this HTML string carries no user text.
    html: `<span>${count}</span>`,
    className: `issue-cluster issue-pin--${tone(worst)}`,
    iconSize: [size, size],
  });
}

// Severity ramp for the heat layer: green (low) → amber → red (critical).
const HEAT_GRADIENT = { 0.25: "#1E6C41", 0.5: "#C9A227", 0.75: "#E8711A", 1: "#B3261E" };

/**
 * leaflet.heat 0.2 draws on the next animation frame and does not cancel that frame when it is
 * removed, so the frame would then run against a null map. Cancel it before every removal.
 */
function cancelHeatFrame(heat: L.HeatLayer) {
  const h = heat as L.HeatLayer & { _frame?: number | null };
  if (h._frame) L.Util.cancelAnimFrame(h._frame);
  h._frame = null;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function textNode(text: string) {
  // Text node, not an HTML string: Leaflet would insert a string as HTML.
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

/**
 * Plain Leaflet, owned by one effect. Cache Components keeps visited pages mounted but hidden
 * (React <Activity>), which runs effect cleanups on hide and re-runs effects on show.
 * react-leaflet's MapContainer removes its map on hide and never rebuilds it, so the map is
 * created here in a fresh element each time the page becomes visible and removed when hidden.
 * The effects below are declared after the map effect so they re-run after it, in order.
 */
export default function IssueMap({ points, selectedId, hotspots, layers, focus, onSelect }: {
  points: MapPoint[];
  selectedId: number | null;
  hotspots: MapHotspot[];
  layers: MapLayers;
  focus: MapFocus | null;
  onSelect?: (id: number) => void;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const clusterRef = useRef<L.MarkerClusterGroup | null>(null);
  const heatRef = useRef<L.HeatLayer | null>(null);
  const hotspotRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef(new Map<number, L.Marker>());
  const heatDataRef = useRef<L.HeatLatLngTuple[]>([]);
  const revealedRef = useRef<number | null>(null);
  const focusedSeqRef = useRef<number | null>(null);

  const select = useEffectEvent((id: number) => {
    onSelect?.(id);
    const next = new URLSearchParams(params.toString());
    next.set("issue", String(id));
    router.push(`/officer?${next.toString()}`, { scroll: false });
  });

  useEffect(() => {
    const el = document.createElement("div");
    el.style.height = "100%";
    el.style.width = "100%";
    hostRef.current!.appendChild(el);
    const map = L.map(el, { center: PILOT_CENTER, zoom: 15, scrollWheelZoom: false, preferCanvas: true });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapRef.current = map;
    clusterRef.current = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 48,
      spiderfyOnMaxZoom: true,
      chunkedLoading: true,
      // At street level every pin is shown on its own.
      disableClusteringAtZoom: 18,
      iconCreateFunction: clusterIcon,
    });
    // leaflet.heat halves each point's intensity per zoom level below maxZoom: full strength from
    // just below the default view (15) inwards, fading only when zoomed out past the pilot area.
    const heat = L.heatLayer([], { radius: 30, blur: 22, maxZoom: 14, max: 1, minOpacity: 0.2, gradient: HEAT_GRADIENT });
    heatRef.current = heat;
    hotspotRef.current = L.layerGroup();
    const markers = markersRef.current;
    return () => {
      cancelHeatFrame(heat);
      mapRef.current = null;
      clusterRef.current = null;
      heatRef.current = null;
      hotspotRef.current = null;
      markers.clear();
      map.remove();
      el.remove();
    };
  }, []);

  // Issue pins (clustered) and heat: both follow the officer's filters.
  useEffect(() => {
    const cluster = clusterRef.current;
    const heat = heatRef.current;
    if (!cluster || !heat) return;
    cluster.clearLayers();
    markersRef.current.clear();
    const markers = points.map((p) => {
      const marker = L.marker([p.lat, p.lng], { icon: pinIcon(p.severity, false), keyboard: true, riseOnHover: true })
        .bindTooltip(textNode(p.label), { direction: "top", offset: [0, -8] })
        .on("click", () => select(p.id));
      pinSeverity.set(marker, p.severity);
      markersRef.current.set(p.id, marker);
      return marker;
    });
    cluster.addLayers(markers);
    heatDataRef.current = points.map((p) => [p.lat, p.lng, heatWeight(p.severity, p.reportCount)] as L.HeatLatLngTuple);
    // leaflet.heat redraws on setLatLngs and throws once it has been taken off the map, so data
    // reaches it only while it is shown; the layer effect loads it when it is turned on.
    if (mapRef.current?.hasLayer(heat)) heat.setLatLngs(heatDataRef.current);
  }, [points]);

  // Highlight the selected issue; when it is newly selected, open its cluster to show it.
  useEffect(() => {
    if (selectedId === null) {
      revealedRef.current = null;
      return;
    }
    const marker = markersRef.current.get(selectedId);
    const map = mapRef.current;
    const cluster = clusterRef.current;
    if (!marker || !map || !cluster) return;
    marker.setIcon(pinIcon(pinSeverity.get(marker) ?? 1, true)).setZIndexOffset(1000);
    if (revealedRef.current !== selectedId && map.hasLayer(cluster)) {
      revealedRef.current = selectedId;
      cluster.zoomToShowLayer(marker);
    }
    return () => {
      marker.setIcon(pinIcon(pinSeverity.get(marker) ?? 1, false)).setZIndexOffset(0);
    };
  }, [points, selectedId, layers.clusters]);

  // PostGIS hotspots: dashed rings, red while any issue inside is open.
  useEffect(() => {
    const group = hotspotRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();
    for (const h of hotspots) {
      const colour = h.open ? "#B3261E" : "#625B71";
      L.circle([h.lat, h.lng], {
        radius: h.radiusM,
        color: colour,
        weight: 2,
        dashArray: "6 6",
        fillColor: colour,
        fillOpacity: 0.08,
      })
        .bindTooltip(textNode(h.label), { direction: "top", sticky: true })
        .on("click", () => map.fitBounds(L.latLng(h.lat, h.lng).toBounds(h.radiusM * 3), { maxZoom: 17 }))
        .addTo(group);
    }
  }, [hotspots]);

  // Show or hide each layer. Last of the data effects, so layers are filled before they are added.
  // The heat canvas and the rings share the overlay pane; globals.css keeps the canvas underneath
  // and lets clicks pass through it.
  useEffect(() => {
    const map = mapRef.current;
    const toggle = (layer: L.Layer | null, on: boolean) => {
      if (!map || !layer) return;
      if (on && !map.hasLayer(layer)) layer.addTo(map);
      if (!on && map.hasLayer(layer)) {
        if (layer === heatRef.current) cancelHeatFrame(layer as L.HeatLayer);
        map.removeLayer(layer);
      }
    };
    const heat = heatRef.current;
    const heatShown = !!map && !!heat && map.hasLayer(heat);
    toggle(heat, layers.heat);
    if (heat && layers.heat && !heatShown) heat.setLatLngs(heatDataRef.current);
    toggle(hotspotRef.current, layers.hotspots);
    toggle(clusterRef.current, layers.clusters);
  }, [layers.heat, layers.hotspots, layers.clusters]);

  const flyTo = useEffectEvent((f: MapFocus) => {
    const map = mapRef.current;
    const h = hotspots.find((x) => x.id === f.hotspotId);
    if (!map || !h || focusedSeqRef.current === f.seq) return;
    focusedSeqRef.current = f.seq;
    map.fitBounds(L.latLng(h.lat, h.lng).toBounds(h.radiusM * 3), { maxZoom: 17, animate: !prefersReducedMotion() });
  });

  useEffect(() => {
    if (focus) flyTo(focus);
  }, [focus]);

  return <div ref={hostRef} style={{ height: "100%", width: "100%" }} />;
}
