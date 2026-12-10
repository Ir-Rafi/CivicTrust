"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { PILOT_BOUNDS } from "@/lib/geo";
import type { DensityCell } from "@/lib/public-density";

/** Colour of a cell by its most urgent problem, matching the severity scale used elsewhere. */
function tone(maxSeverity: number) {
  if (maxSeverity >= 8) return "#f25f4c";
  if (maxSeverity >= 5) return "#f2a93b";
  return "#1f9d55";
}

/**
 * Public home map: problem counts per ~450 m square inside the pilot area. Plain Leaflet owned by
 * one effect (see issue-map.tsx for why), built fresh each time the page is shown.
 */
/** `reportsLabel` has a {n} placeholder, e.g. "{n} reports". */
export default function DensityMap({ cells, reportsLabel, lang }: { cells: DensityCell[]; reportsLabel: string; lang: "bn" | "en" }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = document.createElement("div");
    el.style.height = "100%";
    el.style.width = "100%";
    hostRef.current!.appendChild(el);
    const bounds = L.latLngBounds([PILOT_BOUNDS.south, PILOT_BOUNDS.west], [PILOT_BOUNDS.north, PILOT_BOUNDS.east]);
    const map = L.map(el, { scrollWheelZoom: false, zoomControl: false, attributionControl: true }).fitBounds(bounds, { padding: [12, 12] });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    L.rectangle(bounds, { color: "#1f9d55", weight: 1.5, dashArray: "6 6", fill: false, interactive: false }).addTo(map);
    for (const c of cells) {
      const colour = tone(c.maxSeverity);
      const text = document.createElement("span");
      text.textContent = reportsLabel.replace("{n}", c.count.toLocaleString(lang === "bn" ? "bn-BD" : "en-US"));
      L.circle([c.lat, c.lng], {
        radius: 120 + Math.min(c.count, 8) * 45,
        color: colour,
        weight: 2,
        fillColor: colour,
        fillOpacity: 0.38,
      })
        .bindTooltip(text, { direction: "top" })
        .addTo(map);
    }
    return () => {
      map.remove();
      el.remove();
    };
  }, [cells, reportsLabel, lang]);

  return <div ref={hostRef} className="density-map" style={{ height: "100%", width: "100%" }} />;
}
