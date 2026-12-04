import type { IssueType } from "@/lib/ai/schemas";

export const ROAD_DAMAGE_CLASSES = ["road_crack", "pothole"] as const;
export type RoadDamageClass = (typeof ROAD_DAMAGE_CLASSES)[number];

export const YOLOX_MODES = ["off", "shadow", "active"] as const;
export type YoloxMode = (typeof YOLOX_MODES)[number];

export const ROAD_DAMAGE_RULE_VERSION = "yolox-gate-v1";

/** Minimum confidence in the before-photo required to establish detectable road damage. */
export const YOLOX_BEFORE_MIN_CONF = 0.35;
/** Any after-photo detection at or above this confidence sends the repair to officer review. */
export const YOLOX_AFTER_RESIDUAL_CONF = 0.2;
/** Confident remaining road damage in the after-photo. */
export const YOLOX_AFTER_DAMAGE_CONF = 0.35;

export type RoadDamageBox = {
  class_name: RoadDamageClass;
  /** Normalized [0..1] bounding box: [x1, y1, x2, y2]. */
  bbox: [number, number, number, number];
  confidence: number;
};

export type RoadDamageDetectionResult = {
  status: "ok" | "model_unavailable" | "unsupported_issue_type" | "unconfigured" | "error";
  model_version: string | null;
  model_sha: string | null;
  duration_ms: number;
  detections: RoadDamageBox[];
  error: string | null;
};

export type RoadDamageAgreementOutcome =
  | "agreed_resolved"
  | "needs_review"
  | "bypassed_shadow"
  | "bypassed_off"
  | "not_road_damage";

export type RoadDamageAgreement = {
  rule_version: string;
  mode: YoloxMode;
  /** True only when mode is 'active' and issueType is pothole/road_crack. */
  enforced: boolean;
  outcome: RoadDamageAgreementOutcome;
  reason: string | null;
  /** What the rule would decide if enforced (logged in shadow mode for evaluation). */
  shadow_would_agree: boolean | null;
  before_max_confidence: number | null;
  after_max_confidence: number | null;
  before_box_count: number;
  after_box_count: number;
};

/** Only potholes and road cracks use YOLOX; other civic types remain Gemini-only. */
export function isRoadDamageIssueType(issueType: IssueType | string): issueType is "pothole" | "road_crack" {
  return issueType === "pothole" || issueType === "road_crack";
}

function maxConfidence(result: RoadDamageDetectionResult | null): number | null {
  if (!result || result.status !== "ok" || result.detections.length === 0) return null;
  let best = 0;
  for (const d of result.detections) {
    if (d.confidence > best) best = d.confidence;
  }
  return best;
}

/**
 * Deterministic road-damage agreement rule for pothole/crack repair verification.
 *
 * Absence of an after-box alone never proves repair: YOLOX must have established detectable
 * road damage in the before-photo (>= 0.35) AND detect no residual damage in the after-photo (< 0.20).
 * Any timeout, model unavailability, low confidence, or disagreement sends the repair to an officer;
 * when active, it NEVER silently downgrades to Gemini-only auto-approval.
 */
export function evaluateRoadDamageResolution(input: {
  mode: YoloxMode;
  issueType: IssueType;
  before: RoadDamageDetectionResult | null;
  after: RoadDamageDetectionResult | null;
}): RoadDamageAgreement {
  const { mode, issueType, before, after } = input;

  if (!isRoadDamageIssueType(issueType)) {
    return {
      rule_version: ROAD_DAMAGE_RULE_VERSION,
      mode,
      enforced: false,
      outcome: "not_road_damage",
      reason: "issue_type_handled_by_gemini_only",
      shadow_would_agree: null,
      before_max_confidence: null,
      after_max_confidence: null,
      before_box_count: 0,
      after_box_count: 0,
    };
  }

  if (mode === "off") {
    return {
      rule_version: ROAD_DAMAGE_RULE_VERSION,
      mode,
      enforced: false,
      outcome: "bypassed_off",
      reason: "yolox_mode_off",
      shadow_would_agree: null,
      before_max_confidence: null,
      after_max_confidence: null,
      before_box_count: 0,
      after_box_count: 0,
    };
  }

  const beforeMax = maxConfidence(before);
  const afterMax = maxConfidence(after);
  const beforeCount = before?.status === "ok" ? before.detections.length : 0;
  const afterCount = after?.status === "ok" ? after.detections.length : 0;

  let wouldAgree = false;
  let reason: string | null = null;

  if (!before || !after || before.status !== "ok" || after.status !== "ok") {
    wouldAgree = false;
    reason =
      before?.status === "model_unavailable" || after?.status === "model_unavailable"
        ? "yolox_model_unavailable"
        : "yolox_unavailable_or_error";
  } else if (beforeMax === null || beforeMax < YOLOX_BEFORE_MIN_CONF) {
    // Absence of an after-box cannot prove repair if YOLOX didn't establish damage before.
    wouldAgree = false;
    reason = "before_damage_not_established";
  } else if (afterMax !== null && afterMax >= YOLOX_AFTER_DAMAGE_CONF) {
    wouldAgree = false;
    reason = "yolox_still_detects_damage";
  } else if (afterMax !== null && afterMax >= YOLOX_AFTER_RESIDUAL_CONF) {
    wouldAgree = false;
    reason = "yolox_low_confidence_residual";
  } else {
    wouldAgree = true;
    reason = null;
  }

  if (mode === "shadow") {
    return {
      rule_version: ROAD_DAMAGE_RULE_VERSION,
      mode,
      enforced: false,
      outcome: "bypassed_shadow",
      reason,
      shadow_would_agree: wouldAgree,
      before_max_confidence: beforeMax,
      after_max_confidence: afterMax,
      before_box_count: beforeCount,
      after_box_count: afterCount,
    };
  }

  return {
    rule_version: ROAD_DAMAGE_RULE_VERSION,
    mode,
    enforced: true,
    outcome: wouldAgree ? "agreed_resolved" : "needs_review",
    reason,
    shadow_would_agree: wouldAgree,
    before_max_confidence: beforeMax,
    after_max_confidence: afterMax,
    before_box_count: beforeCount,
    after_box_count: afterCount,
  };
}

/** Boxes are displayed in the UI strictly after shadow mode passes (`mode === "active"`). */
export function shouldShowRoadDamageBoxes(mode: YoloxMode | null | undefined, detections: RoadDamageBox[] | null | undefined): boolean {
  return mode === "active" && Array.isArray(detections) && detections.length > 0;
}

/**
 * Resolve boxes safe to display on an issue photo.
 * Requires BOTH current runtime mode AND the report's stored processing mode to be `"active"`.
 * Historical reports processed in `"shadow"` or `"off"` mode never leak boxes after flipping active.
 */
export function resolveDisplayedRoadDamage(input: {
  runtimeMode: YoloxMode;
  storedMode: YoloxMode | null | undefined;
  result: RoadDamageDetectionResult | null | undefined;
}): { mode: YoloxMode; boxes: RoadDamageBox[] } {
  if (input.runtimeMode !== "active" || input.storedMode !== "active") {
    return {
      mode: input.runtimeMode === "off" ? "off" : "shadow",
      boxes: [],
    };
  }
  const boxes = input.result?.status === "ok" ? input.result.detections : [];
  return { mode: "active", boxes };
}
