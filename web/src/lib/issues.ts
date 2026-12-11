import "server-only";
import type { IssueType, VisualClass } from "@/lib/ai/schemas";
import { roadDamageConfig } from "@/lib/env";
import { signedPublicDisplayUrl } from "@/lib/privacy";
import type { PrivacyStatus } from "@/lib/privacy-rules";
import type { StoredSeverity } from "@/lib/reports";
import { signedPhotoUrl } from "@/lib/reports";
import { resolveDisplayedRoadDamage, type RoadDamageBox, type RoadDamageDetectionResult, type YoloxMode } from "@/lib/road-damage-rules";
import { db } from "@/lib/supabase/server";

export type IssueStatus =
  | "reported"
  | "verified"
  | "assigned"
  | "in_progress"
  | "fixed"
  | "confirmed"
  | "disputed"
  | "rejected";

export type IssueDetail = {
  id: number;
  issue_type: IssueType;
  visual_class: VisualClass;
  severity: number;
  severity_components: StoredSeverity;
  ai_confidence: number | null;
  ai_reason_en: string | null;
  ai_reason_bn: string | null;
  status: IssueStatus;
  report_count: number;
  road_name: string | null;
  /** OpenStreetMap area (suburb level), when it was recorded. */
  area_en: string | null;
  area_bn: string | null;
  /** Exact location: officer and crew screens only. */
  lat: number;
  lng: number;
  created_at: string;
  /** Signed URL of the private original. Officer and crew screens only. */
  photoUrl: string | null;
  /**
   * Signed URL of the approved blurred display copy, or null when the photo has not been
   * approved for public display. Public pages must use this and never `photoUrl`.
   */
  displayPhotoUrl: string | null;
  roadDamageBoxes: RoadDamageBox[];
  roadDamageMode: YoloxMode | null;
};

export async function getIssue(id: number, { includeOriginal = false } = {}): Promise<IssueDetail | null> {
  const { data, error } = await db()
    .from("issues")
    .select(
      "id, issue_type, visual_class, severity, severity_components, ai_confidence, ai_reason_en, ai_reason_bn, status, report_count, road_name, area_en, area_bn, lat:location_lat, lng:location_lng, created_at, reports(photo_path, display_photo_path, privacy_status, public_approved, created_at, road_damage_result, road_damage_mode)",
    )
    .eq("id", id)
    .order("created_at", { referencedTable: "reports", ascending: true })
    .maybeSingle();
  if (error) throw new Error(`getIssue: ${error.message}`);
  if (!data) return null;
  type ReportSummary = {
    photo_path: string;
    display_photo_path: string | null;
    privacy_status: PrivacyStatus;
    public_approved: boolean;
    road_damage_result?: RoadDamageDetectionResult | null;
    road_damage_mode?: YoloxMode | null;
  };
  const { reports, ...issue } = data as typeof data & { reports: ReportSummary[] };
  const first = reports[0];
  const display = resolveDisplayedRoadDamage({
    runtimeMode: roadDamageConfig().mode,
    storedMode: first?.road_damage_mode ?? null,
    result: first?.road_damage_result ?? null,
  });
  return {
    ...(issue as Omit<IssueDetail, "photoUrl" | "displayPhotoUrl" | "roadDamageBoxes" | "roadDamageMode">),
    photoUrl: first && includeOriginal ? await signedPhotoUrl(first.photo_path) : null,
    // Only an approved blurred display copy, so a public page can never expose the original.
    displayPhotoUrl: first ? await signedPublicDisplayUrl(first) : null,
    roadDamageBoxes: display.boxes,
    roadDamageMode: display.mode,
  };
}

export type MyReport = {
  id: number;
  created_at: string;
  merged_as_duplicate: boolean;
  issue: { id: number; issue_type: IssueType; severity: number; status: IssueStatus; ai_reason_en: string | null; ai_reason_bn: string | null };
};

/** Reports sent by one signed-in citizen, newest first. */
export async function listReportsBy(reporterUserId: string, limit = 20): Promise<MyReport[]> {
  const { data, error } = await db()
    .from("reports")
    .select("id, created_at, merged_as_duplicate, issue:issues(id, issue_type, severity, status, ai_reason_en, ai_reason_bn)")
    .eq("reporter_user_id", reporterUserId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`listReportsBy: ${error.message}`);
  return data as unknown as MyReport[];
}
