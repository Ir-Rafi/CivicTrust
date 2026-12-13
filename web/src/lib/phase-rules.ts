import { z } from "zod";

export const phaseInputSchema = z.object({
  description: z.string().trim().min(3).max(500),
  target: z.number().int().min(1).max(100),
  dueAt: z.iso.datetime({ offset: true }),
  threshold: z.number().int().min(0).max(365),
  unit: z.enum(["day", "week", "month"]),
});
export type PhaseInput = z.infer<typeof phaseInputSchema>;
export const phasePlanSchema = z.array(phaseInputSchema).min(1).max(10);

/** Thresholds are elapsed durations; one month means 30 days, in both SQL and UI. */
export function thresholdDays(p: Pick<PhaseInput, "threshold" | "unit">) {
  return p.threshold * (p.unit === "month" ? 30 : p.unit === "week" ? 7 : 1);
}
export function phaseWindow(
  p: Pick<PhaseInput, "dueAt" | "threshold" | "unit">,
) {
  const delta = thresholdDays(p) * 86_400_000;
  return {
    opens: Date.parse(p.dueAt) - delta,
    cutoff: Date.parse(p.dueAt) + delta,
  };
}
export function validatePhasePlan(
  phases: PhaseInput[],
  deadline: string,
  baseline = 0,
  now = Date.now(),
) {
  phasePlanSchema.parse(phases);
  let previousTarget = baseline;
  let previousDue = now;
  for (const p of phases) {
    if (p.target <= previousTarget || Date.parse(p.dueAt) <= previousDue)
      throw new Error(
        "Phase targets and due times must increase, starting after the current completion and time.",
      );
    previousTarget = p.target;
    previousDue = Date.parse(p.dueAt);
  }
  if (previousTarget !== 100 || previousDue !== Date.parse(deadline))
    throw new Error("The final phase must reach 100% at the work deadline.");
}
/** Completion belongs to this contractor's remaining scope, not the predecessor's work. */
export function completionScore(completed: number, baseline: number) {
  if (
    ![completed, baseline].every(Number.isFinite) ||
    baseline < 0 ||
    baseline >= 100 ||
    completed < baseline ||
    completed > 100
  )
    throw new Error("Invalid completion percentage.");
  return Math.round(((completed - baseline) / (100 - baseline)) * 10000) / 100;
}
export function partialAmount(cost: number, completed: number, baseline = 0) {
  completionScore(completed, baseline);
  if (!Number.isFinite(cost) || cost < 0)
    throw new Error("Invalid agreed cost.");
  return (
    Math.round(((cost * (completed - baseline)) / (100 - baseline)) * 100) / 100
  );
}

export type PhaseEvidence = {
  id: number;
  phase_id: number;
  created_at: string;
  captured_at: string;
  ai: {
    completion_percent: number | null;
    confidence: number;
    same_location: string;
    observations: string;
    limitations: string;
    ai_model?: string;
  } | null;
  ai_error: string | null;
  officer_percent: number | null;
  officer_reason: string | null;
  reviewed_at: string | null;
  photoUrl: string | null;
};
export type WorkPhase = {
  id: number;
  position: number;
  description: string;
  target: number;
  due_at: string;
  threshold: number;
  unit: PhaseInput["unit"];
  cutoff_at: string;
  approved_percent: number | null;
  evidence: PhaseEvidence[];
};
export type PhasePlan = {
  work_order_id: number;
  state: "active" | "stopped";
  baseline_percent: number;
  completed_percent: number;
  previous_order_id: number | null;
  stopped_at: string | null;
  settlement_reviewed_at: string | null;
  settlement_reason: string | null;
  partial_amount: number;
  partial_status: "withheld" | "eligible" | "released";
  completion_score: number | null;
  phases: WorkPhase[];
};
