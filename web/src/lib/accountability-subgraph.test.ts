import assert from "node:assert/strict";
import { test } from "node:test";
import type { AccFlag, AccIssue, AccOrder } from "./accountability-rules";
import { accountabilitySubgraph } from "./accountability-subgraph";

const issue = (id: number, areaEn: string | null, roadName: string | null, areaBn: string | null = null): AccIssue => ({
  id,
  issueType: "pothole",
  status: "fixed",
  roadName,
  areaEn,
  areaBn,
  lat: 23.75,
  lng: 90.37,
  createdAt: "2026-11-01T00:00:00Z",
});
const order = (id: number, issueId: number, assigneeKey: string, assigneeName: string, extra: Partial<AccOrder> = {}): AccOrder => ({
  id,
  issueId,
  assigneeKey,
  assigneeName,
  status: "approved",
  deadline: "2026-11-10T00:00:00Z",
  approvedAt: null,
  paymentStatus: "withheld",
  paymentReleasedAt: null,
  agreedCost: 50000,
  ...extra,
});

// Lalmatia: #1 (Road 5, fixed by Rahim) and #2 (Delta). #3 reported again near #1 (no work order).
// Kalabagan: #4 (Rahim). WO-13 is a cancelled Rahim job on #2.
const data = {
  issues: [issue(1, "Lalmatia", "Road 5", "লালমাটিয়া"), issue(2, "Lalmatia", "Road 7", "লালমাটিয়া"), issue(3, "Lalmatia", "Road 5"), issue(4, "Kalabagan", null)],
  orders: [
    order(10, 1, "contractor:1", "Rahim Builders", { approvedAt: "2026-11-05T00:00:00Z", paymentStatus: "released" }),
    order(11, 2, "contractor:2", "Delta Works", { status: "open" }),
    order(12, 4, "contractor:1", "Rahim Builders"),
    order(13, 2, "contractor:1", "Rahim Builders", { status: "cancelled" }),
  ],
};
const flags: AccFlag[] = [
  { kind: "repeat_failure", assigneeKey: "contractor:1", assigneeName: "Rahim Builders", issueIds: [1, 3], workOrderIds: [10], evidence: { new_reports: 1, days_after_repair: 12, distance_m: 40 } },
  { kind: "paid_then_disputed", assigneeKey: "contractor:1", assigneeName: "Rahim Builders", issueIds: [1], workOrderIds: [10], evidence: { disputes: 1, amount_bdt: 50000 } },
];
const ids = (g: ReturnType<typeof accountabilitySubgraph>) => ({
  issues: g.issues.map((i) => i.issue_id),
  orders: g.work_orders.map((o) => o.work_order_id),
  assignees: g.assignees.map((a) => a.name),
  areas: g.areas.map((a) => a.name),
});

test("from an issue: its area, work order, contractor and repeat report, without turning back", () => {
  const g = accountabilitySubgraph(data, flags, { issueId: 1 });
  // Not #2 (same area) or WO-12 (the contractor's other job): those would turn back.
  assert.deepEqual(ids(g), { issues: [1, 3], orders: [10], assignees: ["Rahim Builders"], areas: ["Lalmatia"] });
  assert.deepEqual(g.matched, { issues: 1, work_orders: 0, assignees: 0, areas: 0 });
  assert.deepEqual(
    g.relations.map((r) => `${r.from} ${r.relation} ${r.to}`),
    ["WO-10 assigned_to Rahim Builders", "#CT-1 has_work_order WO-10", "#CT-1 in_area Lalmatia", "#CT-3 reported_again_after_repair #CT-1"],
  );
  assert.deepEqual(g.work_orders[0], {
    work_order_id: 10,
    issue_id: 1,
    assignee: "Rahim Builders",
    status: "approved",
    payment_status: "released",
    deadline: "2026-11-10T00:00:00Z",
    repair_approved: true,
  });
  assert.equal(g.truncated, false);
});

