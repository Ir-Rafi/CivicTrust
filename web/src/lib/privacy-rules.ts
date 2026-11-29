export const PRIVACY_STATUSES = ["ready", "needs_review", "failed"] as const;
export type PrivacyStatus = (typeof PRIVACY_STATUSES)[number];

export const PRIVACY_REGION_KINDS = ["face", "license_plate"] as const;
export type PrivacyRegionKind = (typeof PRIVACY_REGION_KINDS)[number];

/** Minimum detector confidence before a region triggers officer review. */
export const PRIVACY_MIN_CONFIDENCE = 0.55;

/** Prefix enforced for every blurred display copy stored in the private photos bucket. */
export const DISPLAY_PATH_PREFIX = "display/";

export type PrivacyBox = {
  kind: PrivacyRegionKind;
  /** Normalized [0..1] bounding box coordinates: [x1, y1, x2, y2]. */
  bbox: [number, number, number, number];
  confidence: number;
};

export type PrivacyDetectorOutcome =
  | {
      ok: true;
      detectorVersion: string;
      boxes: PrivacyBox[];
      uncertain: boolean;
      durationMs: number;
      hasBlurredCopy: boolean;
    }
  | {
      ok: false;
      detectorVersion: string | null;
      error: string;
      durationMs: number;
      unconfigured?: boolean;
    };

export type PrivacyEvaluation = {
  status: PrivacyStatus;
  holdReason: string | null;
  detectorVersion: string | null;
  boxes: PrivacyBox[];
  counts: { face: number; license_plate: number };
  minConfidence: number | null;
  geminiFlagged: boolean | null;
  durationMs: number;
};

export type PhotoPrivacyRecord = {
  photo_path?: string | null;
  display_photo_path: string | null;
  privacy_status: PrivacyStatus;
  public_approved: boolean;
};

export type PublicDisplayPhoto = {
  displayPhotoPath: string;
};

/** Build a storage path strictly under `display/` so it can never collide with private originals. */
export function buildDisplayPhotoPath(
  kind: "report" | "repair",
  contentType: string,
  uniqueId: string,
  scopeKey?: string | number,
): string {
  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  if (kind === "repair") {
    const scope = scopeKey !== undefined ? `${String(scopeKey).replace(/[^a-zA-Z0-9_-]/g, "")}/` : "";
    return `${DISPLAY_PATH_PREFIX}repairs/${scope}${uniqueId}.${ext}`;
  }
  return `${DISPLAY_PATH_PREFIX}reports/${uniqueId}.${ext}`;
}

/** Verify a path points strictly to a blurred display copy and never to a private original. */
export function isSafeDisplayPath(displayPath: string | null | undefined, originalPath?: string | null): displayPath is string {
  if (!displayPath || typeof displayPath !== "string") return false;
  if (!displayPath.startsWith(DISPLAY_PATH_PREFIX)) return false;
  if (displayPath.includes("..") || displayPath.includes("\\")) return false;
  if (originalPath && displayPath === originalPath) return false;
  return displayPath.length > DISPLAY_PATH_PREFIX.length;
}

/**
 * Deterministic privacy gate:
 * - Unconfigured detector -> `needs_review` (workflow continues, publication stays blocked)
 * - Detector error/timeout or missing blurred bytes -> `failed`
 * - Gemini saw faces/plates but detector found 0 boxes -> `needs_review`
 * - Detector flagged uncertainty or any box below confidence threshold -> `needs_review`
 * - Otherwise -> `ready` (still requires officer `public_approved = true` before public display)
 */
export function evaluatePrivacyOutcome(input: {
  detector: PrivacyDetectorOutcome;
  geminiFlagged: boolean | null;
}): PrivacyEvaluation {
  const { detector, geminiFlagged } = input;

  if (!detector.ok) {
    return {
      status: detector.unconfigured ? "needs_review" : "failed",
      holdReason: detector.unconfigured ? "privacy_service_unconfigured" : detector.error || "detector_failed",
      detectorVersion: detector.detectorVersion,
      boxes: [],
      counts: { face: 0, license_plate: 0 },
      minConfidence: null,
      geminiFlagged,
      durationMs: detector.durationMs,
    };
  }

  const counts = { face: 0, license_plate: 0 };
  let minConfidence: number | null = null;
  for (const box of detector.boxes) {
    counts[box.kind] += 1;
    if (minConfidence === null || box.confidence < minConfidence) {
      minConfidence = box.confidence;
    }
  }

  if (!detector.hasBlurredCopy) {
    return {
      status: "failed",
      holdReason: "missing_display_copy",
      detectorVersion: detector.detectorVersion,
      boxes: detector.boxes,
      counts,
      minConfidence,
      geminiFlagged,
      durationMs: detector.durationMs,
    };
  }

  let status: PrivacyStatus = "ready";
  let holdReason: string | null = null;

  if (geminiFlagged === true && detector.boxes.length === 0) {
    status = "needs_review";
    holdReason = "gemini_flagged_no_boxes";
  } else if (detector.uncertain) {
    status = "needs_review";
    holdReason = "detector_uncertain";
  } else if (minConfidence !== null && minConfidence < PRIVACY_MIN_CONFIDENCE) {
    status = "needs_review";
    holdReason = "low_confidence_detection";
  }

  return {
    status,
    holdReason,
    detectorVersion: detector.detectorVersion,
    boxes: detector.boxes,
    counts,
    minConfidence,
    geminiFlagged,
    durationMs: detector.durationMs,
  };
}

/** True only when a photo has a verified blurred display copy AND explicit officer publication approval. */
export function canPublishPhoto(record: PhotoPrivacyRecord): boolean {
  if (!record.public_approved) return false;
  if (record.privacy_status !== "ready") return false;
  return isSafeDisplayPath(record.display_photo_path, record.photo_path);
}

/**
 * Public-safe projection: returns ONLY the blurred display path when approved, or null.
 * Never returns `photo_path` (the private original).
 */
export function toPublicDisplayPhoto(record: PhotoPrivacyRecord): PublicDisplayPhoto | null {
  if (!canPublishPhoto(record) || !record.display_photo_path) return null;
  return { displayPhotoPath: record.display_photo_path };
}
