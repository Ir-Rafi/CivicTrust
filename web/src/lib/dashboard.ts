import "server-only";
import type { IssueType } from "@/lib/ai/schemas";
import type { IssueStatus } from "@/lib/issues";
import { isOverdue } from "@/lib/overdue";
import { signedPublicDisplayUrl } from "@/lib/privacy";
import type { PrivacyStatus } from "@/lib/privacy-rules";
import { signedPhotoUrl } from "@/lib/reports";
import { db } from "@/lib/supabase/server";
import { getPhasePlan } from "@/lib/phases";
import type { PhasePlan } from "@/lib/phase-rules";

// Read-only queries behind the role screens. Writes go through the actions in BACKEND_CONTRACT.md.

export type WorkOrderStatus = "open" | "in_progress" | "submitted" | "approved" | "rejected" | "cancelled";
export type PaymentStatus = "withheld" | "eligible" | "released";
export type Verdict = "approved" | "rejected" | "needs_review";

export type DeadlineBasis = {
  band: string;
  hours: number;
  source: string;
  title: string;
  chunk_id?: number;
  similarity?: number;
} | null;

export type RepairChecks = {
  distance_m?: number;
  distance_passed?: boolean;
  fresh?: boolean;
  after_work_order?: boolean;
  ai?: { same_location: string; issue_resolved: string; confidence: number; reason: string } | null;
  ai_failed?: boolean;
};

export type RepairProof = {
  id: number;
  created_at: string;
  verdict: Verdict;
  verdict_reason_en: string | null;
  distance_m: number;
  checks: RepairChecks;
  officer_decision: "approved" | "rejected" | null;
  officer_reason: string | null;
  photoUrl: string | null;
};

export type WorkOrderDetail = {
  phasePlan?: PhasePlan | null;
  id: number;
  issue_id: number;
  assignee_type: "contractor" | "ngo";
  assignee_name: string | null;
  agreed_cost: number | null;
  deadline: string;
  deadline_basis: DeadlineBasis;
  status: WorkOrderStatus;
  payment_status: PaymentStatus;
  created_at: string;
  /** Past the deadline without an approved repair. */
  overdue: boolean;
  proofs: RepairProof[];
};

export async function getPaymentSummary() {
  const [orders, rejected] = await Promise.all([
    db().from("work_orders").select("status, payment_status, agreed_cost").neq("status", "cancelled"),
    db().from("repair_proofs").select("id", { count: "exact", head: true }).eq("verdict", "rejected"),
  ]);
  if (orders.error) throw new Error(`payment summary: ${orders.error.message}`);
  if (rejected.error) throw new Error(`rejected proofs: ${rejected.error.message}`);
  let withheld = 0;
  let released = 0;
  let verified = 0;
  for (const o of orders.data ?? []) {
    const cost = Number(o.agreed_cost ?? 0);
    if (o.payment_status === "released") released += cost;
    else if (o.payment_status === "withheld") withheld += cost;
    if (o.status === "approved") verified += 1;
  }
  const {data:partials,error:partialError}=await db().from("work_order_phase_plans").select("partial_amount,partial_status").eq("state","stopped").not("settlement_reviewed_at","is",null);
  if(partialError) throw new Error(`Partial settlements: ${partialError.message}`);
  for(const p of partials??[]) {
    if(p.partial_status==='released') released+=Number(p.partial_amount);
    else withheld+=Number(p.partial_amount);
  }
  return { withheld, released, verified, rejectedProofs: rejected.count ?? 0 };
}

export async function getIssueTotals() {
  const { data, error } = await db().from("issues").select("status, created_at, fixed_at").neq("status", "rejected");
  if (error) throw new Error(`issue totals: ${error.message}`);
  const rows = data ?? [];
  const fixed = rows.filter((r) => r.status === "fixed" || r.status === "confirmed");
  const fixHours = fixed
    .filter((r) => r.fixed_at)
    .map((r) => (new Date(r.fixed_at as string).getTime() - new Date(r.created_at).getTime()) / 3_600_000);
  return {
    total: rows.length,
    open: rows.length - fixed.length,
    fixed: fixed.length,
    avgFixHours: fixHours.length ? fixHours.reduce((a, b) => a + b, 0) / fixHours.length : null,
  };
}

export type Assignee = { id: number; name: string };

export async function listAssignees(): Promise<{ contractors: Assignee[]; ngos: Assignee[] }> {
  const [c, n] = await Promise.all([
    db().from("contractors").select("id, name, company").eq("active", true).order("name"),
    db().from("ngos").select("id, name").eq("active", true).order("name"),
  ]);
  if (c.error) throw new Error(`contractors: ${c.error.message}`);
  if (n.error) throw new Error(`ngos: ${n.error.message}`);
  return {
    contractors: (c.data ?? []).map((r) => ({ id: r.id, name: r.company ? `${r.name} (${r.company})` : r.name })),
    ngos: (n.data ?? []).map((r) => ({ id: r.id, name: r.name })),
  };
}

