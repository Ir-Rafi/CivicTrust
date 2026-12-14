import type { IssueType } from "@/lib/ai/schemas";
import { computeBayesianRating, type BayesianRatingResult } from "@/lib/rating-math";

// Labelled examples: real, credited photographs with illustrative scenarios, kept in their own
// tables (workflow_examples, example_photos) and never joined to live records. Pure rules only,
// so they can be unit tested; the database read is in workflow-examples.ts.

export const EXAMPLE_STAGES = ["reported", "assigned", "in_progress", "fixed", "confirmed", "disputed"] as const;
export type ExampleStage = (typeof EXAMPLE_STAGES)[number];
export const EXAMPLE_CREWS = ["road", "drain", "waste", "volunteer"] as const;
export type ExampleCrew = (typeof EXAMPLE_CREWS)[number];
const ISSUE_TYPES = ["pothole", "road_crack", "garbage", "open_drain", "waterlogging", "other"] as const;

/**
 * How many rows a public section shows before it stops adding examples. Examples fill the gap
 * between live rows and this number, so they disappear as real data arrives.
 */
export const EXAMPLE_TARGETS = { problems: 18, gallery: 6, scorecards: 6 } as const;

export type ExamplePhoto = {
  id: number;
  src: string;
  width: number;
  height: number;
  author: string;
  licence: string | null;
  licenceUrl: string | null;
  sourceUrl: string;
};

export type WorkflowExample = {
  id: number;
  issueType: IssueType;
  stage: ExampleStage;
  crew: ExampleCrew | null;
  title: { en: string; bn: string };
  detail: { en: string; bn: string };
  place: { en: string; bn: string } | null;
  daysToAssign: number | null;
  daysToFix: number | null;
  deadlineDays: number | null;
  stars: number[] | null;
  photo: ExamplePhoto;
  after: ExamplePhoto | null;
  showsBeforeAfter: boolean;
};

export type ExamplePhotoRow = { commons_id: number; author: string; licence: string | null; licence_url: string | null; width: number; height: number; ext: string };
export type WorkflowExampleRow = {
  commons_id: number;
  issue_type: string;
  stage: string;
  crew: string | null;
  title_en: string;
  title_bn: string;
  detail_en: string;
  detail_bn: string;
  place_en: string | null;
  place_bn: string | null;
  days_to_assign: number | null;
  days_to_fix: number | null;
  deadline_days: number | null;
  sample_stars: number[] | null;
  shows_before_after: boolean;
  photo: ExamplePhotoRow | null;
  after: ExamplePhotoRow | null;
};

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

/** A bundled, credited photo. Only files shipped in public/examples/workflow/, never a storage path. */
export function toExamplePhoto(row: ExamplePhotoRow | null): ExamplePhoto | null {
  if (!row || !Number.isSafeInteger(row.commons_id) || row.width <= 0 || row.height <= 0) return null;
  const ext = row.ext === "png" ? "png" : "jpg";
  return {
    id: row.commons_id,
    src: `/examples/workflow/${row.commons_id}.${ext}`,
    width: row.width,
    height: row.height,
    author: row.author,
    licence: row.licence,
    licenceUrl: row.licence_url,
    sourceUrl: `https://commons.wikimedia.org/?curid=${row.commons_id}`,
  };
}

/** One example, or null when the row is incomplete (it is then left out rather than shown wrong). */
export function toWorkflowExample(row: WorkflowExampleRow): WorkflowExample | null {
  const photo = toExamplePhoto(row.photo);
  if (!photo || !includes(ISSUE_TYPES, row.issue_type) || !includes(EXAMPLE_STAGES, row.stage)) return null;
  const crew = includes(EXAMPLE_CREWS, row.crew) ? row.crew : null;
  return {
    id: row.commons_id,
    issueType: row.issue_type,
    stage: row.stage,
    crew,
    title: { en: row.title_en, bn: row.title_bn },
    detail: { en: row.detail_en, bn: row.detail_bn },
    place: row.place_en ? { en: row.place_en, bn: row.place_bn ?? row.place_en } : null,
    daysToAssign: row.days_to_assign,
    daysToFix: row.days_to_fix,
    deadlineDays: row.deadline_days,
    stars: row.sample_stars?.length ? row.sample_stars : null,
    photo,
    after: toExamplePhoto(row.after),
    showsBeforeAfter: row.shows_before_after,
  };
}

/** How many examples a section adds next to `live` real rows. */
export function examplesToShow(live: number, target: number): number {
  return Math.max(0, Math.floor(target) - Math.max(0, Math.floor(live)));
}

/** Round-robin by problem type, keeping each type's own order, so a short list covers every type. */
export function interleaveByType(examples: WorkflowExample[]): WorkflowExample[] {
  const groups = new Map<IssueType, WorkflowExample[]>();
  for (const example of examples) {
    const group = groups.get(example.issueType) ?? [];
    group.push(example);
    groups.set(example.issueType, group);
  }
  const queues = [...groups.values()];
  const out: WorkflowExample[] = [];
  for (let round = 0; out.length < examples.length; round++) {
    for (const queue of queues) if (queue[round]) out.push(queue[round]);
  }
  return out;
}

/** Examples that show the same place before and after: a pair of photographs or one combined photograph. */
export function galleryExamples(examples: WorkflowExample[]): WorkflowExample[] {
  return examples.filter((example) => example.after !== null || example.showsBeforeAfter);
}

export type ExampleScorecard = {
  crew: ExampleCrew;
  jobs: number;
  approved: number;
  disputed: number;
  onTimeRate: number | null;
  rating: BayesianRatingResult;
};

/** Scorecards for the example crews, worked out from their examples with the live rating formula. */
export function exampleScorecards(examples: WorkflowExample[]): ExampleScorecard[] {
  return EXAMPLE_CREWS.flatMap((crew) => {
    const jobs = examples.filter((example) => example.crew === crew);
    if (!jobs.length) return [];
    const done = jobs.filter((job) => job.daysToFix !== null && job.deadlineDays !== null);
    const onTime = done.filter((job) => job.daysToFix! <= job.deadlineDays!).length;
    const stars = jobs.flatMap((job) => job.stars ?? []);
    return [{
      crew,
      jobs: jobs.length,
      approved: jobs.filter((job) => job.stage === "fixed" || job.stage === "confirmed").length,
      disputed: jobs.filter((job) => job.stage === "disputed").length,
      onTimeRate: done.length ? Math.round((onTime / done.length) * 1000) / 10 : null,
      rating: computeBayesianRating({
        aiScore: null,
        citizenAvg: stars.length ? stars.reduce((sum, n) => sum + n, 0) / stars.length : null,
        citizenCount: stars.length,
      }),
    }];
  });
}
