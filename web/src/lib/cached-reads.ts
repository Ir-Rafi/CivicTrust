import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { IssueType, VisualClass } from "@/lib/ai/schemas";
import { TAGS } from "@/lib/cache-tags";
import {
  getIssueTotals,
  getPaymentSummary,
  listAssignees,
  listOrderFlags,
  listVolunteerCandidates,
  type OrderFlag,
} from "@/lib/dashboard";
import { flagCountsByAssignee, loadAccountabilityData } from "@/lib/accountability";
import { listHotspots } from "@/lib/hotspots";
import { densityCells } from "@/lib/public-density";
import { computeKpis } from "@/lib/kpi";
import { listPrivacyReviewQueue, listPublicRepairGallery } from "@/lib/privacy";
import type { PhotoPrivacyRecord } from "@/lib/privacy-rules";
import { listPublicIssues, listPublicLog } from "@/lib/public-log";
import { db } from "@/lib/supabase/server";
import { listAuditEntries, listContractorScorecards, listWardStats, verifyAuditChain } from "@/lib/workflow";

// Server-Component cached read layer using Next.js 16 Cache Components (`"use cache"`).
// CLI scripts (`pnpm kpi`, `pnpm smoke:*`) continue calling the uncached lib functions directly.
// Every write Server Action expires the matching tags via `expireTags(...)` for instant consistency.

const SHORT_LIVE = { stale: 30, revalidate: 60, expire: 300 } as const;
const MEDIUM_LIVE = { stale: 60, revalidate: 120, expire: 600 } as const;

/** Slim projection of issues for the OfficerQueue table and IssueMap (drops heavy JSON blobs). */
export type OfficerQueueSummaryItem = {
  id: number;
  issue_type: IssueType;
  visual_class: VisualClass;
  severity: number;
  status: string;
  report_count: number;
  road_name: string | null;
  area_en: string | null;
  area_bn: string | null;
  lat: number;
  lng: number;
  created_at: string;
};

export async function cachedPaymentSummary() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.workOrders, TAGS.repairProofs);
  return getPaymentSummary();
}

export async function cachedIssueTotals() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues);
  return getIssueTotals();
}

export async function cachedAssignees() {
  "use cache";
  cacheLife("minutes");
  cacheTag(TAGS.assignees);
  return listAssignees();
}

export async function cachedPublicIssues(limit = 50) {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues, TAGS.workOrders);
  return listPublicIssues(limit);
}

export async function cachedPublicLog(limit = 40) {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.audit, TAGS.issues, TAGS.workOrders);
  return listPublicLog(limit);
}

export async function cachedPublicRepairGallery(limit = 12) {
  "use cache";
  cacheLife(MEDIUM_LIVE);
  cacheTag(TAGS.privacy, TAGS.issues, TAGS.repairProofs);
  return listPublicRepairGallery(limit);
}

export async function cachedContractorScorecards() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.workOrders, TAGS.repairProofs, TAGS.ratings, TAGS.assignees);
  return listContractorScorecards();
}

export async function cachedWardStats() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues);
  return listWardStats();
}

export async function cachedOfficerQueueSummary(): Promise<OfficerQueueSummaryItem[]> {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues);

  const items: OfficerQueueSummaryItem[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db()
      .from("issues")
      .select("id, issue_type, visual_class, severity, status, report_count, road_name, area_en, area_bn, lat:location_lat, lng:location_lng, created_at")
      .order("severity", { ascending: false })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`cachedOfficerQueueSummary: ${error.message}`);
    const page = (data ?? []) as OfficerQueueSummaryItem[];
    items.push(...page);
    if (page.length < pageSize) return items;
  }
}

export async function cachedOrderFlagEntries(): Promise<[number, OrderFlag][]> {
  // Deadline flags must reflect database cron writes immediately; those writes cannot expire Next tags.
  // Keep the existing caller interface, while reading these small, time-sensitive flags per request.
  return [...(await listOrderFlags())];
}

export async function cachedHotspots() {
  "use cache";
  cacheLife(MEDIUM_LIVE);
  cacheTag(TAGS.issues, TAGS.reports);
  return listHotspots();
}

export async function cachedPrivacyReviewQueue(limit = 20) {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.privacy, TAGS.reports, TAGS.repairProofs);
  return listPrivacyReviewQueue(limit);
}

export async function cachedAuditChainStatus() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.audit);
  return verifyAuditChain();
}

export async function cachedAuditEntries(redact: boolean, limit = 100) {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.audit);
  return listAuditEntries({ limit, redact });
}

export async function cachedPublicAuditActivity() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.audit);
  const entries = await listAuditEntries({
    redact: true,
    limit: 30,
    actions: [
      "report_submitted", "report_merged", "ai_override", "work_order_created", "work_started",
      "work_order_cancelled", "work_order_overdue", "repair_proof_submitted", "repair_reviewed",
      "repair_confirmed", "repair_disputed", "payment_released",
    ],
  });
  return entries.map(({ id, action, created_at }) => ({ id, action, created_at }));
}

export async function cachedKpis(since: string | null) {
  "use cache";
  cacheLife(MEDIUM_LIVE);
  cacheTag(TAGS.kpis, TAGS.issues, TAGS.reports, TAGS.workOrders, TAGS.repairProofs, TAGS.audit, TAGS.ngoOffers);
  return computeKpis(since);
}

export async function cachedVolunteerCandidates(ngoId: number) {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues, TAGS.ngoOffers);
  return listVolunteerCandidates(ngoId);
}

export async function cachedAccountabilityData() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues, TAGS.workOrders, TAGS.repairProofs, TAGS.assignees);
  return loadAccountabilityData();
}

export async function cachedFlagCounts() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues, TAGS.workOrders, TAGS.repairProofs, TAGS.assignees);
  return flagCountsByAssignee();
}

/** Public home map: issue counts per ~450 m grid cell (never an issue's own position). */
export async function cachedDensityCells() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues);
  return densityCells(await cachedOfficerQueueSummary());
}

/** The newest civic report, as the public portal may show it: type, road, area, urgency and the AI's reason. */
export async function cachedLatestReport() {
  "use cache";
  cacheLife(SHORT_LIVE);
  cacheTag(TAGS.issues);
  const { data, error } = await db()
    .from("issues")
    .select(
      "id, issue_type, severity, road_name, area_en, area_bn, ai_reason_en, ai_reason_bn, created_at, reports(photo_path, display_photo_path, privacy_status, public_approved)",
    )
    .neq("status", "rejected")
    .order("created_at", { ascending: false })
    .order("created_at", { referencedTable: "reports", ascending: true })
    .limit(1)
    .limit(1, { referencedTable: "reports" })
    .maybeSingle();
  if (error) throw new Error(`latest report: ${error.message}`);
  return data as {
    reports: PhotoPrivacyRecord[];
    id: number;
    issue_type: IssueType;
    severity: number;
    road_name: string | null;
    area_en: string | null;
    area_bn: string | null;
    ai_reason_en: string | null;
    ai_reason_bn: string | null;
    created_at: string;
  } | null;
}
