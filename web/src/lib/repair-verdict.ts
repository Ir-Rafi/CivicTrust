import type { RepairCheck } from "@/lib/ai/schemas";

/** AI confidence needed to approve, or to reject on visual evidence alone. */
export const REPAIR_CONFIDENCE = 0.6;

export type RepairVerdict = "approved" | "rejected" | "needs_review";

export type RepairChecks = {
  fresh: boolean;
  afterWorkOrder: boolean;
  samePlace: boolean;
  /** null when the hard checks failed (AI not called) or the AI call failed. */
  ai: Pick<RepairCheck, "same_location" | "issue_resolved" | "confidence"> | null;
  aiFailed?: boolean;
  /**
   * false when the location was not measured by the device (the contractor's "work site"
   * demo option sends the issue's own coordinates). Default true.
   */
  locationMeasured?: boolean;
  /**
   * Optional YOLOX road-damage agreement gate for pothole/road_crack repairs.
   * When enforced=true, auto-approval requires outcome="agreed_resolved"; any outage,
   * disagreement, low confidence, or missing output routes to officer review.
   */
  yoloxGate?: { enforced: boolean; outcome: "agreed_resolved" | "needs_review" | "bypassed_shadow" | "bypassed_off" | "not_road_damage" } | null;
};

/**
 * Policy (pilot-sla-policy.md, "Repair verification before closing a job"): a failed hard check (freshness,
 * capture after the work order, ±15 m) rejects; a confident AI "no" rejects; a confident
 * AI "yes" on both questions approves (subject to the YOLOX road-damage agreement gate when active);
 * anything unsure goes to an officer.
 */
export function decideRepairVerdict(c: RepairChecks): RepairVerdict {
  if (!c.fresh || !c.afterWorkOrder || !c.samePlace) return "rejected";
  if (!c.ai) return c.aiFailed ? "needs_review" : "rejected";
  const confident = c.ai.confidence >= REPAIR_CONFIDENCE;
  if (confident && (c.ai.same_location === "no" || c.ai.issue_resolved === "no")) return "rejected";
  if (confident && c.ai.same_location === "yes" && c.ai.issue_resolved === "yes") {
    // The 15 m check only means something when the device measured the location. Without that,
    // a passing repair still needs an officer, so payment can never unlock on an unmeasured location.
    if (c.locationMeasured === false) return "needs_review";
    // When the YOLOX agreement gate is active for road damage, never fall back to Gemini-only approval.
    if (c.yoloxGate?.enforced && c.yoloxGate.outcome !== "agreed_resolved") return "needs_review";
    return "approved";
  }
  return "needs_review";
}
