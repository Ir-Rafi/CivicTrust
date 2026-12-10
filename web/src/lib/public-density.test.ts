import assert from "node:assert/strict";
import { test } from "node:test";
import { DENSITY_CELL_DEG, densityCells } from "./public-density";

test("densityCells counts issues per ~450 m cell and never returns an issue's own position", () => {
  const issues = [
    { lat: 23.75409, lng: 90.37135, severity: 9, status: "assigned" },
    { lat: 23.7542, lng: 90.3712, severity: 6, status: "reported" },
    { lat: 23.74563, lng: 90.38526, severity: 5, status: "verified" },
    { lat: 23.7466, lng: 90.3741, severity: 7, status: "rejected" }, // not a civic problem: left out
  ];
  const cells = densityCells(issues);
  assert.equal(cells.length, 2);
  assert.deepEqual({ count: cells[0].count, max: cells[0].maxSeverity }, { count: 2, max: 9 });
  for (const c of cells) {
    // Cell centres sit on the grid, half a cell from its edges.
    assert.ok(Math.abs(((c.lat / DENSITY_CELL_DEG) % 1) - 0.5) < 1e-6);
    for (const i of issues) assert.ok(!(c.lat === i.lat && c.lng === i.lng));
  }
});
