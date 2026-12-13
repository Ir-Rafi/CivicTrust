import { test } from "node:test";
import assert from "node:assert/strict";
import {
  completionScore,
  partialAmount,
  phaseWindow,
  validatePhasePlan,
  type PhaseInput,
} from "./phase-rules";
import { applyQueueFilters } from "./officer-queue";

const now = Date.parse("2026-12-13T06:00:00Z");
const plan: PhaseInput[] = [
  {
    description: "Prepare the site",
    target: 25,
    dueAt: "2026-12-14T06:00:00Z",
    threshold: 1,
    unit: "day",
  },
  {
    description: "Complete the repair",
    target: 100,
    dueAt: "2026-12-20T06:00:00Z",
    threshold: 1,
    unit: "week",
  },
];
test("phase plans require increasing cumulative targets and dates, and 100% at the final deadline", () => {
  assert.doesNotThrow(() => validatePhasePlan(plan, plan[1].dueAt, 0, now));
  assert.throws(() =>
    validatePhasePlan(
      [{ ...plan[0], target: 100 }, plan[1]],
      plan[1].dueAt,
      0,
      now,
    ),
  );
  assert.throws(() =>
    validatePhasePlan(
      [{ ...plan[0], dueAt: plan[1].dueAt }, plan[1]],
      plan[1].dueAt,
      0,
      now,
    ),
  );
  assert.throws(() => validatePhasePlan(plan, plan[0].dueAt, 0, now));
  assert.throws(() => validatePhasePlan(plan, plan[1].dueAt, 40, now));
  assert.throws(() =>
    validatePhasePlan(
      [{ ...plan[0], threshold: -1 }, plan[1]],
      plan[1].dueAt,
      0,
      now,
    ),
  );
});
test("threshold windows use exact day, week and 30-day month durations", () => {
  assert.deepEqual(phaseWindow(plan[0]), {
    opens: now,
    cutoff: Date.parse("2026-12-15T06:00:00Z"),
  });
  assert.equal(
    phaseWindow({ ...plan[0], unit: "week" }).cutoff -
      Date.parse(plan[0].dueAt),
    7 * 86400000,
  );
  assert.equal(
    phaseWindow({ ...plan[0], unit: "month" }).cutoff -
      Date.parse(plan[0].dueAt),
    30 * 86400000,
  );
});
test("partial settlement and completion scores only credit the current contractor scope", () => {
  assert.equal(partialAmount(100000, 40), 40000);
  assert.equal(completionScore(40, 0), 40);
  assert.equal(partialAmount(60000, 70, 40), 30000);
  assert.equal(completionScore(70, 40), 50);
  assert.equal(partialAmount(60000, 40, 40), 0);
  assert.equal(completionScore(100, 40), 100);
  for (const invalid of [NaN, -1, 101])
    assert.throws(() => partialAmount(1000, invalid));
  assert.throws(() => partialAmount(1000, 40, 100));
});
test("unfinished work has highest priority without changing its original severity", () => {
  const items = [
    {
      id: 1,
      severity: 10,
      status: "verified",
      issue_type: "pothole" as const,
      area_en: null,
    },
    {
      id: 2,
      severity: 3,
      status: "assigned",
      issue_type: "pothole" as const,
      area_en: null,
    },
    {
      id: 3,
      severity: 8,
      status: "in_progress",
      issue_type: "pothole" as const,
      area_en: null,
    },
  ];
  const flags = new Map([
    [2, "unfinished" as const],
    [3, "phase_late" as const],
  ]);
  assert.deepEqual(
    applyQueueFilters(items, { filter: "open" }, flags).map((i) => i.id),
    [2, 3, 1],
  );
  assert.deepEqual(
    applyQueueFilters(items, { filter: "unfinished" }, flags).map((i) => i.id),
    [2],
  );
  assert.equal(items[1].severity, 3);
});
