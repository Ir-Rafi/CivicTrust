"use server";

import { requireStaff } from "@/lib/auth/server";
import { expireTags, TAGS } from "@/lib/cache-tags";
import { offerHelp } from "@/lib/workflow";

/**
 * A signed-in NGO or volunteer group offers to fix an open issue; the ward officer decides by
 * assigning. The group comes from the account, not from the form.
 */
export async function offerToHelp(input: { issueId: number; note?: string }) {
  const ngo = await requireStaff("ngo");
  if (!ngo.ngoId) throw new Error("This account has no volunteer group.");
  const res = await offerHelp({ ...input, ngoId: ngo.ngoId, actorName: ngo.name });
  expireTags(TAGS.ngoOffers, TAGS.audit, TAGS.kpis);
  return res;
}
