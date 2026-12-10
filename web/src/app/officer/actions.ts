"use server";

import { askCivicTrust, type AssistantAnswer } from "@/lib/agent/assistant";
import { checkQuestion } from "@/lib/agent/rules";
import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/server";
import { expireTags, TAGS } from "@/lib/cache-tags";
import { listPrivacyReviewQueue, rerunPhotoPrivacyBlur, reviewPhotoPrivacy } from "@/lib/privacy";
import {
  assignWorkOrder,
  listIssueHistory,
  listOffers,
  listOfficerQueue,
  overrideIssue,
  releasePayment,
  reviewRepair,
} from "@/lib/workflow";

// Every officer action needs a signed-in officer account; the audit log records that officer's
// name from the server-side account, never a name sent by the browser.
async function requireOfficer() {
  return requireStaff("officer");
}

export async function getOfficerQueue(filters?: Parameters<typeof listOfficerQueue>[0]) {
  await requireOfficer();
  return listOfficerQueue(filters);
}

export async function correctIssue(input: Omit<Parameters<typeof overrideIssue>[0], "actorName">) {
  const officer = await requireOfficer();
  const res = await overrideIssue({ ...input, actorName: officer.name });
  expireTags(TAGS.issues, TAGS.audit, TAGS.kpis);
  return res;
}

export async function createWorkOrder(input: Omit<Parameters<typeof assignWorkOrder>[0], "createdBy">) {
  const officer = await requireOfficer();
  const res = await assignWorkOrder({ ...input, createdBy: officer.name });
  expireTags(TAGS.issues, TAGS.workOrders, TAGS.audit, TAGS.kpis);
  return res;
}

export async function reviewRepairProof(input: Omit<Parameters<typeof reviewRepair>[0], "actorName">) {
  const officer = await requireOfficer();
  const res = await reviewRepair({ ...input, actorName: officer.name });
  expireTags(TAGS.issues, TAGS.workOrders, TAGS.repairProofs, TAGS.audit, TAGS.kpis);
  return res;
}

/** Full audit history of one issue and its work orders (screen 5). */
export async function getIssueHistory(issueId: number) {
  await requireOfficer();
  return listIssueHistory(issueId);
}

/** NGOs and volunteer groups that offered to fix this issue. */
export async function getIssueOffers(issueId: number) {
  await requireOfficer();
  return listOffers(issueId);
}

export async function releaseWorkOrderPayment(input: { workOrderId: number }) {
  const officer = await requireOfficer();
  const res = await releasePayment({ workOrderId: input.workOrderId, actorName: officer.name });
  expireTags(TAGS.workOrders, TAGS.audit, TAGS.kpis);
  return res;
}

/** Officer-only list of report and repair photos awaiting privacy review/approval. */
export async function getPrivacyReviewQueue(limit?: number) {
  await requireOfficer();
  return listPrivacyReviewQueue(limit);
}

/** Officer decision to approve or hold a blurred display copy for public gallery display. */
export async function decidePhotoPrivacy(input: Omit<Parameters<typeof reviewPhotoPrivacy>[0], "actorName">) {
  const officer = await requireOfficer();
  const res = await reviewPhotoPrivacy({ ...input, actorName: officer.name });
  expireTags(TAGS.privacy, TAGS.audit);
  return res;
}

/** Officer action to re-run face/plate blurring on a stored private original photo. */
export async function rerunPrivacyBlur(input: Omit<Parameters<typeof rerunPhotoPrivacyBlur>[0], "actorName">) {
  const officer = await requireOfficer();
  const res = await rerunPhotoPrivacyBlur({ ...input, actorName: officer.name });
  expireTags(TAGS.privacy, TAGS.audit);
  return res;
}

/** "Ask CivicTrust": a read-only agent answer, with the question and the tools used logged. */
export async function askAssistant(input: { question: string }) {
  const officer = await requireOfficer();
  const checked = checkQuestion(input.question);
  if (!checked.ok) throw new Error(checked.error === "too_long" ? "Question too long." : "Question too short.");
  let result: AssistantAnswer;
  try {
    result = await askCivicTrust(checked.question);
  } catch (e) {
    console.error("Assistant failed", e instanceof Error ? e.message.slice(0, 200) : e);
    throw new Error("The assistant is busy right now. Please try again in a minute.");
  }
  await audit({
    actorRole: "officer",
    actorName: officer.name,
    action: "assistant_question",
    entity: "assistant",
    payload: {
      question: checked.question,
      tools: result.tools,
      ms: result.ms,
      model: result.model,
      lang: result.lang,
      removed_ids: result.removedIds,
      bangla_share: result.banglaShare,
    },
  });
  return result;
}
