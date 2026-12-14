import "server-only";
import { cacheLife } from "next/cache";
import { db } from "@/lib/supabase/server";
import { toWorkflowExample, type WorkflowExample, type WorkflowExampleRow } from "@/lib/workflow-example-rules";

// The labelled examples, read from their own tables. Never joined to live records, so they can
// not change live figures, payments, ratings or the audit log.

const COLUMNS =
  "commons_id, issue_type, stage, crew, title_en, title_bn, detail_en, detail_bn, place_en, place_bn, days_to_assign, days_to_fix, deadline_days, sample_stars, shows_before_after, " +
  "photo:example_photos!workflow_examples_photo_fk(commons_id, author, licence, licence_url, width, height, ext), " +
  "after:example_photos!workflow_examples_after_commons_id_fkey(commons_id, author, licence, licence_url, width, height, ext)";

export async function listWorkflowExamples(): Promise<WorkflowExample[]> {
  "use cache";
  cacheLife("hours");
  const { data, error } = await db().from("workflow_examples").select(COLUMNS).order("position", { ascending: true, nullsFirst: false });
  if (error) throw new Error("Cannot load workflow examples");
  return ((data ?? []) as unknown as WorkflowExampleRow[]).flatMap((row) => {
    const example = toWorkflowExample(row);
    return example ? [example] : [];
  });
}

/** The examples, or none when they cannot be read: a section then shows only live data. */
export async function workflowExamplesOrNone(): Promise<WorkflowExample[]> {
  return listWorkflowExamples().catch(() => []);
}