test("from a contractor name: all its live jobs, their issues and areas", () => {
  const g = accountabilitySubgraph(data, flags, { assignee: "rahim" });
  assert.deepEqual(ids(g), { issues: [1, 3, 4], orders: [10, 12], assignees: ["Rahim Builders"], areas: ["Kalabagan", "Lalmatia"] });
  assert.deepEqual(g.assignees, [{ name: "Rahim Builders", kind: "contractor", jobs: 2, open_flags: 2 }]);
  assert.deepEqual(g.flags.map((f) => f.kind), ["repeat_failure", "paid_then_disputed"]);
});

test("from an area (English or Bangla): its issues, jobs and who did them", () => {
  const expected = { issues: [1, 2, 3], orders: [10, 11], assignees: ["Rahim Builders", "Delta Works"], areas: ["Lalmatia"] };
  assert.deepEqual(ids(accountabilitySubgraph(data, flags, { area: "LALMATIA" })), expected);
  assert.deepEqual(ids(accountabilitySubgraph(data, flags, { area: "লালমাটিয়া" })), expected);
});

test("from a work order, a road, or the flagged parts", () => {
  assert.deepEqual(ids(accountabilitySubgraph(data, flags, { workOrderId: 11 })), { issues: [2], orders: [11], assignees: ["Delta Works"], areas: ["Lalmatia"] });
  assert.deepEqual(ids(accountabilitySubgraph(data, flags, { road: "road 5" })).orders, [10]);
  const flagged = accountabilitySubgraph(data, flags, { flaggedOnly: true });
  assert.ok(flagged.assignees.some((a) => a.name === "Rahim Builders"));
  assert.ok(!flagged.assignees.some((a) => a.name === "Delta Works"));
});

test("no filter returns the whole live graph", () => {
  const g = accountabilitySubgraph(data, flags, {});
  assert.deepEqual(ids(g), { issues: [1, 2, 3, 4], orders: [10, 11, 12], assignees: ["Rahim Builders", "Delta Works"], areas: ["Kalabagan", "Lalmatia"] });
  assert.deepEqual(g.matched, { issues: 0, work_orders: 0, assignees: 2, areas: 0 });
  // Blank text filters count as no filter.
  assert.deepEqual(ids(accountabilitySubgraph(data, flags, { area: "  " })), ids(g));
});

test("cancelled jobs and unknown filters are left out", () => {
  assert.ok(!accountabilitySubgraph(data, flags, { assignee: "rahim" }).work_orders.some((o) => o.work_order_id === 13));
  const none = accountabilitySubgraph(data, flags, { issueId: 999, assignee: "nobody", area: "Mirpur" });
  assert.deepEqual(ids(none), { issues: [], orders: [], assignees: [], areas: [] });
  assert.deepEqual(none.matched, { issues: 0, work_orders: 0, assignees: 0, areas: 0 });
  assert.deepEqual(none.relations, []);
});

test("no coordinates or costs leave the module", () => {
  const json = JSON.stringify(accountabilitySubgraph(data, flags, { assignee: "rahim" }));
  for (const key of ['"lat"', '"lng"', "agreedCost", "amount_bdt", "50000", "paymentReleasedAt", "23.75", "90.37"]) assert.ok(!json.includes(key), key);
  assert.ok(json.includes('"disputes":1'));
});

test("the node limit truncates and says so", () => {
  const g = accountabilitySubgraph(data, flags, { area: "Lalmatia" }, 3);
  assert.equal(g.truncated, true);
  assert.ok(g.areas.length + g.issues.length + g.work_orders.length + g.assignees.length <= 3);
});

test("Dhanmondi finds the work inside the pilot bounds, under its smaller areas, and nothing outside", () => {
  const outside = { ...issue(5, "Nimsar", null), lat: 23.48, lng: 91.12 };
  const wider = { issues: [...data.issues, outside], orders: [...data.orders, order(14, 5, "contractor:3", "Outside Works")] };
  for (const area of ["Dhanmondi", "ধানমন্ডি"]) {
    const g = accountabilitySubgraph(wider, [], { area });
    assert.deepEqual(ids(g), { issues: [1, 2, 4], orders: [10, 11, 12], assignees: ["Rahim Builders", "Delta Works"], areas: ["Kalabagan", "Lalmatia"] });
  }
});
