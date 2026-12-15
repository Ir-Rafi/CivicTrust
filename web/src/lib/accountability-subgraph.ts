/**
 * Graph RAG over the accountability graph: retrieves the part of the graph a question is about,
 * as typed nodes, relations and review flags, for the officer assistant to answer from.
 *
 * The graph is the one the officer's Accountability tab draws (accountability-rules.ts):
 *   area → issue → work order (payment status) → contractor or NGO,
 * plus "reported again" relations from repeat-failure flags (an issue reported on the same
 * stretch of road within 90 days of an approved repair).
 *
 * Retrieval: seed nodes are found from the question's filters (issue, work order, contractor/NGO
 * name, area, road, or flagged parts; with no filter, every contractor and NGO, i.e. the whole
 * graph within the node limit), then the graph is walked away from each seed in both
 * directions along the layers, never turning back. From an issue that gives its area, its work
 * orders and who did them; from a contractor, all its jobs, their issues and areas; from an area,
 * its issues, jobs and contractors. Pure: the records are passed in.
 *
 * Privacy: no coordinates, costs, photos or citizen details leave this module.
 */
import type { AccFlag, AccIssue, AccOrder, FlagKind } from "@/lib/accountability-rules";
import { insidePilot, isPilotAreaName } from "@/lib/geo";

export type SubgraphQuery = {
  issueId?: number;
  workOrderId?: number;
  /** Contractor or NGO name, matched as part of the name, ignoring case. */
  assignee?: string;
  /** Area name in English or Bangla, matched as part of the name, ignoring case. "Dhanmondi" is the whole pilot area. */
  area?: string;
  /** Road name, matched as part of the name, ignoring case. */
  road?: string;
  /** Start from every flagged work order, contractor and NGO. */
  flaggedOnly?: boolean;
};

export type SubgraphRelation = "in_area" | "has_work_order" | "assigned_to" | "reported_again_after_repair";

export type Subgraph = {
  matched: { issues: number; work_orders: number; assignees: number; areas: number };
  areas: { name: string }[];
  issues: { issue_id: number; type: string; status: string; road: string | null; area: string | null }[];
  work_orders: {
    work_order_id: number;
    issue_id: number;
    assignee: string;
    status: string;
    payment_status: string;
    deadline: string;
    repair_approved: boolean;
  }[];
  assignees: { name: string; kind: "contractor" | "ngo"; jobs: number; open_flags: number }[];
  relations: { from: string; relation: SubgraphRelation; to: string }[];
  flags: { kind: FlagKind; assignee: string; issue_ids: number[]; work_order_ids: number[]; evidence: Record<string, number | string> }[];
  truncated: boolean;
};

export const SUBGRAPH_MAX_NODES = 60;

// Evidence keys that may leave the module (amount_bdt, a cost, does not).
const EVIDENCE_KEYS = new Set(["new_reports", "days_after_repair", "distance_m", "rejection_pct", "area_average_pct", "jobs", "disputes", "late_pct", "late", "due"]);

type Layer = 0 | 1 | 2 | 3; // area, issue, work order, assignee
const layerOf = (id: string): Layer => (id.startsWith("area:") ? 0 : id.startsWith("issue:") ? 1 : id.startsWith("order:") ? 2 : 3);
const includes = (value: string | null | undefined, needle: string) => !!value && value.toLowerCase().includes(needle.trim().toLowerCase());

