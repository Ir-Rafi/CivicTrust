"use server";

import { z } from "zod";
import { listPublicRepairGallery } from "@/lib/privacy";
import { listPublicIssues, listPublicLog } from "@/lib/public-log";
import { getWorkOrderRatingSummary } from "@/lib/ratings";
import { listContractorScorecards, listWardStats } from "@/lib/workflow";

export async function getPublicWardStats() {
  return listWardStats();
}

export async function getPublicContractorScorecards() {
  return listContractorScorecards();
}

/** Predictive AI + Bayesian citizen rating summary for one work order (no citizen PII). */
export async function getPublicWorkOrderRating(workOrderId: number) {
  const parsed = z.number().int().positive().safeParse(workOrderId);
  if (!parsed.success) return null;
  return getWorkOrderRatingSummary(parsed.data);
}

/** Where each problem was reported and whether it is assigned or fixed. No coordinates or names. */
export async function getPublicIssues(limit?: number) {
  return listPublicIssues(limit);
}

/** Plain-language log of reports, assignments, fixes and citizen feedback. */
export async function getPublicLog(limit?: number) {
  return listPublicLog(limit);
}

/** Before/after gallery of verified repairs using ONLY officer-approved blurred display copies. */
export async function getPublicRepairGallery(limit?: number) {
  return listPublicRepairGallery(limit);
}
