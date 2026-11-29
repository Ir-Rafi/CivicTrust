// Pure Bayesian contractor rating math and 4-tier confidence messaging.
// Kept free of server-only imports so rules can be unit-tested and shared cleanly.

import type { StaffRole } from "@/lib/auth/permissions";
import { distanceMeters } from "@/lib/geo";

export const RATING_MIN = 1;
export const RATING_MAX = 5;
export const RATING_WINDOW_DAYS = 14;

/**
 * Asymptotic ceiling for citizen weight when blending with the AI preliminary score.
 * Leaves 12% weight on the AI prior (within the 10-15% target) and up to 88% on
 * citizen assessments (within the 85-90% target).
 */
export const MAX_CITIZEN_WEIGHT = 0.88;

/** Prior pseudo-count controlling how quickly citizen ratings overtake the AI estimate. */
export const BAYESIAN_PRIOR_STRENGTH = 1.0;

export const LOW_RATING_REASONS = ["not_fixed", "poor_quality", "site_left_messy", "too_slow"] as const;
export type LowRatingReason = (typeof LOW_RATING_REASONS)[number];

export type RatingTier = "unrated" | "ai_predictive" | "early_citizen" | "citizen_backed" | "high_confidence";

export type BayesianRatingResult = {
  score: number | null;
  aiScore: number | null;
  citizenAvg: number | null;
  citizenCount: number;
  citizenWeight: number;
  aiWeight: number;
  isPredictive: boolean;
  tier: RatingTier;
  labelEn: string;
  labelBn: string;
  messageEn: string;
  messageBn: string;
};

const clampRating = (value: number) => Math.min(RATING_MAX, Math.max(RATING_MIN, value));
const round2 = (value: number) => Math.round(value * 100) / 100;
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const bnNum = (n: number) => n.toLocaleString("bn-BD", { maximumFractionDigits: 0 });

function tierCopy(tier: RatingTier, citizenCount: number): Pick<BayesianRatingResult, "labelEn" | "labelBn" | "messageEn" | "messageBn"> {
  switch (tier) {
    case "unrated":
      return {
        labelEn: "Not yet rated",
        labelBn: "এখনো মূল্যায়ন হয়নি",
        messageEn: "No AI preliminary score or citizen ratings yet.",
        messageBn: "এখনো এআই প্রাথমিক স্কোর বা নাগরিক মূল্যায়ন নেই।",
      };
    case "ai_predictive":
      return {
        labelEn: "Predictive AI estimate",
        labelBn: "এআই প্রাথমিক অনুমান",
        messageEn: "Predictive score from AI inspection only — may not be accurate until citizens rate the repair.",
        messageBn: "শুধু এআই পরিদর্শনের প্রাথমিক অনুমান — নাগরিকরা মূল্যায়ন না করা পর্যন্ত এটি সম্পূর্ণ নির্ভুল নাও হতে পারে।",
      };
    case "early_citizen":
      return {
        labelEn: "Early citizen rating",
        labelBn: "প্রাথমিক নাগরিক মূল্যায়ন",
        messageEn: `Based on ${citizenCount} citizen rating(s) blended with AI — much more accurate than AI alone.`,
        messageBn: `${bnNum(citizenCount)}টি নাগরিক মূল্যায়ন ও এআই স্কোরের সমন্বয়ে তৈরি — শুধু এআই-এর তুলনায় অনেক বেশি নির্ভরযোগ্য।`,
      };
    case "citizen_backed":
      return {
        labelEn: "Citizen-backed rating",
        labelBn: "নাগরিক-সমর্থিত মূল্যায়ন",
        messageEn: `Mostly based on citizen assessments (${citizenCount} ratings) and accurate.`,
        messageBn: `প্রধানত নাগরিক মূল্যায়নের (${bnNum(citizenCount)}টি) ওপর ভিত্তি করে তৈরি ও নির্ভরযোগ্য।`,
      };
    case "high_confidence":
      return {
        labelEn: "High-confidence rating",
        labelBn: "উচ্চ-নির্ভরযোগ্য মূল্যায়ন",
        messageEn: `Rated by ${citizenCount} citizens — strongly citizen-driven and reliable.`,
        messageBn: `${bnNum(citizenCount)} জন নাগরিকের মূল্যায়নে তৈরি — অত্যন্ত নির্ভরযোগ্য।`,
      };
  }
}

/**
 * Blend the AI preliminary score (1-5) with citizen ratings (1-5) using a Bayesian weight curve.
 * With 0 citizen ratings, shows the predictive AI score (isPredictive = true).
 * As citizen ratings accumulate, citizen weight grows toward MAX_CITIZEN_WEIGHT (88%).
 */
