import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accountabilityFlags,
  accountabilityGraph,
  MIN_JOBS_FOR_RATE_FLAGS,
  REPEAT_WINDOW_DAYS,
  sameStretch,
  type AccIssue,
  type AccOrder,
  type AccProof,
} from "./accountability-rules";

// Rule tests on hand-built records (test fixtures only; nothing here is shown in the app).
const NOW = Date.parse("2026-12-10T00:00:00Z");
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const metresNorth = (lat: number, m: number) => lat + m / 111_195;

const issue = (id: number, over: Partial<AccIssue> = {}): AccIssue => ({
  id, issueType: "pothole", status: "assigned", roadName: "Road 16", areaEn: "Lalmatia", areaBn: "লালমাটিয়া",
  lat: 23.75409, lng: 90.37135, createdAt: day(100), ...over,
});
const order = (id: number, issueId: number, over: Partial<AccOrder> = {}): AccOrder => ({
  id, issueId, assigneeKey: "contractor:1", assigneeName: "Contractor One", status: "approved", deadline: day(80),
  approvedAt: day(85), paymentStatus: "eligible", paymentReleasedAt: null, agreedCost: 25000, ...over,
});
const none = { proofs: [] as AccProof[], disputes: [] };

test("sameStretch: within 25 m anywhere, or within 100 m on the same named road", () => {
  const a = issue(1);
  assert.equal(sameStretch(a, issue(2, { lat: metresNorth(a.lat, 20), roadName: "Other road" })), true);
  assert.equal(sameStretch(a, issue(2, { lat: metresNorth(a.lat, 80) })), true);
  assert.equal(sameStretch(a, issue(2, { lat: metresNorth(a.lat, 80), roadName: "Satmasjid Road" })), false);
  assert.equal(sameStretch(a, issue(2, { lat: metresNorth(a.lat, 150) })), false);
});

test("repeat failure: a new report on the same stretch within 90 days of an approved repair", () => {
  const fixed = issue(1, { status: "fixed" });
  const again = issue(2, { lat: metresNorth(fixed.lat, 40), createdAt: day(70) });
  const flags = accountabilityFlags({ issues: [fixed, again], orders: [order(10, 1)], ...none }, NOW);
  assert.equal(flags.length, 1);
  assert.deepEqual({ kind: flags[0].kind, issues: flags[0].issueIds, orders: flags[0].workOrderIds }, { kind: "repeat_failure", issues: [1, 2], orders: [10] });
  assert.equal(flags[0].evidence.days_after_repair, 15);

  // Not flagged: too late, too far, before the repair, or no approved repair at all.
  const late = issue(2, { lat: metresNorth(fixed.lat, 40), createdAt: new Date(Date.parse(day(85)) + (REPEAT_WINDOW_DAYS + 1) * 86_400_000).toISOString() });
  assert.equal(accountabilityFlags({ issues: [fixed, late], orders: [order(10, 1)], ...none }, NOW + 30 * 86_400_000).length, 0);
  const far = issue(2, { lat: metresNorth(fixed.lat, 300), createdAt: day(70) });
  assert.equal(accountabilityFlags({ issues: [fixed, far], orders: [order(10, 1)], ...none }, NOW).length, 0);
  const before = issue(2, { lat: metresNorth(fixed.lat, 40), createdAt: day(90) });
  assert.equal(accountabilityFlags({ issues: [fixed, before], orders: [order(10, 1)], ...none }, NOW).length, 0);
  assert.equal(accountabilityFlags({ issues: [fixed, again], orders: [order(10, 1, { approvedAt: null, status: "submitted" })], ...none }, NOW).length, 0);
});

