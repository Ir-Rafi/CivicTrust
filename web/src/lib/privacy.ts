import "server-only";
import { z } from "zod";
import type { IssueType } from "@/lib/ai/schemas";
import { audit } from "@/lib/audit";
import { privacyConfigured, privacyEnv } from "@/lib/env";
import { pickLandmark, type Landmark } from "@/lib/public-log-rules";
import type { LocationContext } from "@/lib/severity";
import {
  buildDisplayPhotoPath,
  evaluatePrivacyOutcome,
  isSafeDisplayPath,
  PRIVACY_REGION_KINDS,
  toPublicDisplayPhoto,
  type PhotoPrivacyRecord,
  type PrivacyDetectorOutcome,
  type PrivacyEvaluation,
  type PrivacyStatus,
} from "@/lib/privacy-rules";
import { db, PHOTO_BUCKET } from "@/lib/supabase/server";
import { signedPhotoUrl } from "@/lib/storage";

const blurResponseSchema = z.object({
  blurred_image_base64: z.string().min(1),
  mime_type: z.enum(["image/jpeg", "image/png", "image/webp"]).default("image/jpeg"),
  detector_version: z.string().min(1).max(120),
  duration_ms: z.number().nonnegative().optional(),
  uncertain: z.boolean().default(false),
  boxes: z
    .array(
      z.object({
        kind: z.enum(PRIVACY_REGION_KINDS),
        bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
        confidence: z.number().min(0).max(1),
      }),
    )
    .default([]),
});

export type BlurPrivacyResult = {
  evaluation: PrivacyEvaluation;
  blurredBytes: Buffer | null;
  blurredMimeType: string | null;
};

export type StoredPrivacyFields = {
  display_photo_path: string | null;
  privacy_status: PrivacyStatus;
  privacy_detector_version: string | null;
  privacy_result: Record<string, unknown>;
  public_approved: false;
};

const shortError = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);

/**
 * Call the server-side face/licence-plate blurring inference service.
 * Never throws: failures or missing service config degrade cleanly to `failed` / `needs_review`
 * so citizen/contractor uploads succeed while public publication remains strictly blocked.
 */
export async function blurPrivacyRegions(input: {
  bytes: Buffer;
  mimeType: string;
  geminiFlagged: boolean | null;
  timeoutMs?: number;
}): Promise<BlurPrivacyResult> {
  if (!privacyConfigured()) {
    const detector: PrivacyDetectorOutcome = {
      ok: false,
      detectorVersion: null,
      error: "privacy_service_unconfigured",
      durationMs: 0,
      unconfigured: true,
    };
    return {
      evaluation: evaluatePrivacyOutcome({ detector, geminiFlagged: input.geminiFlagged }),
      blurredBytes: null,
      blurredMimeType: null,
    };
  }

  const env = privacyEnv();
  const timeoutMs = Math.max(500, Math.min(input.timeoutMs ?? env.PRIVACY_TIMEOUT_MS, env.PRIVACY_TIMEOUT_MS));
  const started = Date.now();
  const endpoint = `${env.PRIVACY_SERVICE_URL.replace(/\/+$/, "")}/v1/privacy/blur`;

  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (env.PRIVACY_SERVICE_TOKEN) {
      headers.authorization = `Bearer ${env.PRIVACY_SERVICE_TOKEN}`;
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        image_base64: input.bytes.toString("base64"),
        mime_type: input.mimeType,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const detector: PrivacyDetectorOutcome = {
        ok: false,
        detectorVersion: null,
        error: `http_${res.status}`,
        durationMs: Date.now() - started,
      };
      return {
        evaluation: evaluatePrivacyOutcome({ detector, geminiFlagged: input.geminiFlagged }),
        blurredBytes: null,
        blurredMimeType: null,
      };
    }

    const parsed = blurResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      const detector: PrivacyDetectorOutcome = {
        ok: false,
        detectorVersion: null,
        error: "invalid_detector_response",
        durationMs: Date.now() - started,
      };
      return {
        evaluation: evaluatePrivacyOutcome({ detector, geminiFlagged: input.geminiFlagged }),
        blurredBytes: null,
        blurredMimeType: null,
      };
    }

    const blurredBytes = Buffer.from(parsed.data.blurred_image_base64, "base64");
    const hasBlurredCopy = blurredBytes.length > 0;
    const detector: PrivacyDetectorOutcome = {
      ok: true,
      detectorVersion: parsed.data.detector_version,
      boxes: parsed.data.boxes,
      uncertain: parsed.data.uncertain,
      durationMs: parsed.data.duration_ms ?? Date.now() - started,
      hasBlurredCopy,
    };
    const evaluation = evaluatePrivacyOutcome({ detector, geminiFlagged: input.geminiFlagged });
    return {
      evaluation,
      blurredBytes: hasBlurredCopy ? blurredBytes : null,
      blurredMimeType: hasBlurredCopy ? parsed.data.mime_type : null,
    };
  } catch (e) {
    const detector: PrivacyDetectorOutcome = {
      ok: false,
      detectorVersion: null,
      error: shortError(e),
      durationMs: Date.now() - started,
    };
    return {
      evaluation: evaluatePrivacyOutcome({ detector, geminiFlagged: input.geminiFlagged }),
      blurredBytes: null,
      blurredMimeType: null,
    };
  }
}

