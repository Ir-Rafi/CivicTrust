import "server-only";

import { z } from "zod";
import { audit } from "@/lib/audit";
import { STAFF_ROLES, type StaffRole } from "@/lib/auth/permissions";
import {
  checkRaterDistance,
  computeBayesianRating,
  isWithinRatingWindow,
  LOW_RATING_REASONS,
  RATING_MAX,
  RATING_MAX_DISTANCE_M,
  RATING_MIN,
  raterBlockReason,
  shouldFlagRatingForReview,
  type BayesianRatingResult,
  type LowRatingReason,
  type RaterBlockReason,
} from "@/lib/rating-math";
import { db } from "@/lib/supabase/server";

export class WorkOrderNotFoundError extends Error {
  constructor(workOrderId: number) {
    super(`Work order #${workOrderId} not found.`);
    this.name = "WorkOrderNotFoundError";
  }
}

export class WorkOrderConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkOrderConflictError";
  }
}

export const aiPreliminaryScoreSchema = z.object({
  workOrderId: z.number().int().positive(),
  score: z.number().finite().min(RATING_MIN).max(RATING_MAX),
  model: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(1000).optional(),
  breakdown: z.record(z.string(), z.unknown()).optional(),
});

export type AiPreliminaryScoreInput = z.input<typeof aiPreliminaryScoreSchema>;

export const contractorRatingInputSchema = z
  .object({
    issueId: z.number().int().positive(),
    citizenUserId: z.uuid(),
    citizenName: z.string().trim().min(1).max(120),
    rating: z.number().int().min(RATING_MIN).max(RATING_MAX),
    lowRatingReason: z.enum(LOW_RATING_REASONS).optional(),
    comment: z.string().trim().max(1000).optional(),
    /** The rater's staff role and NGO, from the signed-in account on the server (null for citizens). */
    raterRole: z.enum(STAFF_ROLES).nullable(),
    raterNgoId: z.number().int().positive().nullable(),
    /** The rater's device GPS fix; checked against the issue, never stored. */
    location: z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracyM: z.number().nonnegative(),
    }),
  })
  .refine((v) => v.rating >= 3 || v.lowRatingReason !== undefined, {
    message: "Please choose a reason for a 1 or 2 star rating.",
    path: ["lowRatingReason"],
  });

export type ContractorRatingInput = z.input<typeof contractorRatingInputSchema>;

export type RatingEligibilityReason = "sign_in_required" | "not_confirmed" | "already_rated" | "window_expired" | RaterBlockReason;

/** The viewer's staff account, for rating eligibility (null for citizens and signed-out visitors). */
export type RatingViewerStaff = { role: StaffRole; ngoId: number | null } | null;

export type WorkOrderRatingSummary = {
  workOrderId: number;
  issueId: number;
  contractorId: number | null;
  ngoId: number | null;
  aiModel: string | null;
  aiNotes: string | null;
  aiScoredAt: string | null;
  rating: BayesianRatingResult;
  viewer: {
    hasRated: boolean;
    rating: number | null;
    canRate: boolean;
    cannotRateReason: RatingEligibilityReason | null;
    /** The rater must be within this many metres of the issue (device GPS, checked on submit). */
    maxDistanceM: number;
  };
};

type WorkOrderRow = {
  id: number;
  issue_id: number;
  status: string;
  contractor_id: number | null;
  ngo_id: number | null;
  ai_preliminary_rating: number | string | null;
  ai_preliminary_model: string | null;
  ai_preliminary_notes: string | null;
  ai_preliminary_scored_at: string | null;
  updated_at: string;
};

type IssueRow = {
  status: string;
  confirmed_at: string | null;
  fixed_at: string | null;
};

type RatingRow = {
  rating: number;
  citizen_user_id: string;
};

/**
 * Record or update the AI preliminary repair quality score (1.00-5.00) on a work order.
 * Called by the ML pipeline (via /api/ml/repair-score or directly in server code).
 */