test("high rejection: twice the area average, only with enough jobs", () => {
  const issues = Array.from({ length: 12 }, (_, i) => issue(i + 1, { lat: metresNorth(23.75409, i * 500) }));
  const orders = [
    ...Array.from({ length: 6 }, (_, i) => order(100 + i, i + 1, { assigneeKey: "contractor:1", approvedAt: null, status: "rejected" })),
    ...Array.from({ length: 6 }, (_, i) => order(200 + i, i + 7, { assigneeKey: "contractor:2", assigneeName: "Contractor Two", approvedAt: null })),
  ];
  // Contractor 1: 4 of 6 jobs rejected; contractor 2: none. Average 4/12 = 33%; contractor 1 is 67%.
  const proofs: AccProof[] = orders.map((o) => ({ workOrderId: o.id, decision: o.assigneeKey === "contractor:1" && o.id < 104 ? "rejected" : "approved", createdAt: day(50) }));
  const flags = accountabilityFlags({ issues, orders, proofs, disputes: [] }, NOW).filter((f) => f.kind === "high_rejection");
  assert.equal(flags.length, 1);
  assert.equal(flags[0].assigneeKey, "contractor:1");
  assert.deepEqual(flags[0].evidence, { rejection_pct: 67, area_average_pct: 33, jobs: 6 });

  const few = proofs.filter((p) => p.workOrderId < 100 + MIN_JOBS_FOR_RATE_FLAGS - 1 || p.workOrderId >= 200);
  assert.equal(accountabilityFlags({ issues, orders, proofs: few, disputes: [] }, NOW).filter((f) => f.kind === "high_rejection").length, 0);
});

test("paid, then disputed: only a dispute after the payment was released", () => {
  const o = order(10, 1, { paymentStatus: "released", paymentReleasedAt: day(20) });
  const after = accountabilityFlags({ issues: [issue(1)], orders: [o], proofs: [], disputes: [{ issueId: 1, workOrderId: 10, createdAt: day(10) }] }, NOW);
  assert.deepEqual(after.map((f) => [f.kind, f.evidence]), [["paid_then_disputed", { disputes: 1, amount_bdt: 25000 }]]);
  const before = accountabilityFlags({ issues: [issue(1)], orders: [o], proofs: [], disputes: [{ issueId: 1, workOrderId: 10, createdAt: day(30) }] }, NOW);
  assert.equal(before.length, 0);
});

test("often late: 30% or more of 5+ due jobs late; open jobs count once their deadline passed", () => {
  const issues = Array.from({ length: 5 }, (_, i) => issue(i + 1, { lat: metresNorth(23.75409, i * 500) }));
  const onTime = (id: number, i: number) => order(id, i, { deadline: day(10), approvedAt: day(12) });
  const lateDone = order(13, 3, { deadline: day(10), approvedAt: day(5) });
  const stillOpen = order(14, 4, { deadline: day(2), approvedAt: null, status: "open" });
  const orders = [onTime(11, 1), onTime(12, 2), lateDone, stillOpen, onTime(15, 5)];
  const flags = accountabilityFlags({ issues, orders, ...none }, NOW).filter((f) => f.kind === "often_late");
  assert.deepEqual(flags.map((f) => f.evidence), [{ late_pct: 40, late: 2, due: 5 }]);
  assert.deepEqual(flags[0].workOrderIds, [13, 14]);
  assert.equal(accountabilityFlags({ issues, orders: orders.slice(0, 4), ...none }, NOW).filter((f) => f.kind === "often_late").length, 0);
});

test("graph links area → issue → work order → contractor and marks flagged parts", () => {
  const fixed = issue(1, { status: "fixed" });
  const again = issue(2, { lat: metresNorth(fixed.lat, 40), createdAt: day(70) });
  const orders = [order(10, 1)];
  const flags = accountabilityFlags({ issues: [fixed, again], orders, ...none }, NOW);
  const g = accountabilityGraph({ issues: [fixed, again], orders }, flags, (i) => i.areaEn);
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ["area:Lalmatia", "contractor:1", "issue:1", "order:10"]);
  assert.equal(g.nodes.find((n) => n.id === "contractor:1")?.flagged, true);
  assert.deepEqual(g.edges.map((e) => `${e.from}>${e.to}`), ["area:Lalmatia>issue:1", "issue:1>order:10", "order:10>contractor:1"]);
});
