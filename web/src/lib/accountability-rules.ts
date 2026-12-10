import { distanceMeters, DUPLICATE_RADIUS_M } from "@/lib/geo";

// Accountability graph: links each issue to its area, road, work order, contractor or NGO, and
// payment, and raises published, fixed review flags (Docs/MEETING_DECISIONS_FINAL.md, section 4).
// Flags prompt an officer review; they are not accusations. Pure, so every rule is unit-tested.

/** A new report this close to an approved repair on the same named road counts as the same stretch. */
export const REPEAT_RADIUS_M = 100;
/** A repeat failure is a new report within this many days after the repair was approved. */
export const REPEAT_WINDOW_DAYS = 90;
/** Rate flags need at least this many jobs, so a handful of jobs never labels a contractor. */
export const MIN_JOBS_FOR_RATE_FLAGS = 5;
/** A rejection rate this many times the pilot-area average raises a flag. */
export const HIGH_REJECTION_FACTOR = 2;
/** At least this share of due jobs finished late (or still late) raises a flag. */
export const OFTEN_LATE_SHARE = 0.3;

export type AccIssue = {
  id: number;
  issueType: string;
  status: string;
  roadName: string | null;
  areaEn: string | null;
  areaBn: string | null;
  lat: number;
  lng: number;
  createdAt: string;
};

export type AccOrder = {
  id: number;
  issueId: number;
  assigneeKey: string; // "contractor:1" or "ngo:1"
  assigneeName: string;
  status: string;
  deadline: string;
  /** First time a repair was approved (AI or officer), or null. */
  approvedAt: string | null;
  paymentStatus: string;
  paymentReleasedAt: string | null;
  agreedCost: number | null;
};

export type AccProof = { workOrderId: number; decision: "approved" | "rejected" | "needs_review"; createdAt: string };
export type AccDispute = { issueId: number; workOrderId: number | null; createdAt: string };

export type FlagKind = "repeat_failure" | "high_rejection" | "paid_then_disputed" | "often_late";

export type AccFlag = {
  kind: FlagKind;
  assigneeKey: string;
  assigneeName: string;
  /** Records behind the flag, for the officer to open. */
  issueIds: number[];
  workOrderIds: number[];
  /** Numbers behind the flag, shown as evidence. */
  evidence: Record<string, number | string>;
};

const DAY_MS = 86_400_000;
const sameRoad = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The same stretch of road: within the duplicate radius anywhere, or within 100 m on the same named road. */
export function sameStretch(a: AccIssue, b: AccIssue): boolean {
  const d = distanceMeters(a, b);
  return d <= DUPLICATE_RADIUS_M || (d <= REPEAT_RADIUS_M && sameRoad(a.roadName, b.roadName));
}

