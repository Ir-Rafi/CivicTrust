import "server-only";
import { z } from "zod";
import { evaluatePhasePhoto, type ImageInput } from "@/lib/ai/gemini";
import { db, PHOTO_BUCKET } from "@/lib/supabase/server";
import { signedPhotoUrl } from "@/lib/storage";
import type { PhasePlan, WorkPhase } from "@/lib/phase-rules";

export async function expirePhases(
  workOrderId?: number,
  dryRun = false,
): Promise<number> {
  const { data, error } = await db().rpc("civic_phase_expire", {
    target_order: workOrderId ?? null,
    dry_run: dryRun,
  });
  if (error) throw new Error(`Phase deadline check: ${error.message}`);
  return Number(data ?? 0);
}

export async function getPhasePlan(
  workOrderId: number,
): Promise<PhasePlan | null> {
  const { data, error } = await db()
    .from("work_order_phase_plans")
    .select(
      "*, phases:work_order_phases(*, evidence:work_order_phase_evidence(*))",
    )
    .eq("work_order_id", workOrderId)
    .maybeSingle();
  if (error) throw new Error(`Phase plan: ${error.message}`);
  if (!data) return null;
  const raw = data as unknown as Omit<PhasePlan, "phases"> & {
    phases: (Omit<WorkPhase, "evidence"> & {
      evidence: (WorkPhase["evidence"][number] & { photo_path: string })[];
    })[];
  };
  return {
    ...raw,
    baseline_percent: Number(raw.baseline_percent),
    completed_percent: Number(raw.completed_percent),
    partial_amount: Number(raw.partial_amount),
    completion_score:
      raw.completion_score === null ? null : Number(raw.completion_score),
    phases: await Promise.all(
      raw.phases
        .sort((a, b) => a.position - b.position)
        .map(async (f) => ({
          ...f,
          approved_percent:
            f.approved_percent === null ? null : Number(f.approved_percent),
          evidence: await Promise.all(
            f.evidence
              .sort((a, b) => b.id - a.id)
              .map(async ({ photo_path, ...e }) => ({
                ...e,
                officer_percent:
                  e.officer_percent === null ? null : Number(e.officer_percent),
                photoUrl: await signedPhotoUrl(photo_path),
              })),
          ),
        })),
    ),
  };
}

