import "server-only";
import { revalidateTag, updateTag } from "next/cache";

export const TAGS = {
  issues: "issues",
  reports: "reports",
  workOrders: "work_orders",
  repairProofs: "repair_proofs",
  audit: "audit",
  kpis: "kpis",
  privacy: "privacy",
  assignees: "assignees",
  ratings: "ratings",
  ngoOffers: "ngo_offers",
} as const;

export type CacheTag = (typeof TAGS)[keyof typeof TAGS];

/**
 * Immediately expire cached reads after a mutation inside a Server Action so the actor sees
 * read-your-own-writes immediately while subsequent navigations stay fast and cached.
 */
export function expireTags(...tags: CacheTag[]) {
  for (const tag of new Set(tags)) {
    updateTag(tag);
  }
}

/** Stale-while-revalidate tag invalidation for Route Handlers (e.g. cron jobs). */
export function revalidateTags(...tags: CacheTag[]) {
  for (const tag of new Set(tags)) {
    revalidateTag(tag, "max");
  }
}
