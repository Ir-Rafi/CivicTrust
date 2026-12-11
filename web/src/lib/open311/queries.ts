import "server-only";
import type { VisualClass } from "@/lib/ai/schemas";
import { toPublicDisplayPhoto, type PhotoPrivacyRecord } from "@/lib/privacy-rules";
import { pickLandmark, PUBLIC_AUDIT_ACTIONS, publicEvent } from "@/lib/public-log-rules";
import { db, PHOTO_BUCKET } from "@/lib/supabase/server";
import {
  cellCentre,
  issueStatusesForGeoReport,
  requestPayload,
  serviceCodeFor,
  type Open311RequestParams,
  type Open311TimelineEvent,
} from "./rules";

type IssueRow = {
  id: number;
  issue_type: string;
  status: string;
  severity: number;
  visual_class: VisualClass;
  report_count: number;
  road_name: string | null;
  area_en: string | null;
  area_bn: string | null;
  ai_reason_en: string | null;
  ai_reason_bn: string | null;
  ai_confidence: number | null;
  created_at: string;
  updated_at: string;
  location_lat: number | null;
  location_lng: number | null;
  severity_components: { context?: Parameters<typeof pickLandmark>[0] } | null;
  wards: { code: string | null; name_en: string; name_bn: string | null } | null;
  work_orders: { id: number; status: string; deadline: string | null; created_at: string }[];
  reports: PhotoPrivacyRecord[];
};

const ISSUE_COLUMNS =
  "id, issue_type, status, severity, visual_class, report_count, road_name, area_en, area_bn, ai_reason_en, ai_reason_bn, ai_confidence, created_at, updated_at, location_lat, location_lng, severity_components, wards(code, name_en, name_bn), work_orders(id, status, deadline, created_at), reports(photo_path, display_photo_path, privacy_status, public_approved)";
const ACTIVE_ORDERS = new Set(["open", "in_progress", "submitted"]);
const FILTER_BATCH_SIZE = 200;
const AUDIT_PAGE_SIZE = 1000;

type AuditRow = {
  id: number;
  created_at: string;
  action: string;
  entity: string;
  entity_id: number;
  payload: Record<string, unknown> | null;
};

async function loadTimelines(rows: IssueRow[]): Promise<Map<number, Open311TimelineEvent[]>> {
  const timelines = new Map<number, Open311TimelineEvent[]>();
  if (!rows.length) return timelines;
  const orderIssue = new Map<number, number>();
  for (const row of rows) {
    for (const order of row.work_orders) orderIssue.set(order.id, row.id);
  }
  // Keep PostgREST filter URLs short even when a page has many large IDs.
  const batches: { entity: string; ids: number[] }[] = [];
  for (const [entity, ids] of [["issue", rows.map((row) => row.id)], ["work_order", [...orderIssue.keys()]]] as const) {
    for (let index = 0; index < ids.length; index += FILTER_BATCH_SIZE) {
      batches.push({ entity, ids: ids.slice(index, index + FILTER_BATCH_SIZE) });
    }
  }

  await Promise.all(batches.map(async ({ entity, ids }) => {
    let lastId = 0;
    for (;;) {
      const { data, error } = await db().from("audit_log")
        .select("id, created_at, action, entity, entity_id, payload")
        .eq("entity", entity)
        .in("entity_id", ids)
        .in("action", [...PUBLIC_AUDIT_ACTIONS])
        .gt("id", lastId)
        .order("id")
        .limit(AUDIT_PAGE_SIZE);
      if (error) throw new Error("Could not load the Open311 timeline");
      const events = (data ?? []) as AuditRow[];
      for (const row of events) {
        const issueId = row.entity === "issue" ? row.entity_id : orderIssue.get(row.entity_id);
        const event = publicEvent(row.action, row.payload);
        if (issueId === undefined || !event) continue;
        const timeline = timelines.get(issueId) ?? [];
        timeline.push({ id: row.id, at: row.created_at, kind: event.kind, verified_by: event.verifiedBy ?? null });
        timelines.set(issueId, timeline);
      }
      if (events.length < AUDIT_PAGE_SIZE) break;
      lastId = events[events.length - 1].id;
    }
  }));
  for (const timeline of timelines.values()) timeline.sort((a, b) => a.id - b.id);
  return timelines;
}

