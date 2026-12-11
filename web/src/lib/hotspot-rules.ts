import { z } from "zod";
import { ISSUE_TYPES, type IssueType } from "@/lib/issue-types";
import { DUPLICATE_RADIUS_M } from "@/lib/geo";

// Planning insights on the officer map: the hotspot rule (run by PostGIS, report_hotspots())
// and the heatmap weight (drawn in the browser). Pure, so both are unit tested.

/**
 * Reports within this distance of each other chain into one hotspot (DBSCAN eps). Four times
 * the duplicate radius: wider than one defect, about one stretch of road between junctions.
 */
export const HOTSPOT_RADIUS_M = 4 * DUPLICATE_RADIUS_M;
/** A hotspot needs at least this many reports (DBSCAN minPoints, the report itself included). */
export const HOTSPOT_MIN_REPORTS = 3;
/** Drawn hotspot circles are never smaller than this, so a single repeatedly reported spot shows. */
export const HOTSPOT_MIN_DRAW_RADIUS_M = 40;

export type Hotspot = {
  /** Rank from the database; stable only within one response. */
  id: number;
  lat: number;
  lng: number;
  /** Farthest report from the centre, metres. */
  extentM: number;
  reportCount: number;
  issueCount: number;
  openIssueCount: number;
  /** Highest severity among the hotspot's open issues; null when all of them are fixed. */
  maxOpenSeverity: number | null;
  issueIds: number[];
  topIssueType: IssueType;
  areaEn: string | null;
  areaBn: string | null;
  firstReportAt: string;
  lastReportAt: string;
};

const count = z.coerce.number().int().nonnegative();

const rowSchema = z.object({
  hotspot_id: z.coerce.number().int().positive(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  extent_m: z.coerce.number().nonnegative(),
  report_count: count,
  issue_count: count,
  open_issue_count: count,
  max_open_severity: z.coerce.number().int().min(1).max(10).nullable(),
  issue_ids: z.array(z.coerce.number().int().positive()),
  top_issue_type: z.string(),
  area_en: z.string().nullable(),
  area_bn: z.string().nullable(),
  first_report_at: z.string(),
  last_report_at: z.string(),
});

/** Validate one report_hotspots() row; null for anything malformed (it is then left off the map). */
export function parseHotspotRow(row: unknown): Hotspot | null {
  const parsed = rowSchema.safeParse(row);
  if (!parsed.success) return null;
  const r = parsed.data;
  if (r.report_count < HOTSPOT_MIN_REPORTS || r.issue_ids.length === 0) return null;
  return {
    id: r.hotspot_id,
    lat: r.lat,
    lng: r.lng,
    extentM: r.extent_m,
    reportCount: r.report_count,
    issueCount: r.issue_count,
    openIssueCount: r.open_issue_count,
    maxOpenSeverity: r.open_issue_count > 0 ? r.max_open_severity : null,
    issueIds: r.issue_ids,
    topIssueType: ISSUE_TYPES.includes(r.top_issue_type as IssueType) ? (r.top_issue_type as IssueType) : "other",
    areaEn: r.area_en,
    areaBn: r.area_bn,
    firstReportAt: r.first_report_at,
    lastReportAt: r.last_report_at,
  };
}

/** Open hotspots need work now; resolved ones (every issue fixed) are kept as a recurrence watch. */
export function hotspotState(h: Pick<Hotspot, "openIssueCount">): "open" | "resolved" {
  return h.openIssueCount > 0 ? "open" : "resolved";
}

/**
 * Officer order: open before resolved, then the most severe open issue, then the most reports,
 * then the most recent report. Returns a new array.
 */
export function rankHotspots<T extends Pick<Hotspot, "openIssueCount" | "maxOpenSeverity" | "reportCount" | "lastReportAt">>(
  hotspots: readonly T[],
): T[] {
  return [...hotspots].sort(
    (a, b) =>
      Number(b.openIssueCount > 0) - Number(a.openIssueCount > 0) ||
      (b.maxOpenSeverity ?? 0) - (a.maxOpenSeverity ?? 0) ||
      b.reportCount - a.reportCount ||
      b.lastReportAt.localeCompare(a.lastReportAt),
  );
}

/** Circle drawn on the map: every report inside, never smaller than the minimum. */
export function hotspotDrawRadius(h: Pick<Hotspot, "extentM">): number {
  return Math.max(HOTSPOT_MIN_DRAW_RADIUS_M, Math.ceil(h.extentM + DUPLICATE_RADIUS_M));
}

/**
 * Heatmap intensity of one issue, 0–1 (the heat layer's max is 1; nearby issues add up).
 * Severity sets the base; repeat reports raise it: one report counts half, three or more count fully.
 */
export function heatWeight(severity: number, reportCount: number): number {
  const s = Math.min(10, Math.max(1, severity)) / 10;
  const reports = Math.min(1, 0.5 + 0.25 * (Math.max(1, Math.floor(reportCount)) - 1));
  return Math.round(s * reports * 1000) / 1000;
}
