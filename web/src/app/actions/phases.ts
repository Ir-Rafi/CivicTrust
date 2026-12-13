"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/auth/server";
import { canSubmitRepairFor } from "@/lib/auth/permissions";
import { db } from "@/lib/supabase/server";
import { expireTags, TAGS } from "@/lib/cache-tags";
import {
  approvePartialSettlement,
  expirePhases,
  releasePartialSettlement,
  reviewPhaseEvidence,
  submitPhaseEvidence,
} from "@/lib/phases";

async function action<T>(fn: () => Promise<T>) {
  try {
    const data = await fn();
    expireTags(TAGS.issues, TAGS.workOrders, TAGS.audit, TAGS.kpis);
    return { ok: true as const, data };
  } catch (e) {
    return {
      ok: false as const,
      error:
        e instanceof Error ? e.message : "Could not complete the phase action.",
    };
  }
}
export async function uploadPhaseProgress(form: FormData) {
  return action(async () => {
    const crew = await requireStaff("contractor", "ngo");
    const fields = z
      .object({
        phaseId: z.coerce.number().int().positive(),
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
        accuracy: z.coerce.number().min(0).max(15),
        capturedAt: z.iso.datetime(),
      })
      .parse(Object.fromEntries(form));
    const { data: f } = await db()
      .from("work_order_phases")
      .select("work_order_id")
      .eq("id", fields.phaseId)
      .single();
    const { data: order } = await db()
      .from("work_orders")
      .select("assignee_type,contractor_id,ngo_id")
      .eq("id", f?.work_order_id ?? 0)
      .single();
    if (!order || !canSubmitRepairFor(crew, order))
      throw new Error("This job is not assigned to your organisation.");
    const photo = form.get("photo");
    if (!(photo instanceof File)) throw new Error("Progress photo required.");
    return submitPhaseEvidence({
      ...fields,
      photo,
      actorRole: crew.role,
      actorName: crew.name,
    });
  });
}
export async function decidePhase(input: {
  evidenceId: number;
  percent: number;
  reason: string;
}) {
  return action(async () => {
    const officer = await requireStaff("officer");
    await reviewPhaseEvidence({ ...input, actorName: officer.name });
  });
}
export async function settleStoppedWork(input: {
  workOrderId: number;
  percent: number;
  reason: string;
}) {
  return action(async () => {
    const officer = await requireStaff("officer");
    await approvePartialSettlement({ ...input, actorName: officer.name });
  });
}
export async function releasePartialPayment(workOrderId: number) {
  return action(async () => {
    const officer = await requireStaff("officer");
    await releasePartialSettlement(workOrderId, officer.name);
  });
}
export async function checkPhaseDeadlines() {
  await requireStaff("officer", "contractor", "ngo");
  const stopped = await expirePhases();
  if (stopped) expireTags(TAGS.issues, TAGS.workOrders, TAGS.audit, TAGS.kpis);
  return { ok: true as const, data: stopped };
}
