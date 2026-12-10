import "server-only";
import { connection } from "next/server";
import { accountabilityFlags, type AccDispute, type AccIssue, type AccOrder, type AccProof } from "@/lib/accountability-rules";
import { db } from "@/lib/supabase/server";

export type AccountabilityData = { issues: AccIssue[]; orders: AccOrder[]; proofs: AccProof[]; disputes: AccDispute[] };

/** Records behind the accountability graph: no names of citizens, no photos, read-only. */
export async function loadAccountabilityData(): Promise<AccountabilityData> {
  const [issuesRes, ordersRes, proofsRes, disputesRes] = await Promise.all([
    db().from("issues").select("id, issue_type, status, road_name, area_en, area_bn, lat:location_lat, lng:location_lng, created_at"),
    db()
      .from("work_orders")
      .select("id, issue_id, assignee_type, contractor_id, ngo_id, status, deadline, payment_status, payment_released_at, agreed_cost, contractors(name), ngos(name)"),
    db().from("repair_proofs").select("work_order_id, verdict, officer_decision, created_at, reviewed_at"),
    db().from("citizen_feedback").select("issue_id, work_order_id, created_at").eq("verdict", "disputed"),
  ]);
  for (const [name, res] of [["issues", issuesRes], ["work orders", ordersRes], ["repair proofs", proofsRes], ["feedback", disputesRes]] as const) {
    if (res.error) throw new Error(`accountability ${name}: ${res.error.message}`);
  }

  const proofs: AccProof[] = (proofsRes.data ?? []).map((p) => ({
    workOrderId: Number(p.work_order_id),
    decision: (p.officer_decision ?? p.verdict) as AccProof["decision"],
    // An officer's approval counts from the review; an AI approval from the photo.
    createdAt: String(p.officer_decision ? (p.reviewed_at ?? p.created_at) : p.created_at),
  }));
  const approvedAt = new Map<number, string>();
  for (const p of proofs) {
    if (p.decision !== "approved") continue;
    const prev = approvedAt.get(p.workOrderId);
    if (!prev || p.createdAt < prev) approvedAt.set(p.workOrderId, p.createdAt);
  }

  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const orders: AccOrder[] = (ordersRes.data ?? []).map((o) => {
    const contractor = one(o.contractors as { name: string } | { name: string }[] | null);
    const ngo = one(o.ngos as { name: string } | { name: string }[] | null);
    const isNgo = o.assignee_type === "ngo";
    return {
      id: Number(o.id),
      issueId: Number(o.issue_id),
      assigneeKey: isNgo ? `ngo:${o.ngo_id}` : `contractor:${o.contractor_id}`,
      assigneeName: (isNgo ? ngo?.name : contractor?.name) ?? "—",
      status: String(o.status),
      deadline: String(o.deadline),
      approvedAt: approvedAt.get(Number(o.id)) ?? null,
      paymentStatus: String(o.payment_status),
      paymentReleasedAt: (o.payment_released_at as string | null) ?? null,
      agreedCost: o.agreed_cost === null ? null : Number(o.agreed_cost),
    };
  });

  const issues: AccIssue[] = (issuesRes.data ?? []).map((i) => ({
    id: Number(i.id),
    issueType: String(i.issue_type),
    status: String(i.status),
    roadName: (i.road_name as string | null) ?? null,
    areaEn: (i.area_en as string | null) ?? null,
    areaBn: (i.area_bn as string | null) ?? null,
    lat: Number(i.lat),
    lng: Number(i.lng),
    createdAt: String(i.created_at),
  }));
  const disputes: AccDispute[] = (disputesRes.data ?? []).map((d) => ({
    issueId: Number(d.issue_id),
    workOrderId: d.work_order_id === null ? null : Number(d.work_order_id),
    createdAt: String(d.created_at),
  }));
  return { issues, orders, proofs, disputes };
}

/** Open review flags per contractor or NGO, for the public scorecards (counts only). */
export async function flagCountsByAssignee(nowMs = Date.now()): Promise<Record<string, number>> {
  const flags = accountabilityFlags(await loadAccountabilityData(), nowMs);
  const counts: Record<string, number> = {};
  for (const f of flags) counts[f.assigneeKey] = (counts[f.assigneeKey] ?? 0) + 1;
  return counts;
}

/** The time the deadline and window rules use for this request (never baked into a cached page). */
export async function requestTime(): Promise<number> {
  await connection();
  return Date.now();
}