export async function submitPhaseEvidence(input: {
  phaseId: number;
  photo: File;
  capturedAt: string;
  lat: number;
  lng: number;
  accuracy: number;
  actorName: string;
  actorRole: "contractor" | "ngo";
}) {
  const schema = z.object({
    phaseId: z.number().int().positive(),
    capturedAt: z.iso.datetime(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracy: z.number().min(0).max(15),
  });
  const v = schema.parse(input);
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(input.photo.type) ||
    input.photo.size < 1 ||
    input.photo.size > 4 * 1024 * 1024
  )
    throw new Error("Use a JPEG, PNG or WebP photo up to 4 MB.");
  const { data: f, error } = await db()
    .from("work_order_phases")
    .select("id,work_order_id,description,target,cutoff_at")
    .eq("id", v.phaseId)
    .single();
  if (error || !f) throw new Error("Phase not found.");
  await expirePhases(f.work_order_id);
  const plan = await getPhasePlan(f.work_order_id);
  const phase = plan?.phases.find((p) => p.id === v.phaseId);
  if (
    !plan ||
    !phase ||
    plan.state !== "active" ||
    Date.now() > Date.parse(phase.cutoff_at)
  )
    throw new Error("This phase is closed.");
  if (
    plan.phases.find((p) => (p.approved_percent ?? 0) < p.target)?.id !==
    phase.id
  )
    throw new Error("Submit the next unfinished phase.");
  if (phase.evidence.some((e) => !e.reviewed_at))
    throw new Error("Evidence is already waiting for officer review.");
  const { data: order } = await db()
    .from("work_orders")
    .select("issue_id,created_at")
    .eq("id", f.work_order_id)
    .single();
  if (!order) throw new Error("Work order not found.");
  const age = Date.now() - Date.parse(v.capturedAt);
  if (
    age > 30 * 60_000 ||
    age < -120_000 ||
    Date.parse(v.capturedAt) < Date.parse(order.created_at)
  )
    throw new Error("Take a fresh photo after assignment.");
  const { data: distance, error: distanceError } = await db().rpc(
    "repair_distance_to_issue",
    { target_issue_id: order.issue_id, lat: v.lat, lng: v.lng },
  );
  if (
    distanceError ||
    distance === null ||
    !Number.isFinite(Number(distance)) ||
    Number(distance) > 15
  )
    throw new Error(
      "Take the progress photo within 15 metres of the work site.",
    );
  const bytes = Buffer.from(await input.photo.arrayBuffer());
  const { data: before } = await db()
    .from("reports")
    .select("photo_path")
    .eq("issue_id", order.issue_id)
    .order("merged_as_duplicate")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  let ai = null;
  let aiError: string | null = null;
  try {
    if (!before) throw new Error("Original photo unavailable");
    const { data: blob } = await db()
      .storage.from(PHOTO_BUCKET)
      .download(before.photo_path);
    if (!blob) throw new Error("Original photo unavailable");
    const original: ImageInput = {
      base64: Buffer.from(await blob.arrayBuffer()).toString("base64"),
      mimeType: blob.type || "image/jpeg",
    };
    ai = await evaluatePhasePhoto(
      original,
      { base64: bytes.toString("base64"), mimeType: input.photo.type },
      plan.phases.map((p) => ({
        description: p.description,
        target: p.target,
      })),
      f.description,
      plan.baseline_percent,
    );
  } catch {
    aiError =
      "Vision assessment unavailable. An officer must assess the evidence manually.";
  }
  const ext =
    input.photo.type === "image/png"
      ? "png"
      : input.photo.type === "image/webp"
        ? "webp"
        : "jpg";
  const path = `phases/${f.work_order_id}/${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await db()
    .storage.from(PHOTO_BUCKET)
    .upload(path, bytes, { contentType: input.photo.type });
  if (uploadError) throw new Error("Could not store progress evidence.");
  const { data: id, error: saveError } = await db().rpc("civic_phase_submit", {
    v_phase: v.phaseId,
    v_path: path,
    v_captured: v.capturedAt,
    v_distance: Number(distance),
    v_ai: ai,
    v_error: aiError,
    v_actor: input.actorName,
    v_role: input.actorRole,
  });
  if (saveError) {
    await db().storage.from(PHOTO_BUCKET).remove([path]);
    await expirePhases(f.work_order_id);
    throw new Error(saveError.message);
  }
  return { id: Number(id), ai, aiError };
}

export async function reviewPhaseEvidence(input: {
  evidenceId: number;
  percent: number;
  reason: string;
  actorName: string;
}) {
  const v = z
    .object({
      evidenceId: z.number().int().positive(),
      percent: z.number().min(0).max(100),
      reason: z.string().trim().min(3).max(1000),
      actorName: z.string().min(1),
    })
    .parse(input);
  await expirePhases();
  const { error } = await db().rpc("civic_phase_review", {
    v_evidence: v.evidenceId,
    v_percent: v.percent,
    v_reason: v.reason,
    v_actor: v.actorName,
  });
  if (error) throw new Error(error.message);
}
export async function approvePartialSettlement(input: {
  workOrderId: number;
  percent: number;
  reason: string;
  actorName: string;
}) {
  const v = z
    .object({
      workOrderId: z.number().int().positive(),
      percent: z.number().min(0).max(100),
      reason: z.string().trim().min(3).max(1000),
      actorName: z.string().min(1),
    })
    .parse(input);
  const { error } = await db().rpc("civic_phase_settle", {
    v_order: v.workOrderId,
    v_percent: v.percent,
    v_reason: v.reason,
    v_actor: v.actorName,
  });
  if (error) throw new Error(error.message);
}
export async function releasePartialSettlement(
  workOrderId: number,
  actorName: string,
) {
  z.number().int().positive().parse(workOrderId);
  const { error } = await db().rpc("civic_phase_release", {
    v_order: workOrderId,
    v_actor: actorName,
  });
  if (error) throw new Error(error.message);
}

/** This score measures delivery of assigned scope; it never changes the 1–5 quality rating. */
export async function contractorCompletionScores() {
  const { data, error } = await db()
    .from("work_order_phase_plans")
    .select(
      "completion_score,settlement_reviewed_at,work_orders!work_order_phase_plans_work_order_id_fkey(contractor_id,status)",
    );
  if (error) throw new Error(`Completion scores: ${error.message}`);
  const scores = new Map<number, number[]>();
  for (const row of data ?? []) {
    const order = (
      Array.isArray(row.work_orders) ? row.work_orders[0] : row.work_orders
    ) as { contractor_id: number | null; status: string } | null;
    if (
      order?.contractor_id &&
      row.completion_score !== null &&
      (order.status === "approved" ||
        (order.status === "cancelled" && row.settlement_reviewed_at))
    )
      scores.set(order.contractor_id, [
        ...(scores.get(order.contractor_id) ?? []),
        Number(row.completion_score),
      ]);
  }
  return new Map(
    [...scores].map(([id, values]) => [
      id,
      {
        score:
          Math.round(
            (values.reduce((a, b) => a + b, 0) / values.length) * 100,
          ) / 100,
        jobs: values.length,
      },
    ]),
  );
}