const ORDER_COLUMNS =
  "id, issue_id, assignee_type, agreed_cost, deadline, deadline_basis, status, payment_status, created_at, contractors(name), ngos(name), repair_proofs(id, created_at, verdict, verdict_reason_en, distance_m, checks, officer_decision, officer_reason, photo_path)";

type OrderRow = Omit<WorkOrderDetail, "assignee_name" | "proofs" | "agreed_cost" | "overdue"> & {
  agreed_cost: number | string | null;
  contractors: { name: string } | null;
  ngos: { name: string } | null;
  repair_proofs: (Omit<RepairProof, "photoUrl"> & { photo_path: string })[];
};

async function hydrateOrder(row: OrderRow): Promise<WorkOrderDetail> {
  const proofs = [...row.repair_proofs].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const { contractors, ngos, repair_proofs: _proofs, ...order } = row;
  void _proofs;
  return {
    ...order,
    phasePlan: await getPhasePlan(row.id),
    agreed_cost: order.agreed_cost === null ? null : Number(order.agreed_cost),
    assignee_name: contractors?.name ?? ngos?.name ?? null,
    overdue: isOverdue(order, Date.now()),
    proofs: await Promise.all(
      proofs.map(async ({ photo_path, ...p }) => ({ ...p, photoUrl: await signedPhotoUrl(photo_path) })),
    ),
  };
}

/** Every work order for one issue, newest first, with its repair proofs. */
export async function listIssueWorkOrders(issueId: number): Promise<WorkOrderDetail[]> {
  const { data, error } = await db()
    .from("work_orders")
    .select(ORDER_COLUMNS)
    .eq("issue_id", issueId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`issue work orders: ${error.message}`);
  return Promise.all(((data ?? []) as unknown as OrderRow[]).map(hydrateOrder));
}

export type WorkSite = {
  order: WorkOrderDetail;
  issue: { id: number; issue_type: IssueType; severity: number; status: IssueStatus; road_name: string | null; lat: number; lng: number };
  beforeUrl: string | null;
};

