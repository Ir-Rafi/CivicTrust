"use client";

import dynamic from "next/dynamic";

// Leaflet touches `window` on import, so the map renders only in the browser.
export const DensityMapLazy = dynamic(() => import("./density-map"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: "100%", borderRadius: "var(--radius-m)" }} />,
});