export async function recordAiPreliminaryScore(input: AiPreliminaryScoreInput): Promise<WorkOrderRatingSummary> {
  const values = aiPreliminaryScoreSchema.parse(input);
  const { data: order, error: loadError } = await db()
    .from("work_orders")
    .select("id, issue_id, status")
    .eq("id", values.workOrderId)
    .maybeSingle();
  if (loadError) throw new Error(`load work order: ${loadError.message}`);
  if (!order) throw new WorkOrderNotFoundError(values.workOrderId);
  if (order.status === "cancelled") {
    throw new WorkOrderConflictError("Cannot record an AI preliminary score for a cancelled work order.");
  }

  const score = Math.round(values.score * 100) / 100;
  const scoredAt = new Date().toISOString();
  const { error: updateError } = await db()
    .from("work_orders")
    .update({
      ai_preliminary_rating: score,
      ai_preliminary_model: values.model,
      ai_preliminary_notes: values.notes ?? null,
      ai_preliminary_breakdown: values.breakdown ?? null,
      ai_preliminary_scored_at: scoredAt,
    })
    .eq("id", values.workOrderId);
  if (updateError) throw new Error(`save AI preliminary score: ${updateError.message}`);

  await audit({
    actorRole: "ai",
    actorName: values.model,
    action: "ai_preliminary_score_recorded",
    entity: "work_order",
    entityId: values.workOrderId,
    payload: {
      issue_id: order.issue_id,
      score,
      model: values.model,
      notes: values.notes ?? null,
    },
  });

  const summary = await getWorkOrderRatingSummary(values.workOrderId);
  if (!summary) throw new WorkOrderNotFoundError(values.workOrderId);
  return summary;
}

/**
 * Submit a 1-5 star rating for a confirmed repair (once per account per work order, within 14 days).
 * Anyone signed in may rate except contractor accounts and the staff of the NGO that did the job,
 * and only from within RATING_MAX_DISTANCE_M of the issue (device GPS, counting its accuracy).
 * Low ratings (1-2 stars) require a structured reason; "not_fixed" or contradicting a high AI score flags review.
 */
export async function submitContractorRating(input: ContractorRatingInput) {
  const values = contractorRatingInputSchema.parse(input);
  if (values.raterRole === "contractor") throw new Error("Contractor accounts can't rate repairs.");

  const { data: issue, error: issueError } = await db()
    .from("issues")
    .select("id, status, confirmed_at, fixed_at, lat:location_lat, lng:location_lng")
    .eq("id", values.issueId)
    .maybeSingle();
  if (issueError) throw new Error(`load issue: ${issueError.message}`);
  if (!issue) throw new Error("Issue not found.");
  if (issue.status !== "confirmed") {
    throw new Error("Only confirmed repairs can be rated.");
  }

  const { data: order, error: orderError } = await db()
    .from("work_orders")
    .select("id, contractor_id, ngo_id, ai_preliminary_rating, updated_at")
    .eq("issue_id", values.issueId)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (orderError) throw new Error(`load work order: ${orderError.message}`);
  if (!order || (!order.contractor_id && !order.ngo_id)) {
    throw new Error("No approved work order found for this issue.");
  }
  if (raterBlockReason({ role: values.raterRole, ngoId: values.raterNgoId }, { ngoId: order.ngo_id }) === "own_work") {
    throw new Error("You can't rate a repair your own organisation did.");
  }

  const referenceTime = (issue.confirmed_at ?? issue.fixed_at ?? order.updated_at) as string;
  if (!isWithinRatingWindow(referenceTime)) {
    throw new Error("The 14-day rating window for this repair has closed.");
  }

  const place = checkRaterDistance({ lat: Number(issue.lat), lng: Number(issue.lng) }, values.location);
  if (!place.ok) {
    throw new Error(
      place.reason === "inaccurate"
        ? "Your location isn't accurate enough to rate. Turn on GPS and try again outdoors."
        : `Rate from within ${RATING_MAX_DISTANCE_M} m of the repair. You are about ${place.distanceM} m away.`,
    );
  }

  const { data: existing, error: existingError } = await db()
    .from("contractor_ratings")
    .select("id")
    .eq("work_order_id", order.id)
    .eq("citizen_user_id", values.citizenUserId)
    .maybeSingle();
  if (existingError) throw new Error(`check existing rating: ${existingError.message}`);
  if (existing) throw new Error("You have already rated this repair.");

  const aiScore = order.ai_preliminary_rating === null ? null : Number(order.ai_preliminary_rating);
  const lowReason: LowRatingReason | null = values.lowRatingReason ?? null;
  const flaggedForReview = shouldFlagRatingForReview({
    rating: values.rating,
    lowRatingReason: lowReason,
    aiScore,
  });

  const { data: saved, error: insertError } = await db()
    .from("contractor_ratings")
    .insert({
      work_order_id: order.id,
      issue_id: values.issueId,
      contractor_id: order.contractor_id,
      ngo_id: order.ngo_id,
      citizen_user_id: values.citizenUserId,
      citizen_name: values.citizenName,
      rating: values.rating,
      low_rating_reason: lowReason,
      comment: values.comment || null,
      flagged_for_review: flaggedForReview,
    })
    .select("id")
    .single();
  if (insertError) {
    if (insertError.code === "23505") throw new Error("You have already rated this repair.");
    throw new Error(`save contractor rating: ${insertError.message}`);
  }

  await audit({
    actorRole: values.raterRole ?? "citizen",
    actorName: values.citizenName,
    action: "contractor_rated",
    entity: "work_order",
    entityId: order.id,
    payload: {
      issue_id: values.issueId,
      contractor_id: order.contractor_id,
      ngo_id: order.ngo_id,
      rating: values.rating,
      low_rating_reason: lowReason,
      flagged_for_review: flaggedForReview,
      // Distance and accuracy only: the rater's exact location is not stored.
      rater_distance_m: place.distanceM,
      rater_accuracy_m: Math.round(values.location.accuracyM),
    },
  });

  const viewerStaff: RatingViewerStaff = values.raterRole ? { role: values.raterRole, ngoId: values.raterNgoId } : null;
  const summary = await getWorkOrderRatingSummary(order.id, values.citizenUserId, viewerStaff);
  if (!summary) throw new WorkOrderNotFoundError(order.id);
  return {
    ratingId: saved.id as number,
    workOrderId: order.id as number,
    issueId: values.issueId,
    flaggedForReview,
    summary,
  };
}

