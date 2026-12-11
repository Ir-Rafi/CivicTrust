"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { useNearViewport } from "@/components/use-near-viewport";

// Leaflet touches `window` on import, so the map renders only in the browser.
const placeholder = () => <div className="skeleton" style={{ height: "100%", borderRadius: "var(--radius-m)" }} />;
const DensityMap = dynamic(() => import("./density-map"), {
  ssr: false,
  loading: placeholder,
});

export function DensityMapLazy(props: ComponentProps<typeof DensityMap>) {
  const { ref, visible } = useNearViewport();
  return <div ref={ref} className="h-full">{visible ? <DensityMap {...props} /> : placeholder()}</div>;
}
