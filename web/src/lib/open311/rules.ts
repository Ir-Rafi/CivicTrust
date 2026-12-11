import type { IssueType, VisualClass } from "@/lib/ai/schemas";
import { DENSITY_CELL_DEG } from "@/lib/public-density";
import { publicStage, type Landmark } from "@/lib/public-log-rules";

// Pure shaping for the Open311 (GeoReport v2) API. No database and no server-only imports,
// so the rules can be unit tested with `tsx --test`.
//
// Privacy rule for the whole module: the public may see a road name, the nearest named
// landmark and a coarse location. Never exact coordinates, reporter names or AI internals.

/** Where the public may place an issue: a road, an area and the nearest named landmark. */
export type Open311Place = {
  road: string | null;
  area: { en: string | null; bn: string | null } | null;
  landmark: Landmark | null;
};

export const OPEN311_SERVICE_CODES = [
  "pothole",
  "road_crack",
  "garbage",
  "open_drain",
  "waterlogging",
  "other",
] as const;
export type Open311ServiceCode = (typeof OPEN311_SERVICE_CODES)[number];

export type ServiceAttribute = {
  variable: string;
  code: string;
  name: string;
  datatype: "text" | "number";
  required: boolean;
  description: string;
  options?: string[];
};

export type ServiceDefinition = {
  service_code: Open311ServiceCode;
  service_name: string;
  service_name_bn: string;
  description: string;
  description_bn: string;
  keywords: string[];
  group: string;
};

const SEVERITY_ATTRIBUTE: ServiceAttribute = {
  variable: "severity",
  code: "severity",
  name: "AI urgency score (1-10)",
  datatype: "number",
  required: false,
  description: "Live urgency score computed by CivicTrust's AI from the citizen's photo.",
};

const SEVERITY_BAND_ATTRIBUTE: ServiceAttribute = {
  variable: "severity_band",
  code: "severity_band",
  name: "Urgency band",
  datatype: "text",
  required: false,
  description: "The band the urgency score falls in, matching the pilot service policy.",
  options: ["low", "medium", "high", "critical"],
};

const SEVERITY_VISUAL_ATTRIBUTE: ServiceAttribute = {
  variable: "severity_visual",
  code: "severity_visual",
  name: "What the photo shows",
  datatype: "text",
  required: false,
  description: "The AI visual assessment of the reported problem.",
  options: ["minor", "moderate", "severe"],
};

const REPORT_COUNT_ATTRIBUTE: ServiceAttribute = {
  variable: "report_count",
  code: "report_count",
  name: "Times reported",
  datatype: "number",
  required: false,
  description: "How many citizens reported this problem.",
};

const AI_REASON_EN_ATTRIBUTE: ServiceAttribute = {
  variable: "ai_reason_en",
  code: "ai_reason_en",
  name: "Why the AI rated it this way",
  datatype: "text",
  required: false,
  description: "The AI's explanation of the urgency score, in English.",
};

const AI_REASON_BN_ATTRIBUTE: ServiceAttribute = {
  variable: "ai_reason_bn",
  code: "ai_reason_bn",
  name: "Why the AI rated it this way (Bangla)",
  datatype: "text",
  required: false,
  description: "The AI's explanation of the urgency score, in Bangla.",
};

const AI_CONFIDENCE_ATTRIBUTE: ServiceAttribute = {
  variable: "ai_confidence",
  code: "ai_confidence",
  name: "AI confidence",
  datatype: "number",
  required: false,
  description: "How confident the AI was in its assessment, between 0 and 1.",
};

/**
 * The six services a city system can ask about. The codes are the project's own issue types,
 * so a CivicTrust issue and an Open311 service request stay the same thing.
 */