/**
 * Compute the current Bayesian rating summary (plus optional viewer eligibility) for one work order.
 * Returns no citizen identities or private comments, so it is safe for public & citizen views.
 */
export async function getWorkOrderRatingSummary(
  workOrderId: number,
  viewerUserId?: string | null,
  viewerStaff: RatingViewerStaff = null,
): Promise<WorkOrderRatingSummary | null> {
  const { data: orderData, error: orderError } = await db()
    .from("work_orders")
    .select("id, issue_id, status, contractor_id, ngo_id, ai_preliminary_rating, ai_preliminary_model, ai_preliminary_notes, ai_preliminary_scored_at, updated_at")
    .eq("id", workOrderId)
    .maybeSingle();
  if (orderError) throw new Error(`load work order rating: ${orderError.message}`);
  if (!orderData) return null;
  const order = orderData as WorkOrderRow;

  const [issueRes, ratingsRes] = await Promise.all([
    db().from("issues").select("status, confirmed_at, fixed_at").eq("id", order.issue_id).single(),
    db().from("contractor_ratings").select("rating, citizen_user_id").eq("work_order_id", workOrderId),
  ]);
  if (issueRes.error || !issueRes.data) throw new Error(`load issue for rating: ${issueRes.error?.message ?? "not found"}`);
  if (ratingsRes.error) throw new Error(`load ratings: ${ratingsRes.error.message}`);

  const issue = issueRes.data as IssueRow;
  const rows = (ratingsRes.data ?? []) as RatingRow[];
  const citizenCount = rows.length;
  const citizenAvg =
    citizenCount > 0 ? Math.round((rows.reduce((sum, r) => sum + Number(r.rating), 0) / citizenCount) * 100) / 100 : null;
  const aiScore = order.ai_preliminary_rating === null ? null : Number(order.ai_preliminary_rating);

  const rating = computeBayesianRating({ aiScore, citizenAvg, citizenCount });
  const mine = viewerUserId ? rows.find((r) => r.citizen_user_id === viewerUserId) : undefined;
  const hasRated = Boolean(mine);

  const blocked = raterBlockReason({ role: viewerStaff?.role ?? null, ngoId: viewerStaff?.ngoId ?? null }, { ngoId: order.ngo_id });
  let cannotRateReason: RatingEligibilityReason | null = null;
  if (!viewerUserId) cannotRateReason = "sign_in_required";
  else if (blocked) cannotRateReason = blocked;
  else if (issue.status !== "confirmed" || order.status !== "approved") cannotRateReason = "not_confirmed";
  else if (hasRated) cannotRateReason = "already_rated";
  else if (!isWithinRatingWindow(issue.confirmed_at ?? issue.fixed_at ?? order.updated_at)) {
    cannotRateReason = "window_expired";
  }

  return {
    workOrderId: order.id,
    issueId: order.issue_id,
    contractorId: order.contractor_id,
    ngoId: order.ngo_id,
    aiModel: order.ai_preliminary_model,
    aiNotes: order.ai_preliminary_notes,
    aiScoredAt: order.ai_preliminary_scored_at,
    rating,
    viewer: {
      hasRated,
      rating: mine ? Number(mine.rating) : null,
      canRate: cannotRateReason === null,
      cannotRateReason,
      maxDistanceM: RATING_MAX_DISTANCE_M,
    },
  };
}

/** Rating summary for the latest approved work order of an issue, or null if none exists. */
export async function getIssueRatingSummary(
  issueId: number,
  viewerUserId?: string | null,
  viewerStaff: RatingViewerStaff = null,
): Promise<WorkOrderRatingSummary | null> {
  const { data: order, error } = await db()
    .from("work_orders")
    .select("id")
    .eq("issue_id", issueId)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`find approved work order: ${error.message}`);
  if (!order) return null;
  return getWorkOrderRatingSummary(order.id as number, viewerUserId, viewerStaff);
}