/**
 * Run privacy blurring and upload the separate blurred display copy under `display/...`
 * in the private photos bucket. Returns DB columns ready to persist on `reports` or `repair_proofs`.
 */
export async function processAndUploadDisplayPhoto(input: {
  bytes: Buffer;
  mimeType: string;
  kind: "report" | "repair";
  scopeKey?: string | number;
  geminiFlagged: boolean | null;
  timeoutMs?: number;
}): Promise<{ fields: StoredPrivacyFields; evaluation: PrivacyEvaluation }> {
  const result = await blurPrivacyRegions(input);
  let displayPath: string | null = null;
  let uploadError: string | null = null;

  if (result.blurredBytes && result.blurredMimeType) {
    const candidatePath = buildDisplayPhotoPath(input.kind, result.blurredMimeType, crypto.randomUUID(), input.scopeKey);
    const { error } = await db().storage.from(PHOTO_BUCKET).upload(candidatePath, result.blurredBytes, {
      contentType: result.blurredMimeType,
      upsert: false,
    });
    if (error) {
      uploadError = `display_upload_failed:${shortError(error.message)}`;
    } else {
      displayPath = candidatePath;
    }
  }

  const finalStatus: PrivacyStatus = uploadError ? "failed" : result.evaluation.status;
  const holdReason = uploadError ?? result.evaluation.holdReason;
  const evaluation: PrivacyEvaluation = {
    ...result.evaluation,
    status: finalStatus,
    holdReason,
  };

  return {
    evaluation,
    fields: {
      display_photo_path: displayPath,
      privacy_status: finalStatus,
      privacy_detector_version: evaluation.detectorVersion,
      privacy_result: {
        boxes: evaluation.boxes,
        counts: evaluation.counts,
        min_confidence: evaluation.minConfidence,
        gemini_flagged: evaluation.geminiFlagged,
        hold_reason: holdReason,
        duration_ms: evaluation.durationMs,
      },
      public_approved: false,
    },
  };
}

/** Record an audit entry for automatic privacy processing (never stores raw image bytes). */
export async function auditPrivacyProcessed(input: {
  entity: "report" | "repair_proof";
  entityId: number;
  evaluation: PrivacyEvaluation;
  hasDisplayCopy: boolean;
}): Promise<void> {
  await audit({
    actorRole: "ai",
    actorName: input.evaluation.detectorVersion ? `Privacy blur (${input.evaluation.detectorVersion})` : "Privacy blur",
    action: "photo_privacy_processed",
    entity: input.entity,
    entityId: input.entityId,
    payload: {
      privacy_status: input.evaluation.status,
      hold_reason: input.evaluation.holdReason,
      detector_version: input.evaluation.detectorVersion,
      counts: input.evaluation.counts,
      min_confidence: input.evaluation.minConfidence,
      gemini_flagged: input.evaluation.geminiFlagged,
      has_display_copy: input.hasDisplayCopy,
      duration_ms: input.evaluation.durationMs,
    },
  });
}