export const SERVICE_CATALOG: Record<Open311ServiceCode, ServiceDefinition> = {
  pothole: {
    service_code: "pothole",
    service_name: "Pothole",
    service_name_bn: "গর্ত",
    description: "A pothole or sinkhole in a public road.",
    description_bn: "সরকারি রাস্তায় গর্ত বা ধসে যাওয়া জায়গা।",
    keywords: ["pothole", "hole", "sinkhole", "road damage", "গর্ত", "খাদা"],
    group: "Roads",
  },
  road_crack: {
    service_code: "road_crack",
    service_name: "Road crack",
    service_name_bn: "রাস্তায় ফাটল",
    description: "A crack or broken surface in a public road.",
    description_bn: "সরকারি রাস্তায় ফাটল বা ভাঙা পৃষ্ঠতল।",
    keywords: ["crack", "fissure", "road surface", "ফাটল", "চিড়"],
    group: "Roads",
  },
  garbage: {
    service_code: "garbage",
    service_name: "Garbage pile",
    service_name_bn: "ময়লার স্তূপ",
    description: "Rubbish left on a road, a footpath or a public place.",
    description_bn: "রাস্তা, ফুটপাথ বা সর্বজনীন জায়গায় ফেলে রাখা ময়লা।",
    keywords: ["garbage", "waste", "rubbish", "dumping", "আবর্জনা", "ময়লা", "ফেলা"],
    group: "Sanitation",
  },
  open_drain: {
    service_code: "open_drain",
    service_name: "Open drain",
    service_name_bn: "খোলা ড্রেন",
    description: "An open drain that is blocked or damaged.",
    description_bn: "খোলা ড্রেন যা বন্ধ বা ক্ষতিগ্রস্ত হয়েছে।",
    keywords: ["drain", "drain cover", "sewer", "blockage", "নালি", "ড্রেন", "ঢাকনা"],
    group: "Drainage",
  },
  waterlogging: {
    service_code: "waterlogging",
    service_name: "Waterlogging",
    service_name_bn: "জলাবদ্ধতা",
    description: "Water standing on a road or in a low-lying area.",
    description_bn: "রাস্তা বা নিচু এলাকায় জমে থাকা পানি।",
    keywords: ["waterlogging", "flooding", "water", "ponding", "জলাবদ্ধ", "বন্যা", "পানি"],
    group: "Drainage",
  },
  other: {
    service_code: "other",
    service_name: "Other civic problem",
    service_name_bn: "অন্যান্য সমস্যা",
    description: "Another civic problem on a public road or in a public place.",
    description_bn: "সরকারি রাস্তা বা সর্বজনীন জায়গার আরেকটি নাগরিক সমস্যা।",
    keywords: ["other", "civic", "street", "অন্যান্য", "সমস্যা"],
    group: "Other",
  },
};

/** The service code for an issue type, or null when the type is not one we publish. */
export function serviceCodeFor(issueType: IssueType | string): Open311ServiceCode | null {
  return (OPEN311_SERVICE_CODES as readonly string[]).includes(issueType) ? (issueType as Open311ServiceCode) : null;
}

export type GeoReportStatusValue = "open" | "closed";
export const GEO_REPORT_STATUSES = ["open", "closed"] as const;

const STATUS_BY_STAGE = {
  reported: { status: "open", notes: "Reported - waiting for an officer to verify", notesBn: "রিপোর্ট হয়েছে - কর্মকর্তার যাচাইয়ের অপেক্ষায়" },
  assigned: { status: "open", notes: "Assigned to a contractor", notesBn: "ঠিকাদারকে দায়িত্ব দেওয়া হয়েছে" },
  fixed: { status: "closed", notes: "Repaired - awaiting citizen confirmation", notesBn: "মেরামত হয়েছে - নাগরিকের নিশ্চিতকরণের অপেক্ষায়" },
  confirmed: { status: "closed", notes: "Repaired and confirmed by a citizen", notesBn: "নাগরিক নিশ্চিত করেছেন" },
  disputed: { status: "open", notes: "Repair disputed - back with the ward office", notesBn: "মেরামত নিয়ে দ্বন্দ্ব - আবার কর্মকর্তার কাছে" },
} as const;

const PUBLIC_ISSUE_STATUSES = ["reported", "verified", "assigned", "in_progress", "fixed", "confirmed", "disputed"] as const;
type PublicIssueStatus = (typeof PUBLIC_ISSUE_STATUSES)[number];

export function geoReportStatusFor(status: string) {
  const stage = publicStage(status);
  if (!stage) return null;
  const notes = status === "in_progress"
    ? { notes: "Repair work in progress", notesBn: "মেরামতের কাজ চলছে" }
    : STATUS_BY_STAGE[stage];
  return { ...STATUS_BY_STAGE[stage], ...notes, detailedStatus: status as PublicIssueStatus };
}

export function issueStatusesForGeoReport(status: GeoReportStatusValue): PublicIssueStatus[] {
  return PUBLIC_ISSUE_STATUSES.filter((value) => geoReportStatusFor(value)?.status === status);
}

