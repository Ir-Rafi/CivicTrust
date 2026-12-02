"use client";

import dynamic from "next/dynamic";
import { ChartsGridSkeleton } from "@/components/skeletons";

// Recharts is ~150 KB+ minified; load it asynchronously so /impact hydrates and scrolls immediately.
export const ImpactChartsLazy = dynamic(
  () => import("@/components/impact/impact-charts").then((m) => m.ImpactCharts),
  {
    ssr: false,
    loading: () => <ChartsGridSkeleton />,
  },
);