const privacyReviewSchema = z.object({
  kind: z.enum(["report", "repair_proof"]),
  id: z.number().int().positive(),
  actorName: z.string().trim().min(1).max(120),
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

/**
 * Officer review decision for a blurred display copy.
 * Refuses approval unless a separate `display/...` blurred copy exists.
 */
export async function reviewPhotoPrivacy(input: z.input<typeof privacyReviewSchema>) {
  const values = privacyReviewSchema.parse(input);
  const table = values.kind === "report" ? "reports" : "repair_proofs";

  const { data: row, error } = await db()
    .from(table)
    .select("id, photo_path, display_photo_path, privacy_status, public_approved")
    .eq("id", values.id)
    .single();
  if (error || !row) throw new Error(`load ${values.kind} ${values.id}: ${error?.message ?? "not found"}`);

  if (values.approve) {
    if (!isSafeDisplayPath(row.display_photo_path, row.photo_path)) {
      throw new Error("cannot approve photo for public display without a separate blurred display copy");
    }
    if (row.privacy_status === "failed") {
      throw new Error("cannot approve a photo whose privacy blur failed; re-run blurring first");
    }
  }

  const nextStatus: PrivacyStatus = values.approve ? "ready" : "needs_review";
  const reviewedAt = new Date().toISOString();
  const { error: updateError } = await db()
    .from(table)
    .update({
      privacy_status: nextStatus,
      public_approved: values.approve,
      privacy_reviewed_by: values.actorName,
      privacy_reviewed_at: reviewedAt,
    })
    .eq("id", values.id);
  if (updateError) throw new Error(`update ${values.kind} privacy review: ${updateError.message}`);

  await audit({
    actorRole: "officer",
    actorName: values.actorName,
    action: "photo_privacy_reviewed",
    entity: values.kind,
    entityId: values.id,
    payload: {
      approved: values.approve,
      previous_status: row.privacy_status,
      next_status: nextStatus,
      reason: values.reason ?? null,
    },
  });

  return { id: values.id, kind: values.kind, privacy_status: nextStatus, public_approved: values.approve, reviewed_at: reviewedAt };
}

/**
 * Resolve a short-lived signed URL ONLY for an approved blurred display copy.
 * Returns null if the photo is unreviewed, failed, or lacks a safe `display/...` copy.
 */
export async function signedPublicDisplayUrl(record: PhotoPrivacyRecord): Promise<string | null> {
  const safe = toPublicDisplayPhoto(record);
  if (!safe) return null;
  return signedPhotoUrl(safe.displayPhotoPath);
}

export type PrivacyReviewItem = {
  kind: "report" | "repair_proof";
  id: number;
  issueId: number;
  issueType: IssueType;
  roadName: string | null;
  areaEn: string | null;
  areaBn: string | null;
  createdAt: string;
  privacyStatus: PrivacyStatus;
  publicApproved: boolean;
  detectorVersion: string | null;
  holdReason: string | null;
  counts: { face: number; license_plate: number };
  /** Signed URL to private original — for authenticated officers only. */
  originalUrl: string | null;
  /** Signed URL to blurred display copy when generated. */
  displayUrl: string | null;
};

async function signAny(path: string | null): Promise<string | null> {
  if (!path) return null;
  return signedPhotoUrl(path);
}

function parsePrivacyMeta(raw: unknown): { holdReason: string | null; counts: { face: number; license_plate: number } } {
  if (!raw || typeof raw !== "object") return { holdReason: null, counts: { face: 0, license_plate: 0 } };
  const obj = raw as Record<string, unknown>;
  const c = (obj.counts && typeof obj.counts === "object" ? obj.counts : {}) as Record<string, unknown>;
  return {
    holdReason: typeof obj.hold_reason === "string" ? obj.hold_reason : null,
    counts: {
      face: typeof c.face === "number" ? c.face : 0,
      license_plate: typeof c.license_plate === "number" ? c.license_plate : 0,
    },
  };
}

/**
 * Officer-only queue of report and repair photos still awaiting a privacy decision.
 * Leaves out photos an officer already decided on (approved or kept private), reports merged into
 * an existing issue (that issue's own photo is reviewed instead) and photos of rejected issues,
 * which are never published.
 */
export async function listPrivacyReviewQueue(limit = 30): Promise<PrivacyReviewItem[]> {
  const perTable = Math.max(5, Math.min(limit, 60));
  const [reportsRes, proofsRes] = await Promise.all([
    db()
      .from("reports")
      .select(
        "id, issue_id, photo_path, display_photo_path, privacy_status, privacy_detector_version, privacy_result, public_approved, created_at, issues!inner(issue_type, road_name, area_en, area_bn, status)",
      )
      .eq("public_approved", false)
      .is("privacy_reviewed_at", null)
      .eq("merged_as_duplicate", false)
      .neq("issues.status", "rejected")
      .order("created_at", { ascending: false })
      .limit(perTable),
    db()
      .from("repair_proofs")
      .select(
        "id, work_order_id, photo_path, display_photo_path, privacy_status, privacy_detector_version, privacy_result, public_approved, created_at, work_orders!inner(issue_id, issues!inner(issue_type, road_name, area_en, area_bn, status))",
      )
      .eq("public_approved", false)
      .is("privacy_reviewed_at", null)
      .neq("work_orders.issues.status", "rejected")
      .order("created_at", { ascending: false })
      .limit(perTable),
  ]);
  if (reportsRes.error) throw new Error(`list report privacy queue: ${reportsRes.error.message}`);
  if (proofsRes.error) throw new Error(`list repair privacy queue: ${proofsRes.error.message}`);

  type IssueJoin = { issue_type: IssueType; road_name: string | null; area_en: string | null; area_bn: string | null };

  const rawItems: Array<Omit<PrivacyReviewItem, "originalUrl" | "displayUrl"> & { photoPath: string; displayPath: string | null }> = [];

  for (const r of reportsRes.data ?? []) {
    const issue = (Array.isArray(r.issues) ? r.issues[0] : r.issues) as IssueJoin | null;
    if (!issue) continue;
    const meta = parsePrivacyMeta(r.privacy_result);
    rawItems.push({
      kind: "report",
      id: Number(r.id),
      issueId: Number(r.issue_id),
      issueType: issue.issue_type,
      roadName: issue.road_name,
      areaEn: issue.area_en,
      areaBn: issue.area_bn,
      createdAt: String(r.created_at),
      privacyStatus: r.privacy_status as PrivacyStatus,
      publicApproved: Boolean(r.public_approved),
      detectorVersion: (r.privacy_detector_version as string | null) ?? null,
      holdReason: meta.holdReason,
      counts: meta.counts,
      photoPath: String(r.photo_path),
      displayPath: (r.display_photo_path as string | null) ?? null,
    });
  }

  for (const p of proofsRes.data ?? []) {
    const wo = (Array.isArray(p.work_orders) ? p.work_orders[0] : p.work_orders) as { issue_id: number; issues: IssueJoin | IssueJoin[] } | null;
    const issue = wo ? ((Array.isArray(wo.issues) ? wo.issues[0] : wo.issues) as IssueJoin | null) : null;
    if (!wo || !issue) continue;
    const meta = parsePrivacyMeta(p.privacy_result);
    rawItems.push({
      kind: "repair_proof",
      id: Number(p.id),
      issueId: Number(wo.issue_id),
      issueType: issue.issue_type,
      roadName: issue.road_name,
      areaEn: issue.area_en,
      areaBn: issue.area_bn,
      createdAt: String(p.created_at),
      privacyStatus: p.privacy_status as PrivacyStatus,
      publicApproved: Boolean(p.public_approved),
      detectorVersion: (p.privacy_detector_version as string | null) ?? null,
      holdReason: meta.holdReason,
      counts: meta.counts,
      photoPath: String(p.photo_path),
      displayPath: (p.display_photo_path as string | null) ?? null,
    });
  }

  rawItems.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sliced = rawItems.slice(0, limit);

  return Promise.all(
    sliced.map(async ({ photoPath, displayPath, ...item }) => {
      const [originalUrl, displayUrl] = await Promise.all([signAny(photoPath), signAny(displayPath)]);
      return { ...item, originalUrl, displayUrl };
    }),
  );
}

const rerunBlurSchema = z.object({
  kind: z.enum(["report", "repair_proof"]),
  id: z.number().int().positive(),
  actorName: z.string().trim().min(1).max(120),
});

/** Re-run face/plate blurring on a stored private original (e.g. after ML service recovery). */
export async function rerunPhotoPrivacyBlur(input: z.input<typeof rerunBlurSchema>) {
  const values = rerunBlurSchema.parse(input);
  const table = values.kind === "report" ? "reports" : "repair_proofs";
  const selectCols =
    values.kind === "report"
      ? "id, photo_path, display_photo_path, ai_raw"
      : "id, work_order_id, photo_path, display_photo_path";

  const { data: row, error } = await db().from(table).select(selectCols).eq("id", values.id).single();
  if (error || !row) throw new Error(`load ${values.kind} ${values.id}: ${error?.message ?? "not found"}`);

  const rec = row as unknown as {
    id: number;
    work_order_id?: number;
    photo_path: string;
    display_photo_path: string | null;
    ai_raw?: { people_or_plates_visible?: boolean } | null;
  };
  const { data: blob, error: dlError } = await db().storage.from(PHOTO_BUCKET).download(rec.photo_path);
  if (dlError || !blob) throw new Error(`download original photo: ${dlError?.message ?? "not found"}`);

  const bytes = Buffer.from(await blob.arrayBuffer());
  const mimeType = blob.type && ["image/jpeg", "image/png", "image/webp"].includes(blob.type) ? blob.type : "image/jpeg";
  const geminiFlagged = typeof rec.ai_raw?.people_or_plates_visible === "boolean" ? rec.ai_raw.people_or_plates_visible : null;

  const processed = await processAndUploadDisplayPhoto({
    bytes,
    mimeType,
    kind: values.kind === "report" ? "report" : "repair",
    scopeKey: rec.work_order_id,
    geminiFlagged,
  });

  const { error: updateError } = await db()
    .from(table)
    .update({
      ...processed.fields,
      privacy_reviewed_by: null,
      privacy_reviewed_at: null,
    })
    .eq("id", values.id);
  if (updateError) {
    if (processed.fields.display_photo_path) {
      await db().storage.from(PHOTO_BUCKET).remove([processed.fields.display_photo_path]);
    }
    throw new Error(`update ${values.kind} blur: ${updateError.message}`);
  }

  if (rec.display_photo_path && rec.display_photo_path !== processed.fields.display_photo_path) {
    await db().storage.from(PHOTO_BUCKET).remove([rec.display_photo_path]);
  }

  await audit({
    actorRole: "officer",
    actorName: values.actorName,
    action: "photo_privacy_reprocessed",
    entity: values.kind,
    entityId: values.id,
    payload: {
      privacy_status: processed.evaluation.status,
      hold_reason: processed.evaluation.holdReason,
      detector_version: processed.evaluation.detectorVersion,
      counts: processed.evaluation.counts,
      has_display_copy: processed.fields.display_photo_path !== null,
    },
  });

  return { id: values.id, kind: values.kind, privacy_status: processed.evaluation.status };
}

export type PublicGalleryPair = {
  issueId: number;
  issueType: IssueType;
  place: {
    road: string | null;
    area: { en: string | null; bn: string | null } | null;
    landmark: Landmark | null;
  };
  fixedAt: string;
  beforeUrl: string;
  afterUrl: string;
};

/**
 * Public-safe before/after repair gallery.
 * Queries ONLY approved blurred display copies (`display_photo_path`), never reads `photo_path`,
 * never exposes reporter names, comments, or exact GPS coordinates.
 */
export async function listPublicRepairGallery(limit = 12): Promise<PublicGalleryPair[]> {
  const { data: issues, error } = await db()
    .from("issues")
    .select(
      "id, issue_type, road_name, area_en, area_bn, fixed_at, severity_components, reports(display_photo_path, privacy_status, public_approved, merged_as_duplicate, created_at), work_orders(status, repair_proofs(display_photo_path, privacy_status, public_approved, verdict, created_at))",
    )
    .in("status", ["fixed", "confirmed"])
    .not("fixed_at", "is", null)
    .order("fixed_at", { ascending: false })
    .limit(limit * 3);
  if (error) throw new Error(`public repair gallery: ${error.message}`);

  type ReportSafe = {
    display_photo_path: string | null;
    privacy_status: PrivacyStatus;
    public_approved: boolean;
    merged_as_duplicate: boolean;
    created_at: string;
  };
  type ProofSafe = {
    display_photo_path: string | null;
    privacy_status: PrivacyStatus;
    public_approved: boolean;
    verdict: string;
    created_at: string;
  };

  const candidates: Array<{
    issueId: number;
    issueType: IssueType;
    place: PublicGalleryPair["place"];
    fixedAt: string;
    before: ReportSafe;
    after: ProofSafe;
  }> = [];

  for (const row of issues ?? []) {
    if (candidates.length >= limit) break;
    const reports = ((row.reports ?? []) as ReportSafe[])
      .filter((r) => r.public_approved && r.privacy_status === "ready" && r.display_photo_path)
      .sort((a, b) => Number(a.merged_as_duplicate) - Number(b.merged_as_duplicate) || a.created_at.localeCompare(b.created_at));
    const workOrders = (row.work_orders ?? []) as Array<{ status: string; repair_proofs: ProofSafe[] }>;
    const proofs = workOrders
      .filter((wo) => wo.status === "approved")
      .flatMap((wo) => wo.repair_proofs ?? [])
      .filter((p) => p.public_approved && p.privacy_status === "ready" && p.display_photo_path)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const before = reports[0];
    const after = proofs[0];
    if (!before || !after) continue;

    const context = (row.severity_components as { context?: LocationContext } | null)?.context;
    candidates.push({
      issueId: Number(row.id),
      issueType: row.issue_type as IssueType,
      place: {
        road: (row.road_name as string | null) ?? null,
        area: row.area_en || row.area_bn ? { en: (row.area_en as string | null) ?? null, bn: (row.area_bn as string | null) ?? null } : null,
        landmark: pickLandmark(context),
      },
      fixedAt: String(row.fixed_at),
      before,
      after,
    });
  }

  // Sign all gallery URLs in parallel (and via cached signedPhotoUrl) instead of serially per row.
  const signed = await Promise.all(
    candidates.map(async ({ before, after, ...rest }) => {
      const [beforeUrl, afterUrl] = await Promise.all([signedPublicDisplayUrl(before), signedPublicDisplayUrl(after)]);
      if (!beforeUrl || !afterUrl) return null;
      return { ...rest, beforeUrl, afterUrl } satisfies PublicGalleryPair;
    }),
  );
  return signed.filter((pair): pair is PublicGalleryPair => pair !== null);
}