/** The public identifier for an issue, matching the CT- number the app already shows. */
export function serviceRequestId(issueId: number): string {
  return `CT-${issueId}`;
}

/** The issue id behind a service request id, or null when the id is not one of ours. */
export function parseServiceRequestId(value: string): number | null {
  const match = /^CT-(\d+)$/.exec(value.trim());
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * The issue ids named by a `service_request_id` filter.
 *
 * `undefined` means no filter was given. An empty array means a filter was given but named
 * no valid id, which must match nothing. Treating that empty array as "no filter" would
 * return every published request to a client that asked for one specific one.
 */
export function parseServiceRequestIds(raw: string | null | undefined): number[] | undefined {
  if (raw === null || raw === undefined) return undefined;
  return [...new Set(raw.split(",").map(parseServiceRequestId).filter((id): id is number => id !== null))];
}

/** The urgency band for a severity score, matching the bands in the pilot service policy. */
export function severityBand(severity: number): "low" | "medium" | "high" | "critical" {
  if (severity >= 8) return "critical";
  if (severity >= 5) return "high";
  if (severity >= 3) return "medium";
  return "low";
}

/**
 * The centre of the grid cell that holds the point. This is the same coarse position the
 * public density map already draws, so the API reveals nothing the public map does not.
 */
export function cellCentre(lat: number, lng: number): { lat: number; lng: number } {
  const row = Math.floor(lat / DENSITY_CELL_DEG);
  const col = Math.floor(lng / DENSITY_CELL_DEG);
  return {
    lat: Number(((row + 0.5) * DENSITY_CELL_DEG).toFixed(3)),
    lng: Number(((col + 0.5) * DENSITY_CELL_DEG).toFixed(3)),
  };
}

export type Open311Attribute = {
  attribute_id: string;
  value: string;
  datatype: "text" | "number";
  name: string;
};

/**
 * The published attributes of one request. Only the values the public already sees; the
 * severity breakdown is left out because it carries road and facility distances.
 */
export function serviceAttributes(input: {
  severity: number;
  visual_class: VisualClass;
  report_count: number;
  ai_reason_en: string | null;
  ai_reason_bn: string | null;
  ai_confidence: number | null;
}): Open311Attribute[] {
  const attributes: Open311Attribute[] = [
    {
      attribute_id: "severity",
      value: String(input.severity),
      datatype: "number",
      name: SEVERITY_ATTRIBUTE.name,
    },
    {
      attribute_id: "severity_band",
      value: severityBand(input.severity),
      datatype: "text",
      name: SEVERITY_BAND_ATTRIBUTE.name,
    },
    {
      attribute_id: "severity_visual",
      value: input.visual_class,
      datatype: "text",
      name: SEVERITY_VISUAL_ATTRIBUTE.name,
    },
    {
      attribute_id: "report_count",
      value: String(input.report_count),
      datatype: "number",
      name: REPORT_COUNT_ATTRIBUTE.name,
    },
  ];

  if (input.ai_reason_en) {
    attributes.push({
      attribute_id: "ai_reason_en",
      value: input.ai_reason_en,
      datatype: "text",
      name: AI_REASON_EN_ATTRIBUTE.name,
    });
  }
  if (input.ai_reason_bn) {
    attributes.push({
      attribute_id: "ai_reason_bn",
      value: input.ai_reason_bn,
      datatype: "text",
      name: AI_REASON_BN_ATTRIBUTE.name,
    });
  }
  if (input.ai_confidence !== null && input.ai_confidence !== undefined) {
    attributes.push({
      attribute_id: "ai_confidence",
      value: String(input.ai_confidence),
      datatype: "number",
      name: AI_CONFIDENCE_ATTRIBUTE.name,
    });
  }

  return attributes;
}

/** Where the problem is, in words: road, area and nearest landmark. Never coordinates. */
export function publicAddress(place: Open311Place): string {
  const parts: string[] = [];
  if (place.road) parts.push(place.road);
  const area = place.area?.en ?? place.area?.bn;
  if (area) parts.push(area);
  if (place.landmark) parts.push(`near ${place.landmark.name}`);
  return parts.join(", ");
}

/** The plain-language description of one request, built only from public facts. */
export function requestDescription(input: {
  serviceName: string;
  place: Open311Place;
  aiReasonEn: string | null;
}): string {
  const where = publicAddress(input.place);
  const lead = where
    ? `${input.serviceName} reported on ${where}.`
    : `${input.serviceName} reported in the pilot area.`;
  return input.aiReasonEn ? `${lead} AI observation: ${input.aiReasonEn}` : lead;
}

/** The notice a city system shows a citizen: what the request is and where to follow it. */
export function serviceNotice(issueId: number, baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `CivicTrust service request ${serviceRequestId(issueId)}. Track it at ${base}/citizen/issues/${issueId}`;
}

// -------------------------------------------------------------- query parameters

export const OPEN311_MAX_LIMIT = 1000;

/** The problem with a query parameter, or null when it is usable. */
export type QueryProblem = { parameter: string; message: string };

export type Open311RequestParams = {
  limit: number;
  offset: number;
  serviceCode?: string;
  statuses?: GeoReportStatusValue[];
  issueIds?: number[];
  startDate?: string;
  endDate?: string;
};

/**
 * A whole number within a range. A missing parameter takes the default; anything that is
 * present but not a number is a mistake the client needs to hear about, not a silent empty
 * page.
 */
function wholeNumber(
  raw: string | null,
  fallback: number,
  parameter: string,
  min: number,
  max: number,
  problems: QueryProblem[],
): number {
  if (raw === null || raw.trim() === "") return fallback;
  const value = Number(raw.trim());
  if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(value)) {
    problems.push({ parameter, message: `must be a whole number` });
    return fallback;
  }
  if (value < min || value > max) {
    problems.push({ parameter, message: `must be between ${min} and ${max}` });
    return fallback;
  }
  return value;
}

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