export function computeBayesianRating(input: {
  aiScore: number | null;
  citizenAvg: number | null;
  citizenCount: number;
}): BayesianRatingResult {
  const count = Number.isFinite(input.citizenCount) ? Math.max(0, Math.floor(input.citizenCount)) : 0;
  const aiScore = input.aiScore !== null && Number.isFinite(input.aiScore) ? round2(clampRating(input.aiScore)) : null;
  const citizenAvg =
    count > 0 && input.citizenAvg !== null && Number.isFinite(input.citizenAvg) ? round2(clampRating(input.citizenAvg)) : null;

  if (count === 0 || citizenAvg === null) {
    if (aiScore === null) {
      return {
        score: null,
        aiScore: null,
        citizenAvg: null,
        citizenCount: 0,
        citizenWeight: 0,
        aiWeight: 0,
        isPredictive: false,
        tier: "unrated",
        ...tierCopy("unrated", 0),
      };
    }
    return {
      score: aiScore,
      aiScore,
      citizenAvg: null,
      citizenCount: 0,
      citizenWeight: 0,
      aiWeight: 1,
      isPredictive: true,
      tier: "ai_predictive",
      ...tierCopy("ai_predictive", 0),
    };
  }

  const tier: RatingTier = count >= 10 ? "high_confidence" : count >= 3 ? "citizen_backed" : "early_citizen";
  if (aiScore === null) {
    return {
      score: citizenAvg,
      aiScore: null,
      citizenAvg,
      citizenCount: count,
      citizenWeight: 1,
      aiWeight: 0,
      isPredictive: false,
      tier,
      ...tierCopy(tier, count),
    };
  }

  const citizenWeight = round3(MAX_CITIZEN_WEIGHT * (count / (count + BAYESIAN_PRIOR_STRENGTH)));
  const aiWeight = round3(1 - citizenWeight);
  const blended = round2(clampRating(aiScore * (1 - citizenWeight) + citizenAvg * citizenWeight));

  return {
    score: blended,
    aiScore,
    citizenAvg,
    citizenCount: count,
    citizenWeight,
    aiWeight,
    isPredictive: false,
    tier,
    ...tierCopy(tier, count),
  };
}

/** True when `nowMs` is within RATING_WINDOW_DAYS after `referenceIso`. */
export function isWithinRatingWindow(referenceIso: string, nowMs = Date.now()): boolean {
  const refMs = Date.parse(referenceIso);
  if (!Number.isFinite(refMs)) return false;
  const elapsedMs = nowMs - refMs;
  return elapsedMs <= RATING_WINDOW_DAYS * 86_400_000;
}

/** Flag a citizen rating for officer review if they report "not_fixed" or strongly contradict a high AI score. */
export function shouldFlagRatingForReview(input: {
  rating: number;
  lowRatingReason?: LowRatingReason | null;
  aiScore: number | null;
}): boolean {
  if (input.lowRatingReason === "not_fixed") return true;
  if (input.rating <= 2 && input.aiScore !== null && input.aiScore >= 4) return true;
  return false;
}

/** A rater must be this close to the repaired issue, counting the accuracy of their GPS fix. */
export const RATING_MAX_DISTANCE_M = 100;

export type RaterBlockReason = "contractor_account" | "own_work";

/**
 * Who may rate a repair: anyone signed in except contractor accounts (they could rate their own
 * or a rival's work) and the staff of the NGO that did this job. The role and organisation come
 * from the signed-in staff account on the server, never from the browser.
 */
export function raterBlockReason(
  rater: { role: StaffRole | null; ngoId: number | null },
  order: { ngoId: number | null },
): RaterBlockReason | null {
  if (rater.role === "contractor") return "contractor_account";
  if (rater.role === "ngo" && rater.ngoId !== null && rater.ngoId === order.ngoId) return "own_work";
  return null;
}

export type RaterDistanceResult =
  | { ok: true; distanceM: number }
  | { ok: false; reason: "inaccurate" | "too_far"; distanceM: number };

/**
 * The rater's device GPS must place them within RATING_MAX_DISTANCE_M of the issue even in the
 * worst case (distance plus accuracy). A fix less accurate than the radius itself proves nothing.
 */
export function checkRaterDistance(
  issue: { lat: number; lng: number },
  fix: { lat: number; lng: number; accuracyM: number },
  maxM = RATING_MAX_DISTANCE_M,
): RaterDistanceResult {
  const distanceM = Math.round(distanceMeters(issue, fix));
  if (!Number.isFinite(fix.accuracyM) || fix.accuracyM < 0 || fix.accuracyM > maxM) {
    return { ok: false, reason: "inaccurate", distanceM };
  }
  if (distanceM + fix.accuracyM > maxM) return { ok: false, reason: "too_far", distanceM };
  return { ok: true, distanceM };
}
