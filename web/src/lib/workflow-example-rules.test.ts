import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exampleScorecards,
  examplesToShow,
  galleryExamples,
  interleaveByType,
  toWorkflowExample,
  type WorkflowExample,
  type WorkflowExampleRow,
} from "./workflow-example-rules";

const photo = { commons_id: 11, author: "A. Photographer", licence: null, licence_url: null, width: 960, height: 720, ext: "jpg" };

function row(overrides: Partial<WorkflowExampleRow> = {}): WorkflowExampleRow {
  return {
    commons_id: 11, issue_type: "pothole", stage: "reported", crew: null,
    title_en: "t", title_bn: "ত", detail_en: "d", detail_bn: "দ", place_en: null, place_bn: null,
    days_to_assign: null, days_to_fix: null, deadline_days: null, sample_stars: null,
    shows_before_after: false, photo, after: null, ...overrides,
  };
}

function example(overrides: Partial<WorkflowExampleRow>): WorkflowExample {
  const value = toWorkflowExample(row(overrides));
  assert.ok(value);
  return value;
}

test("rows become examples with a bundled photo and a Commons source link", () => {
  const value = example({ commons_id: 42, photo: { ...photo, commons_id: 42, ext: "png" } });
  assert.equal(value.photo.src, "/examples/workflow/42.png");
  assert.equal(value.photo.sourceUrl, "https://commons.wikimedia.org/?curid=42");
  assert.equal(value.place, null);
});

test("incomplete or unknown rows are left out instead of being shown wrong", () => {
  assert.equal(toWorkflowExample(row({ photo: null })), null);
  assert.equal(toWorkflowExample(row({ issue_type: "parking" })), null);
  assert.equal(toWorkflowExample(row({ stage: "paid" })), null);
  assert.equal(toWorkflowExample(row({ crew: "unknown_crew", stage: "assigned" }))?.crew, null);
});

test("examples only fill the gap up to the target and vanish as live rows arrive", () => {
  assert.equal(examplesToShow(0, 6), 6);
  assert.equal(examplesToShow(4, 6), 2);
  assert.equal(examplesToShow(9, 6), 0);
  assert.equal(examplesToShow(-3, 6), 6);
});

test("interleaving keeps every problem type near the top", () => {
  const list = [
    example({ commons_id: 1, issue_type: "pothole" }), example({ commons_id: 2, issue_type: "pothole" }),
    example({ commons_id: 3, issue_type: "garbage" }), example({ commons_id: 4, issue_type: "waterlogging" }),
  ];
  assert.deepEqual(interleaveByType(list).map((e) => e.id), [1, 3, 4, 2]);
  assert.equal(interleaveByType([]).length, 0);
});

test("only real before/after views go to the gallery", () => {
  const pair = example({ commons_id: 5, after: { ...photo, commons_id: 6 } });
  const combined = example({ commons_id: 7, shows_before_after: true });
  const single = example({ commons_id: 8 });
  assert.deepEqual(galleryExamples([pair, combined, single]).map((e) => e.id), [5, 7]);
});

test("crew scorecards are worked out from the examples with the rating formula", () => {
  const cards = exampleScorecards([
    example({ commons_id: 1, crew: "road", stage: "confirmed", days_to_fix: 2, deadline_days: 3, sample_stars: [5, 4] }),
    example({ commons_id: 2, crew: "road", stage: "confirmed", days_to_fix: 9, deadline_days: 7, sample_stars: [3] }),
    example({ commons_id: 3, crew: "road", stage: "assigned", deadline_days: 7 }),
    example({ commons_id: 4, crew: "drain", stage: "disputed", days_to_fix: 6, deadline_days: 5 }),
  ]);
  const road = cards.find((c) => c.crew === "road")!;
  assert.equal(road.jobs, 3);
  assert.equal(road.approved, 2);
  assert.equal(road.onTimeRate, 50);
  assert.equal(road.rating.citizenCount, 3);
  assert.equal(road.rating.citizenAvg, 4);
  const drain = cards.find((c) => c.crew === "drain")!;
  assert.equal(drain.disputed, 1);
  assert.equal(drain.rating.score, null);
  assert.equal(cards.some((c) => c.crew === "waste"), false);
});
