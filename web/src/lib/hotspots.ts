import "server-only";
import { HOTSPOT_MIN_REPORTS, HOTSPOT_RADIUS_M, parseHotspotRow, rankHotspots, type Hotspot } from "@/lib/hotspot-rules";
import { db } from "@/lib/supabase/server";

/**
 * Report hotspots from PostGIS (report_hotspots(), DBSCAN over every report's own location),
 * officer order. Exact centres: officer screens only, never public actions.
 */
export async function listHotspots(): Promise<Hotspot[]> {
  const { data, error } = await db().rpc("report_hotspots", {
    radius_m: HOTSPOT_RADIUS_M,
    min_reports: HOTSPOT_MIN_REPORTS,
  });
  if (error) throw new Error(`report_hotspots: ${error.message}`);
  const rows = (data ?? []) as unknown[];
  return rankHotspots(rows.map(parseHotspotRow).filter((h): h is Hotspot => h !== null));
}
