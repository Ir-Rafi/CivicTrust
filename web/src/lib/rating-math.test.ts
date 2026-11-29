import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BAYESIAN_PRIOR_STRENGTH,
  MAX_CITIZEN_WEIGHT,
  RATING_MAX_DISTANCE_M,
  RATING_WINDOW_DAYS,
  checkRaterDistance,
  computeBayesianRating,
  isWithinRatingWindow,
  raterBlockReason,
  shouldFlagRatingForReview,
} from "./rating-math";

test("unrated when neither AI preliminary score nor citizen ratings exist", () => {
  const r = computeBayesianRating({ aiScore: null, citizenAvg: null, citizenCount: 0 });
  assert.equal(r.score, null);
  assert.equal(r.tier, "unrated");
  assert.equal(r.isPredictive, false);
  assert.equal(r.citizenWeight, 0);
  assert.equal(r.aiWeight, 0);
});

test("0 citizen ratings with AI preliminary score returns predictive AI tier", () => {
  const r = computeBayesianRating({ aiScore: 4.2, citizenAvg: null, citizenCount: 0 });
  assert.equal(r.score, 4.2);
  assert.equal(r.aiScore, 4.2);
  assert.equal(r.tier, "ai_predictive");
  assert.equal(r.isPredictive, true);
  assert.equal(r.citizenWeight, 0);
  assert.equal(r.aiWeight, 1);
  assert.match(r.messageEn, /may not be accurate/i);
});

test("1-2 citizen ratings enter early_citizen tier and blend with AI", () => {
  const one = computeBayesianRating({ aiScore: 4.5, citizenAvg: 2.0, citizenCount: 1 });
  assert.equal(one.tier, "early_citizen");
  assert.equal(one.isPredictive, false);
  assert.equal(one.citizenWeight, Math.round(MAX_CITIZEN_WEIGHT * (1 / (1 + BAYESIAN_PRIOR_STRENGTH)) * 1000) / 1000);
  assert.ok(one.score !== null && one.score > 2.0 && one.score < 4.5);

  const two = computeBayesianRating({ aiScore: 4.5, citizenAvg: 2.0, citizenCount: 2 });
  assert.equal(two.tier, "early_citizen");
  assert.equal(two.isPredictive, false);
  assert.ok(two.citizenWeight > one.citizenWeight);
  assert.ok(two.score !== null && one.score !== null && two.score < one.score);
});

test("3-9 citizen ratings enter citizen_backed tier with majority citizen weight", () => {
  const three = computeBayesianRating({ aiScore: 2.0, citizenAvg: 4.5, citizenCount: 3 });
  assert.equal(three.tier, "citizen_backed");
  assert.equal(three.isPredictive, false);
  assert.ok(three.citizenWeight >= 0.65);
  assert.match(three.messageEn, /mostly based on citizen/i);
});

test("10+ citizen ratings enter high_confidence tier and stay within 85-90% ceiling", () => {
  const ten = computeBayesianRating({ aiScore: 1.5, citizenAvg: 4.8, citizenCount: 10 });
  assert.equal(ten.tier, "high_confidence");
  assert.equal(ten.isPredictive, false);
  assert.ok(ten.citizenWeight >= 0.8 && ten.citizenWeight <= 0.9);

  const hundred = computeBayesianRating({ aiScore: 1.5, citizenAvg: 4.8, citizenCount: 100 });
  assert.equal(hundred.tier, "high_confidence");
  assert.ok(hundred.citizenWeight >= 0.85 && hundred.citizenWeight <= 0.9);
  assert.ok(hundred.aiWeight >= 0.1 && hundred.aiWeight <= 0.15);
});

test("citizen ratings without an AI preliminary score use 100% citizen weight", () => {
  const r = computeBayesianRating({ aiScore: null, citizenAvg: 4.4, citizenCount: 4 });
  assert.equal(r.score, 4.4);
  assert.equal(r.tier, "citizen_backed");
  assert.equal(r.citizenWeight, 1);
  assert.equal(r.aiWeight, 0);
  assert.equal(r.isPredictive, false);
});