async function signDisplayPhotos(paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  // Batch signing applies the same toPublicDisplayPhoto allowlist as signedPublicDisplayUrl.
  const { data, error } = await db().storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
  if (error) return new Map();
  const urls = new Map<string, string>();
  for (const photo of data ?? []) {
    if (photo.path && photo.signedUrl && !photo.error) urls.set(photo.path, photo.signedUrl);
  }
  return urls;
}

async function loadIssues(query: Open311RequestParams): Promise<IssueRow[]> {
  let builder = db().from("issues").select(ISSUE_COLUMNS)
    .neq("status", "rejected")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .order("created_at", { ascending: false, referencedTable: "work_orders" })
    .order("id", { ascending: false, referencedTable: "work_orders" })
    .order("created_at", { ascending: true, referencedTable: "reports" })
    .order("id", { ascending: true, referencedTable: "reports" })
    .limit(1, { referencedTable: "reports" })
    .range(query.offset, query.offset + query.limit - 1);

  if (query.issueIds) builder = builder.in("id", query.issueIds);
  if (query.serviceCode) builder = builder.eq("issue_type", query.serviceCode);
  if (query.startDate) builder = builder.gte("created_at", query.startDate);
  if (query.endDate) builder = builder.lte("created_at", query.endDate);
  if (query.statuses) builder = builder.in("status", [...new Set(query.statuses.flatMap(issueStatusesForGeoReport))]);

  const { data, error } = await builder;
  if (error) throw new Error("Could not load Open311 requests");
  return (data ?? []) as unknown as IssueRow[];
}

export async function listOpen311Requests(
  query: Open311RequestParams,
  options: { extensions: boolean; withholdCoordinates: boolean; baseUrl: string },
) {
  if (query.issueIds?.length === 0) return [];
  let rows: IssueRow[];
  if (query.issueIds && query.issueIds.length > FILTER_BATCH_SIZE) {
    const batches: Promise<IssueRow[]>[] = [];
    for (let index = 0; index < query.issueIds.length; index += FILTER_BATCH_SIZE) {
      batches.push(loadIssues({ ...query, issueIds: query.issueIds.slice(index, index + FILTER_BATCH_SIZE) }));
    }
    rows = (await Promise.all(batches)).flat()
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  } else {
    rows = await loadIssues(query);
  }

  const displayPaths = rows.map((row) => row.reports[0] ? toPublicDisplayPhoto(row.reports[0])?.displayPhotoPath : undefined);
  const approvedPaths = [...new Set(displayPaths.filter((path): path is string => path !== undefined))];
  const [mediaUrls, timelines] = await Promise.all([
    signDisplayPhotos(approvedPaths),
    options.extensions ? loadTimelines(rows) : undefined,
  ]);

  return rows.flatMap((row, index) => {
    const serviceCode = serviceCodeFor(row.issue_type);
    if (!serviceCode) return [];
    const { location_lat: lat, location_lng: lng } = row;
    const path = displayPaths[index];
    const request = requestPayload({
      id: row.id, status: row.status, serviceCode,
      severity: row.severity, visual_class: row.visual_class, report_count: row.report_count,
      ai_reason_en: row.ai_reason_en, ai_reason_bn: row.ai_reason_bn, ai_confidence: row.ai_confidence,
      created_at: row.created_at, updated_at: row.updated_at,
      place: {
        road: row.road_name,
        area: row.area_en || row.area_bn ? { en: row.area_en, bn: row.area_bn } : null,
        landmark: pickLandmark(row.severity_components?.context),
      },
      deadline: row.work_orders.find((order) => ACTIVE_ORDERS.has(order.status))?.deadline ?? null,
      coordinates: options.withholdCoordinates || lat === null || lng === null ? null : cellCentre(lat, lng),
      mediaUrl: path ? mediaUrls.get(path) ?? null : null,
      ward: row.wards,
      timeline: timelines ? timelines.get(row.id) ?? [] : undefined,
    }, options.baseUrl);
    return request ? [request] : [];
  });
}
