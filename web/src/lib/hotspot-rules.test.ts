import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HOTSPOT_MIN_DRAW_RADIUS_M,
  HOTSPOT_MIN_REPORTS,
  HOTSPOT_RADIUS_M,
  heatWeight,
  hotspotDrawRadius,
  hotspotState,
  parseHotspotRow,
  rankHotspots,
} from "./hotspot-rules";

// Shape returned by report_hotspots(): the live record for issue #16 (3 reports, Lalmatia).
const row = {
  hotspot_id: 1,
  lat: 23.75409,
  lng: 90.37135,
  extent_m: 0,
  report_count: 3,
  issue_count: 1,
  open_issue_count: 1,
  max_open_severity: 9,
  issue_ids: [16],
  top_issue_type: "pothole",
  area_en: "Lalmatia",
  area_bn: "লালমাটিয়া",
  first_report_at: "2026-10-26T15:23:39.540448+00:00",
  last_report_at: "2026-11-20T13:44:37.18076+00:00",
};

test("the hotspot rule is wider than a duplicate and needs several reports", () => {
  assert.equal(HOTSPOT_RADIUS_M, 100);
  assert.equal(HOTSPOT_MIN_REPORTS, 3);
});

test("parseHotspotRow maps a database row to camelCase", () => {
  const h = parseHotspotRow(row);
  assert.ok(h);
  assert.equal(h.reportCount, 3);
  assert.equal(h.openIssueCount, 1);
  assert.equal(h.maxOpenSeverity, 9);
  assert.deepEqual(h.issueIds, [16]);
  assert.equal(h.topIssueType, "pothole");
  assert.equal(h.areaBn, "লালমাটিয়া");
});

test("parseHotspotRow accepts bigint counts sent as strings", () => {
  const h = parseHotspotRow({ ...row, report_count: "4", issue_count: "2", open_issue_count: "0", issue_ids: ["16", "17"] });
  assert.ok(h);
  assert.equal(h.reportCount, 4);
  assert.deepEqual(h.issueIds, [16, 17]);
  // No open issues: the open-severity figure is dropped even if one came back.
  assert.equal(h.maxOpenSeverity, null);
});

test("parseHotspotRow rejects malformed rows and rows below the report threshold", () => {
  assert.equal(parseHotspotRow(null), null);
  assert.equal(parseHotspotRow({ ...row, lat: 123 }), null);
  assert.equal(parseHotspotRow({ ...row, report_count: HOTSPOT_MIN_REPORTS - 1 }), null);
  assert.equal(parseHotspotRow({ ...row, issue_ids: [] }), null);
  assert.equal(parseHotspotRow({ ...row, max_open_severity: 11 }), null);
});

test("parseHotspotRow maps an unknown issue type to other", () => {
  assert.equal(parseHotspotRow({ ...row, top_issue_type: "sinkhole" })?.topIssueType, "other");
});

test("hotspotState separates open from resolved hotspots", () => {
  assert.equal(hotspotState({ openIssueCount: 2 }), "open");
  assert.equal(hotspotState({ openIssueCount: 0 }), "resolved");
});

test("rankHotspots puts open first, then severity, reports and recency, without mutating", () => {
  const base = { openIssueCount: 1, maxOpenSeverity: 5, reportCount: 3, lastReportAt: "2026-11-01" };
  const input = [
    { name: "resolved", ...base, openIssueCount: 0, maxOpenSeverity: null, reportCount: 9 },
    { name: "older", ...base },
    { name: "severe", ...base, maxOpenSeverity: 9 },
    { name: "busy", ...base, reportCount: 6 },
    { name: "newer", ...base, lastReportAt: "2026-11-20" },
  ];
  const ranked = rankHotspots(input).map((h) => h.name);
  assert.deepEqual(ranked, ["severe", "busy", "newer", "older", "resolved"]);
  assert.equal(input[0].name, "resolved");
});

test("hotspotDrawRadius covers every report and has a visible minimum", () => {
  assert.equal(hotspotDrawRadius({ extentM: 0 }), HOTSPOT_MIN_DRAW_RADIUS_M);
  assert.equal(hotspotDrawRadius({ extentM: 80.2 }), 106);
});

test("heatWeight scales with severity and repeat reports, capped at 1", () => {
  assert.equal(heatWeight(10, 1), 0.5);
  assert.equal(heatWeight(10, 2), 0.75);
  assert.equal(heatWeight(10, 3), 1);
  assert.equal(heatWeight(10, 40), 1);
  assert.equal(heatWeight(9, 3), 0.9);
  assert.equal(heatWeight(4, 1), 0.2);
  // Out-of-range input is clamped, never negative or above 1.
  assert.equal(heatWeight(0, 0), 0.05);
  assert.equal(heatWeight(15, 3), 1);
});