test("isWithinRatingWindow enforces the 14-day window", () => {
  const now = new Date("2026-11-28T12:00:00Z").getTime();
  const inside = new Date(now - (RATING_WINDOW_DAYS - 1) * 86_400_000).toISOString();
  const exact = new Date(now - RATING_WINDOW_DAYS * 86_400_000).toISOString();
  const expired = new Date(now - (RATING_WINDOW_DAYS * 86_400_000 + 1)).toISOString();
  assert.equal(isWithinRatingWindow(inside, now), true);
  assert.equal(isWithinRatingWindow(exact, now), true);
  assert.equal(isWithinRatingWindow(expired, now), false);
});

test("shouldFlagRatingForReview flags not_fixed or contradictory low rating against high AI score", () => {
  assert.equal(shouldFlagRatingForReview({ rating: 2, lowRatingReason: "not_fixed", aiScore: 2.5 }), true);
  assert.equal(shouldFlagRatingForReview({ rating: 1, lowRatingReason: "poor_quality", aiScore: 4.2 }), true);
  assert.equal(shouldFlagRatingForReview({ rating: 2, lowRatingReason: "too_slow", aiScore: 3.5 }), false);
  assert.equal(shouldFlagRatingForReview({ rating: 5, lowRatingReason: null, aiScore: 4.5 }), false);
});

test("raterBlockReason: everyone but contractor accounts and the NGO that did the job may rate", () => {
  const contractorJob = { ngoId: null };
  const ngoJob = { ngoId: 7 };
  assert.equal(raterBlockReason({ role: null, ngoId: null }, contractorJob), null); // citizen
  assert.equal(raterBlockReason({ role: "officer", ngoId: null }, contractorJob), null);
  assert.equal(raterBlockReason({ role: "admin", ngoId: null }, contractorJob), null);
  assert.equal(raterBlockReason({ role: "contractor", ngoId: null }, contractorJob), "contractor_account");
  assert.equal(raterBlockReason({ role: "contractor", ngoId: null }, ngoJob), "contractor_account");
  assert.equal(raterBlockReason({ role: "ngo", ngoId: 7 }, ngoJob), "own_work");
  assert.equal(raterBlockReason({ role: "ngo", ngoId: 8 }, ngoJob), null); // another NGO
  assert.equal(raterBlockReason({ role: "ngo", ngoId: 7 }, contractorJob), null);
});

test("checkRaterDistance: within the radius counting GPS accuracy, else too far or inaccurate", () => {
  const issue = { lat: 23.75409, lng: 90.37135 };
  const metresNorth = (m: number) => issue.lat + m / 111_195;
  assert.equal(RATING_MAX_DISTANCE_M, 100);

  const near = checkRaterDistance(issue, { lat: metresNorth(50), lng: issue.lng, accuracyM: 10 });
  assert.equal(near.ok, true);
  assert.ok(Math.abs(near.distanceM - 50) <= 1);

  // 95 m away with ±10 m could be 105 m: not provably within 100 m.
  assert.deepEqual(checkRaterDistance(issue, { lat: metresNorth(95), lng: issue.lng, accuracyM: 10 }), { ok: false, reason: "too_far", distanceM: 95 });
  assert.equal(checkRaterDistance(issue, { lat: metresNorth(90), lng: issue.lng, accuracyM: 10 }).ok, true);
  const far = checkRaterDistance(issue, { lat: metresNorth(1000), lng: issue.lng, accuracyM: 5 });
  assert.equal(far.ok ? null : far.reason, "too_far");

  // A fix less accurate than the radius proves nothing, even right next to the issue.
  const vague = checkRaterDistance(issue, { lat: issue.lat, lng: issue.lng, accuracyM: 150 });
  assert.equal(vague.ok ? null : vague.reason, "inaccurate");
  const broken = checkRaterDistance(issue, { lat: issue.lat, lng: issue.lng, accuracyM: Number.NaN });
  assert.equal(broken.ok ? null : broken.reason, "inaccurate");
});