function isoDate(raw: string | null, parameter: string, problems: QueryProblem[]): number | undefined {
  if (!raw?.trim()) return undefined;
  const value = raw.trim();
  const date = value.slice(0, 10);
  const midnight = Date.parse(date);
  const timestamp = Date.parse(value);
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)
    || !Number.isFinite(timestamp) || !Number.isFinite(midnight)
    || new Date(midnight).toISOString().slice(0, 10) !== date) {
    problems.push({ parameter, message: "must be a valid ISO 8601 date or date-time with a time zone" });
    return undefined;
  }
  return timestamp;
}

export function parseRequestParams(query: URLSearchParams, now = Date.now()): { params: Open311RequestParams; problems: QueryProblem[] } {
  const problems: QueryProblem[] = [];
  const issueIds = parseServiceRequestIds(query.get("service_request_id"));
  if (issueIds !== undefined) {
    if (issueIds.length > OPEN311_MAX_LIMIT) {
      problems.push({ parameter: "service_request_id", message: "supports up to 1000 IDs" });
    }
    return { params: { limit: OPEN311_MAX_LIMIT, offset: 0, issueIds }, problems };
  }

  const limit = wholeNumber(query.get("limit"), OPEN311_MAX_LIMIT, "limit", 1, OPEN311_MAX_LIMIT, problems);
  const offset = wholeNumber(query.get("offset"), 0, "offset", 0, 1_000_000, problems);
  const serviceCode = query.get("service_code")?.trim() || undefined;
  if (serviceCode !== undefined && serviceCodeFor(serviceCode) === null) {
    problems.push({ parameter: "service_code", message: "is not a published service code" });
  }

  const statuses: GeoReportStatusValue[] = [];
  for (const value of query.get("status")?.split(",").map((part) => part.trim()).filter(Boolean) ?? []) {
    if (value === "open" || value === "closed") statuses.push(value);
    else problems.push({ parameter: "status", message: "must be open or closed" });
  }

  const start = isoDate(query.get("start_date"), "start_date", problems);
  const end = isoDate(query.get("end_date"), "end_date", problems);
  const dateOnlyEnd = /^\d{4}-\d{2}-\d{2}$/.test(query.get("end_date")?.trim() ?? "");
  const endAt = end !== undefined
    ? end + (dateOnlyEnd ? 24 * 60 * 60 * 1000 - 1 : 0)
    : start === undefined ? now : Math.min(now, start + NINETY_DAYS_MS);
  const startAt = start ?? endAt - NINETY_DAYS_MS;
  if (endAt - startAt > NINETY_DAYS_MS || endAt < startAt) {
    problems.push({ parameter: "end_date", message: "must be on or after start_date and within 90 days" });
  }

  return {
    params: {
      limit, offset, serviceCode,
      statuses: statuses.length ? statuses : undefined,
      startDate: new Date(startAt).toISOString(),
      endDate: new Date(endAt).toISOString(),
    },
    problems,
  };
}

