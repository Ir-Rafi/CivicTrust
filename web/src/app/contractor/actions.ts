"use server";

import { z } from "zod";
import { assigneeOf, canSubmitRepairFor } from "@/lib/auth/permissions";
import { requireStaff } from "@/lib/auth/server";
import { expireTags, TAGS } from "@/lib/cache-tags";
import { db } from "@/lib/supabase/server";
import { listWorkOrdersForAssignee, startWork, submitRepairProof } from "@/lib/workflow";

const repairFieldsSchema = z.object({
  workOrderId: z.coerce.number().int().positive(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  capturedAt: z.iso.datetime(),
  locationSource: z.enum(["gps", "site"]).default("gps"),
});

/** A signed-in contractor or NGO submits a repair photo for one of its own work orders. */
export async function submitRepair(formData: FormData) {
  const crew = await requireStaff("contractor", "ngo");
  const photo = formData.get("photo");
  if (!(photo instanceof File)) throw new Error("Repair photo is required");
  const fields = repairFieldsSchema.safeParse(Object.fromEntries(formData));
  if (!fields.success) throw new Error("Invalid repair submission");

  const { data: order, error } = await db()
    .from("work_orders")
    .select("assignee_type, contractor_id, ngo_id")
    .eq("id", fields.data.workOrderId)
    .maybeSingle();
  if (error) throw new Error(`load work order: ${error.message}`);
  if (!order || !canSubmitRepairFor(crew, order)) throw new Error("This work order is not assigned to your account.");

  const proof = await submitRepairProof({
    ...fields.data,
    capturedAt: new Date(fields.data.capturedAt),
    photo,
    actorRole: crew.role,
    actorName: crew.name,
  });
  expireTags(TAGS.issues, TAGS.workOrders, TAGS.repairProofs, TAGS.privacy, TAGS.ratings, TAGS.audit, TAGS.kpis);
  return proof;
}

/** The signed-in contractor or NGO marks one of its own open work orders as started. */
export async function startWorkOrder(input: { workOrderId: number }) {
  const crew = await requireStaff("contractor", "ngo");
  const workOrderId = z.number().int().positive().parse(input.workOrderId);
  const { data: order, error } = await db()
    .from("work_orders")
    .select("assignee_type, contractor_id, ngo_id")
    .eq("id", workOrderId)
    .maybeSingle();
  if (error) throw new Error(`load work order: ${error.message}`);
  if (!order || !canSubmitRepairFor(crew, order)) throw new Error("This work order is not assigned to your account.");
  const res = await startWork({ workOrderId, actorRole: crew.role, actorName: crew.name });
  expireTags(TAGS.issues, TAGS.workOrders, TAGS.audit, TAGS.kpis);
  return res;
}

/** Work orders of the signed-in contractor or NGO; the organisation comes from the account. */
export async function getMyWorkOrders(status?: string) {
  const crew = await requireStaff("contractor", "ngo");
  const assignee = assigneeOf(crew);
  if (!assignee) throw new Error("This account has no organisation.");
  return listWorkOrdersForAssignee({ ...assignee, status });
}
