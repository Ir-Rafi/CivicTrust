"use server";

import { isOfficer } from "@/lib/auth/permissions";
import { getStaff } from "@/lib/auth/server";
import { expireTags, TAGS } from "@/lib/cache-tags";
import { listAuditEntries, verifyAuditChain } from "@/lib/workflow";

export async function getAuditChainStatus() {
  return verifyAuditChain();
}

/** Forces a fresh hash-chain verification and audit log read on the next render. */
export async function recheckAuditChain() {
  expireTags(TAGS.audit);
  return verifyAuditChain();
}

/** Signed-in officers see full entries; everyone else gets citizen names and comments hidden. */
export async function getAuditEntries(input?: Omit<Parameters<typeof listAuditEntries>[0], "redact">) {
  const staff = await getStaff();
  return listAuditEntries({ ...input, redact: !isOfficer(staff) });
}