/** Every review flag the records raise, as of `nowMs`. */
export function accountabilityFlags(
  input: { issues: AccIssue[]; orders: AccOrder[]; proofs: AccProof[]; disputes: AccDispute[] },
  nowMs: number,
): AccFlag[] {
  const flags: AccFlag[] = [];
  const issueById = new Map(input.issues.map((i) => [i.id, i]));
  const live = input.orders.filter((o) => o.status !== "cancelled");

  // 1. Repeat failure: a new report on the same stretch within 90 days of an approved repair.
  for (const o of live) {
    if (!o.approvedAt) continue;
    const fixed = issueById.get(o.issueId);
    if (!fixed) continue;
    const from = Date.parse(o.approvedAt);
    const later = input.issues.filter((i) => {
      if (i.id === fixed.id || i.status === "rejected") return false;
      const t = Date.parse(i.createdAt);
      return t > from && t <= from + REPEAT_WINDOW_DAYS * DAY_MS && sameStretch(fixed, i);
    });
    if (later.length) {
      const first = later.reduce((a, b) => (Date.parse(a.createdAt) <= Date.parse(b.createdAt) ? a : b));
      flags.push({
        kind: "repeat_failure",
        assigneeKey: o.assigneeKey,
        assigneeName: o.assigneeName,
        issueIds: [fixed.id, ...later.map((i) => i.id)],
        workOrderIds: [o.id],
        evidence: {
          new_reports: later.length,
          days_after_repair: Math.max(0, Math.floor((Date.parse(first.createdAt) - from) / DAY_MS)),
          distance_m: Math.round(distanceMeters(fixed, first)),
        },
      });
    }
  }

  const byAssignee = new Map<string, AccOrder[]>();
  for (const o of live) byAssignee.set(o.assigneeKey, [...(byAssignee.get(o.assigneeKey) ?? []), o]);

  // 2. High rejection: share of repair photos rejected, against the pilot-area average.
  const decided = input.proofs.filter((p) => p.decision !== "needs_review");
  const orderById = new Map(live.map((o) => [o.id, o]));
  const avg = decided.length ? decided.filter((p) => p.decision === "rejected").length / decided.length : 0;
  for (const [key, orders] of byAssignee) {
    const ids = new Set(orders.map((o) => o.id));
    const mine = decided.filter((p) => ids.has(p.workOrderId));
    const jobs = new Set(mine.map((p) => p.workOrderId)).size;
    if (jobs < MIN_JOBS_FOR_RATE_FLAGS || avg === 0) continue;
    const rejected = mine.filter((p) => p.decision === "rejected");
    const rate = rejected.length / mine.length;
    if (rate >= HIGH_REJECTION_FACTOR * avg) {
      flags.push({
        kind: "high_rejection",
        assigneeKey: key,
        assigneeName: orders[0].assigneeName,
        issueIds: [...new Set(rejected.map((p) => orderById.get(p.workOrderId)!.issueId))],
        workOrderIds: [...new Set(rejected.map((p) => p.workOrderId))],
        evidence: { rejection_pct: Math.round(rate * 100), area_average_pct: Math.round(avg * 100), jobs },
      });
    }
  }

  // 3. Paid, then disputed: payment released, and a citizen disputed the repair afterwards.
  for (const o of live) {
    if (!o.paymentReleasedAt) continue;
    const paid = Date.parse(o.paymentReleasedAt);
    const later = input.disputes.filter(
      (d) => (d.workOrderId === o.id || (d.workOrderId === null && d.issueId === o.issueId)) && Date.parse(d.createdAt) > paid,
    );
    if (later.length) {
      flags.push({
        kind: "paid_then_disputed",
        assigneeKey: o.assigneeKey,
        assigneeName: o.assigneeName,
        issueIds: [o.issueId],
        workOrderIds: [o.id],
        evidence: { disputes: later.length, ...(o.agreedCost !== null ? { amount_bdt: o.agreedCost } : {}) },
      });
    }
  }

  // 4. Often late: share of due jobs approved after the deadline, or still not approved past it.
  for (const [key, orders] of byAssignee) {
    const due = orders.filter((o) => o.approvedAt !== null || Date.parse(o.deadline) < nowMs);
    if (due.length < MIN_JOBS_FOR_RATE_FLAGS) continue;
    const late = due.filter((o) => (o.approvedAt ? Date.parse(o.approvedAt) : nowMs) > Date.parse(o.deadline));
    if (late.length / due.length >= OFTEN_LATE_SHARE) {
      flags.push({
        kind: "often_late",
        assigneeKey: key,
        assigneeName: orders[0].assigneeName,
        issueIds: late.map((o) => o.issueId),
        workOrderIds: late.map((o) => o.id),
        evidence: { late_pct: Math.round((late.length / due.length) * 100), late: late.length, due: due.length },
      });
    }
  }
  return flags;
}

export type GraphNode = { id: string; kind: "area" | "issue" | "order" | "assignee"; label: string; sub?: string; flagged: boolean; href?: string };
export type GraphEdge = { from: string; to: string; flagged: boolean };

/** Layered graph: area → issue → work order (with payment) → contractor or NGO. */
export function accountabilityGraph(input: { issues: AccIssue[]; orders: AccOrder[] }, flags: AccFlag[], areaName: (i: AccIssue) => string | null) {
  const flaggedIssues = new Set(flags.flatMap((f) => f.issueIds));
  const flaggedOrders = new Set(flags.flatMap((f) => f.workOrderIds));
  const flaggedAssignees = new Set(flags.map((f) => f.assigneeKey));
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const live = input.orders.filter((o) => o.status !== "cancelled");
  const withOrders = new Set(live.map((o) => o.issueId));

  for (const i of input.issues) {
    if (!withOrders.has(i.id)) continue; // the graph follows money and work; issues without a work order stay in the queue
    const area = areaName(i) ?? "—";
    const areaId = `area:${area}`;
    if (!nodes.has(areaId)) nodes.set(areaId, { id: areaId, kind: "area", label: area, flagged: false });
    nodes.set(`issue:${i.id}`, {
      id: `issue:${i.id}`,
      kind: "issue",
      label: `#CT-${i.id}`,
      sub: i.roadName ?? undefined,
      flagged: flaggedIssues.has(i.id),
      href: `/officer?issue=${i.id}`,
    });
    edges.push({ from: areaId, to: `issue:${i.id}`, flagged: flaggedIssues.has(i.id) });
  }
  for (const o of live) {
    if (!nodes.has(`issue:${o.issueId}`)) continue;
    nodes.set(`order:${o.id}`, { id: `order:${o.id}`, kind: "order", label: `WO-${o.id}`, sub: o.paymentStatus, flagged: flaggedOrders.has(o.id) });
    edges.push({ from: `issue:${o.issueId}`, to: `order:${o.id}`, flagged: flaggedOrders.has(o.id) });
    if (!nodes.has(o.assigneeKey)) {
      nodes.set(o.assigneeKey, { id: o.assigneeKey, kind: "assignee", label: o.assigneeName, flagged: flaggedAssignees.has(o.assigneeKey) });
    }
    edges.push({ from: `order:${o.id}`, to: o.assigneeKey, flagged: flaggedOrders.has(o.id) });
  }
  return { nodes: [...nodes.values()], edges };
}