export function accountabilitySubgraph(
  data: { issues: AccIssue[]; orders: AccOrder[] },
  flags: AccFlag[],
  query: SubgraphQuery,
  maxNodes = SUBGRAPH_MAX_NODES,
): Subgraph {
  const areaOf = (i: AccIssue) => i.areaEn ?? i.areaBn ?? null;
  const issueById = new Map(data.issues.map((i) => [i.id, i]));
  // Same scope as the officer's graph: work that is still live, on issues that exist.
  const orders = data.orders.filter((o) => o.status !== "cancelled" && issueById.has(o.issueId));
  const orderById = new Map(orders.map((o) => [o.id, o]));

  // Adjacency between neighbouring layers.
  const adj = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    (adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(b);
    (adj.get(b) ?? adj.set(b, new Set()).get(b)!).add(a);
  };
  for (const o of orders) {
    const issue = issueById.get(o.issueId)!;
    link(`area:${areaOf(issue) ?? "—"}`, `issue:${issue.id}`);
    link(`issue:${issue.id}`, `order:${o.id}`);
    link(`order:${o.id}`, o.assigneeKey);
  }

  // Seeds from the query.
  const seeds = new Set<string>();
  if (query.issueId !== undefined && issueById.has(query.issueId)) seeds.add(`issue:${query.issueId}`);
  if (query.workOrderId !== undefined && orderById.has(query.workOrderId)) seeds.add(`order:${query.workOrderId}`);
  if (query.assignee?.trim()) for (const o of orders) if (includes(o.assigneeName, query.assignee)) seeds.add(o.assigneeKey);
  if (query.area?.trim() && isPilotAreaName(query.area)) {
    // The whole pilot area: start from its issues, so work outside the bounds is left out.
    for (const i of data.issues) if (insidePilot(i.lat, i.lng) && adj.has(`issue:${i.id}`)) seeds.add(`issue:${i.id}`);
  } else if (query.area?.trim()) {
    for (const i of data.issues) if (includes(i.areaEn, query.area) || includes(i.areaBn, query.area)) if (adj.has(`issue:${i.id}`)) seeds.add(`area:${areaOf(i) ?? "—"}`);
  }
  if (query.road?.trim()) for (const i of data.issues) if (includes(i.roadName, query.road) && adj.has(`issue:${i.id}`)) seeds.add(`issue:${i.id}`);
  if (query.flaggedOnly) {
    for (const f of flags) {
      if (adj.has(f.assigneeKey)) seeds.add(f.assigneeKey);
      for (const id of f.workOrderIds) if (orderById.has(id)) seeds.add(`order:${id}`);
    }
  }
  // No filter at all: the whole graph (from every contractor and NGO up), within the node limit.
  const noFilter =
    query.issueId === undefined && query.workOrderId === undefined && !query.assignee?.trim() && !query.area?.trim() && !query.road?.trim() && !query.flaggedOnly;
  if (noFilter) for (const o of orders) seeds.add(o.assigneeKey);
  const matched = { issues: 0, work_orders: 0, assignees: 0, areas: 0 };
  for (const s of seeds) matched[(["areas", "issues", "work_orders", "assignees"] as const)[layerOf(s)]]++;

  // Walk away from each seed, up and down the layers, never turning back.
  const included = new Set<string>();
  let truncated = false;
  const queue: { id: string; dir: -1 | 0 | 1 }[] = [...seeds].sort().map((id) => ({ id, dir: 0 }));
  while (queue.length) {
    const { id, dir } = queue.shift()!;
    if (included.has(id)) continue;
    if (included.size >= maxNodes) {
      truncated = true;
      break;
    }
    included.add(id);
    for (const next of [...(adj.get(id) ?? [])].sort()) {
      const step = Math.sign(layerOf(next) - layerOf(id)) as -1 | 1;
      if ((dir === 0 || step === dir) && !included.has(next)) queue.push({ id: next, dir: step });
    }
  }

  // Flags touching what was retrieved; their "reported again" issues join the graph.
  const relations: Subgraph["relations"] = [];
  const touched = flags.filter(
    (f) => included.has(f.assigneeKey) || f.workOrderIds.some((id) => included.has(`order:${id}`)) || f.issueIds.some((id) => included.has(`issue:${id}`)),
  );
  for (const f of touched) {
    if (f.kind !== "repeat_failure") continue;
    const [fixed, ...later] = f.issueIds;
    if (!included.has(`issue:${fixed}`)) continue;
    for (const id of later) {
      if (!issueById.has(id)) continue;
      if (!included.has(`issue:${id}`)) {
        if (included.size >= maxNodes) {
          truncated = true;
          continue;
        }
        included.add(`issue:${id}`);
      }
      relations.push({ from: `#CT-${id}`, relation: "reported_again_after_repair", to: `#CT-${fixed}` });
    }
  }

  const label = (id: string) => {
    if (id.startsWith("area:")) return id.slice(5);
    if (id.startsWith("issue:")) return `#CT-${id.slice(6)}`;
    if (id.startsWith("order:")) return `WO-${id.slice(6)}`;
    return orders.find((o) => o.assigneeKey === id)?.assigneeName ?? id;
  };
  for (const id of [...included].sort()) {
    for (const next of adj.get(id) ?? []) {
      if (!included.has(next) || layerOf(next) !== layerOf(id) + 1) continue;
      const relation: SubgraphRelation = layerOf(id) === 0 ? "in_area" : layerOf(id) === 1 ? "has_work_order" : "assigned_to";
      // Read naturally: "#CT-3 in_area Lalmatia", "#CT-3 has_work_order WO-5", "WO-5 assigned_to Rahim Builders".
      relations.push(relation === "in_area" ? { from: label(next), relation, to: label(id) } : { from: label(id), relation, to: label(next) });
    }
  }
  relations.sort((a, b) => a.relation.localeCompare(b.relation) || a.from.localeCompare(b.from, undefined, { numeric: true }) || a.to.localeCompare(b.to, undefined, { numeric: true }));

  const ids = (prefix: string) => [...included].filter((id) => id.startsWith(prefix));
  const num = (id: string) => Number(id.slice(id.indexOf(":") + 1));
  const flagCount = new Map<string, number>();
  for (const f of flags) flagCount.set(f.assigneeKey, (flagCount.get(f.assigneeKey) ?? 0) + 1);

  return {
    matched,
    areas: ids("area:")
      .map((id) => ({ name: id.slice(5) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    issues: ids("issue:")
      .map(num)
      .sort((a, b) => a - b)
      .map((id) => {
        const i = issueById.get(id)!;
        return { issue_id: i.id, type: i.issueType, status: i.status, road: i.roadName, area: areaOf(i) };
      }),
    work_orders: ids("order:")
      .map(num)
      .sort((a, b) => a - b)
      .map((id) => {
        const o = orderById.get(id)!;
        return {
          work_order_id: o.id,
          issue_id: o.issueId,
          assignee: o.assigneeName,
          status: o.status,
          payment_status: o.paymentStatus,
          deadline: o.deadline,
          repair_approved: o.approvedAt !== null,
        };
      }),
    assignees: [...included]
      .filter((id) => layerOf(id) === 3)
      .sort()
      .map((key) => ({
        name: label(key),
        kind: key.startsWith("ngo:") ? ("ngo" as const) : ("contractor" as const),
        jobs: orders.filter((o) => o.assigneeKey === key).length,
        open_flags: flagCount.get(key) ?? 0,
      })),
    relations,
    flags: touched.map((f) => ({
      kind: f.kind,
      assignee: f.assigneeName,
      issue_ids: f.issueIds,
      work_order_ids: f.workOrderIds,
      evidence: Object.fromEntries(Object.entries(f.evidence).filter(([k]) => EVIDENCE_KEYS.has(k))),
    })),
    truncated,
  };
}