export function serviceSummary(code: Open311ServiceCode, extensions: boolean) {
  const service = SERVICE_CATALOG[code];
  return {
    service_code: code,
    service_name: service.service_name,
    description: service.description,
    metadata: true,
    type: "realtime",
    keywords: service.keywords.join(","),
    group: service.group,
    ...(extensions ? { extensions: { service_name_bn: service.service_name_bn, description_bn: service.description_bn } } : {}),
  };
}

export function serviceDefinition(code: Open311ServiceCode) {
  const attributes = [
    SEVERITY_ATTRIBUTE, SEVERITY_BAND_ATTRIBUTE, SEVERITY_VISUAL_ATTRIBUTE,
    REPORT_COUNT_ATTRIBUTE, AI_REASON_EN_ATTRIBUTE, AI_REASON_BN_ATTRIBUTE, AI_CONFIDENCE_ATTRIBUTE,
  ];
  return {
    service_code: code,
    attributes: attributes.map((attribute, index) => ({
      variable: false,
      code: attribute.code,
      datatype: attribute.options ? "singlevaluelist" : attribute.datatype,
      required: false,
      datatype_description: attribute.name,
      order: index + 1,
      description: attribute.description,
      values: attribute.options?.map((key) => ({ key, name: key })) ?? [],
    })),
  };
}

export type Open311TimelineEvent = { id: number; at: string; kind: string; verified_by: "ai" | "officer" | null };

export function requestPayload(input: {
  id: number;
  status: string;
  serviceCode: Open311ServiceCode;
  place: Open311Place;
  severity: number;
  visual_class: VisualClass;
  report_count: number;
  ai_reason_en: string | null;
  ai_reason_bn: string | null;
  ai_confidence: number | null;
  created_at: string;
  updated_at: string;
  deadline: string | null;
  coordinates: { lat: number; lng: number } | null;
  mediaUrl: string | null;
  ward: { code: string | null; name_en: string; name_bn: string | null } | null;
  timeline?: Open311TimelineEvent[];
}, baseUrl: string) {
  const status = geoReportStatusFor(input.status);
  if (!status) return null;
  const service = SERVICE_CATALOG[input.serviceCode];
  const ward = input.ward;
  return {
    service_request_id: serviceRequestId(input.id),
    status: status.status,
    status_notes: status.notes,
    service_name: service.service_name,
    service_code: service.service_code,
    description: requestDescription({ serviceName: service.service_name, place: input.place, aiReasonEn: input.ai_reason_en }),
    agency_responsible: ward ? (ward.code ? `Ward ${ward.code} — ${ward.name_en}` : ward.name_en) : input.place.area?.en ?? "Dhaka",
    service_notice: serviceNotice(input.id, baseUrl),
    requested_datetime: input.created_at,
    updated_datetime: input.updated_at,
    expected_datetime: input.deadline,
    address: publicAddress(input.place),
    address_id: null,
    zipcode: null,
    lat: input.coordinates?.lat ?? null,
    long: input.coordinates?.lng ?? null,
    media_url: input.mediaUrl,
    ...(input.timeline ? {
      extensions: {
        severity: input.severity,
        detailed_status: status.detailedStatus,
        status_notes_bn: status.notesBn,
        agency_responsible_bn: ward?.name_bn ?? input.place.area?.bn ?? null,
        coordinates_precision: input.coordinates ? "grid_cell_centre_450m" : "withheld",
        timeline: input.timeline,
        attributes: serviceAttributes(input),
      },
    } : {}),
  };
}

const itemTags: Record<string, string> = {
  services: "service", service_requests: "request", attributes: "attribute",
  values: "value", endpoints: "endpoint", formats: "format", errors: "error", timeline: "event",
};
const xmlEntities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

export function open311Xml(root: string, value: unknown): string {
  function element(tag: string, entry: unknown): string {
    if (entry === null || entry === undefined) return `<${tag}/>`;
    const contents = Array.isArray(entry)
      ? entry.map((item) => element(itemTags[tag] ?? "item", item)).join("")
      : typeof entry === "object"
        ? Object.entries(entry).map(([key, item]) => element(key, item)).join("")
        : String(entry).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/[&<>"']/g, (char) => xmlEntities[char]);
    return `<${tag}>${contents}</${tag}>`;
  }
  return `<?xml version="1.0" encoding="utf-8"?>${element(root, value)}`;
}
