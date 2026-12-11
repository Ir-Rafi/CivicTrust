"use client";

import dynamic from "next/dynamic";
import { useNearViewport } from "@/components/use-near-viewport";
import type { ImpactChartsProps } from "@/components/impact/impact-charts";
import { ChartsGridSkeleton } from "@/components/skeletons";

// Recharts is ~150 KB+ minified; load it asynchronously so /impact hydrates and scrolls immediately.
const ImpactCharts = dynamic(
  () => import("@/components/impact/impact-charts").then((m) => m.ImpactCharts),
  {
    ssr: false,
    loading: () => <ChartsGridSkeleton />,
  },
);

export function ImpactChartsLazy(props: ImpactChartsProps) {
  const { ref, visible } = useNearViewport();
  return <div ref={ref}>{visible ? <ImpactCharts {...props} /> : <ChartsGridSkeleton />}</div>;
}