/** One work order as the assigned crew sees it: exact site location and the citizen's "before" photo. */
export async function getWorkSite(workOrderId: number, assignee: { contractorId?: number; ngoId?: number }): Promise<WorkSite | null> {
  let query = db().from("work_orders").select(ORDER_COLUMNS).eq("id", workOrderId);
  if (assignee.contractorId) query = query.eq("contractor_id", assignee.contractorId);
  if (assignee.ngoId) query = query.eq("ngo_id", assignee.ngoId);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(`work order: ${error.message}`);
  if (!data) return null;
  const order = await hydrateOrder(data as unknown as OrderRow);

  const [issue, before] = await Promise.all([
    db()
      .from("issues")
      .select("id, issue_type, severity, status, road_name, lat:location_lat, lng:location_lng")
      .eq("id", order.issue_id)
      .single(),
    db()
      .from("reports")
      .select("photo_path")
      .eq("issue_id", order.issue_id)
      .order("merged_as_duplicate", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);
  if (issue.error || !issue.data) throw new Error(`work site issue: ${issue.error?.message ?? "not found"}`);
  return {
    order,
    issue: issue.data as WorkSite["issue"],
    beforeUrl: before.data ? await signedPhotoUrl(before.data.photo_path) : null,
  };
}

/** Latest approved repair photo for an issue (citizen confirm/dispute screen). */
export async function getApprovedRepair(issueId: number) {
  const orders = await listIssueWorkOrders(issueId);
  const order = orders.find((o) => o.status === "approved" || o.status === "submitted");
  return order ? { order, proof: order.proofs[0] ?? null } : null;
}

/**
 * The same approved repair, but only the blurred display copy that is cleared for public
 * display. Public pages use this instead of `getApprovedRepair`, which signs the private
 * original for officer and crew screens.
 */
export async function getPublicApprovedRepair(issueId: number) {
  const { data, error } = await db()
    .from("work_orders")
    .select("id, status, repair_proofs(id, display_photo_path, privacy_status, public_approved, verdict, verdict_reason_en, created_at)")
    .eq("issue_id", issueId)
    .in("status", ["approved", "submitted"])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .order("created_at", { referencedTable: "repair_proofs", ascending: false })
    .order("id", { referencedTable: "repair_proofs", ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`public approved repair: ${error.message}`);
  if (!data) return null;

  type ProofRow = {
    id: number;
    display_photo_path: string | null;
    privacy_status: PrivacyStatus;
    public_approved: boolean;
    verdict: string;
    verdict_reason_en: string | null;
    created_at: string;
  };
  const row = data as unknown as { id: number; status: string; repair_proofs: ProofRow[] };
  const proof = row.repair_proofs?.[0] ?? null;
  if (!proof) return null;

  return {
    order: { id: row.id, status: row.status },
    proof: {
      id: proof.id,
      verdict: proof.verdict,
      verdict_reason_en: proof.verdict_reason_en,
      created_at: proof.created_at,
      // Null unless an officer approved the blurred copy for public display.
      photoUrl: await signedPublicDisplayUrl(proof),
    },
  };
}

export type VolunteerCandidate = {
  id: number;
  issue_type: IssueType;
  severity: number;
  report_count: number;
  road_name: string | null;
  area_en: string | null;
  area_bn: string | null;
  created_at: string;
  /** This group already offered to help with it. */
  offered: boolean;
};

/** Open, unassigned problems community groups can clear without heavy equipment. */
export async function listVolunteerCandidates(ngoId?: number): Promise<VolunteerCandidate[]> {
  const { data, error } = await db()
    .from("issues")
    .select("id, issue_type, severity, report_count, road_name, area_en, area_bn, created_at")
    .in("issue_type", ["garbage", "open_drain", "waterlogging"])
    .in("status", ["reported", "verified"])
    .order("severity", { ascending: false })
    .limit(20);
  if (error) throw new Error(`volunteer candidates: ${error.message}`);
  const rows = (data ?? []) as Omit<VolunteerCandidate, "offered">[];
  if (!ngoId || rows.length === 0) return rows.map((r) => ({ ...r, offered: false }));
  const { data: offers, error: offerError } = await db()
    .from("ngo_offers")
    .select("issue_id")
    .eq("ngo_id", ngoId)
    .in("issue_id", rows.map((r) => r.id));
  if (offerError) throw new Error(`volunteer offers: ${offerError.message}`);
  const offered = new Set((offers ?? []).map((o) => o.issue_id));
  return rows.map((r) => ({ ...r, offered: offered.has(r.id) }));
}

export type OrderFlag = "review" | "payable" | "overdue" | "unfinished" | "phase_late" | "phase_review";

/**
 * Issues whose work order needs an officer: a repair to review, a verified repair to pay, or a job
 * past its deadline. Review and payment come first: they are the officer's own next step.
 */
export async function listOrderFlags(): Promise<Map<number, OrderFlag>> {
  const now = Date.now();
  const [actionable, late] = await Promise.all([
    db()
      .from("work_orders")
      .select("issue_id, status, payment_status")
      .or("status.eq.submitted,and(status.eq.approved,payment_status.eq.eligible)"),
    db()
      .from("work_orders")
      .select("issue_id, status, deadline")
      .not("status", "in", "(approved,cancelled)")
      .lt("deadline", new Date(now).toISOString()),
  ]);
  if (actionable.error) throw new Error(`order flags: ${actionable.error.message}`);
  if (late.error) throw new Error(`overdue flags: ${late.error.message}`);
  const flags = new Map<number, OrderFlag>();
  for (const o of actionable.data ?? []) flags.set(o.issue_id, o.status === "submitted" ? "review" : "payable");
  for (const o of late.data ?? []) if (!flags.has(o.issue_id) && isOverdue(o, now)) flags.set(o.issue_id, "overdue");
  const [unfinished,phases]=await Promise.all([
    db().from("issues").select("id").not("unfinished_work_order_id","is",null),
    db().from("work_order_phase_plans").select("state,work_orders!work_order_phase_plans_work_order_id_fkey(issue_id,status),work_order_phases(target,approved_percent,due_at,work_order_phase_evidence(reviewed_at))").eq("state","active"),
  ]);
  if(unfinished.error||phases.error) throw new Error("Could not load phase priorities.");
  for(const p of phases.data??[]) {
    const order=(Array.isArray(p.work_orders)?p.work_orders[0]:p.work_orders) as {issue_id:number;status:string}|null;
    if(!order||['approved','cancelled'].includes(order.status)) continue;
    const pending=p.work_order_phases.filter(f=>Number(f.approved_percent??0)<f.target);
    if(pending.some(f=>Date.parse(f.due_at)<now)) flags.set(order.issue_id,'phase_late');
    else if(pending.some(f=>f.work_order_phase_evidence.some(e=>!e.reviewed_at))) flags.set(order.issue_id,'phase_review');
  }
  for(const issue of unfinished.data??[]) flags.set(issue.id,'unfinished');
  return flags;
}
