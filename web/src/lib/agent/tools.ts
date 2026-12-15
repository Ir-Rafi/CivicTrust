import "server-only";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { accountabilityFlags } from "@/lib/accountability-rules";
import { loadAccountabilityData } from "@/lib/accountability";
import { accountabilitySubgraph } from "@/lib/accountability-subgraph";
import { listOverdueOrders } from "@/lib/automation/overdue-check";
import { inputs, McpToolError, outputs, type ToolName } from "@/lib/mcp/contracts";
import { civicTrustServices } from "@/lib/mcp/services";
import { hoursLate } from "@/lib/overdue";

// The assistant's tools are the MCP server's read-only tools, with the same input checks and the
// same output schemas (which drop coordinates, photos and identities), plus two officer-only tools:
// overdue repairs and the accountability graph (Graph RAG). None of them can change anything.

const descriptions: Record<ToolName, string> = {
  list_issues: "List pilot issues ranked by severity, with optional area, status, type and minimum severity filters. Area Dhanmondi means the whole pilot area: every issue returned for it is in Dhanmondi, although its area name is a smaller neighbourhood. Several issues can share the highest severity: for the most serious issue, keep limit at 10 or more and name every issue tied at the top. Returns IDs, type, status, severity, road and area names.",
  get_issue_timeline: "Public events for one issue (reported, assigned, fixed, overdue, disputed, confirmed) with event IDs and dates.",
  search_repair_policy: "Search the team's pilot repair policy (not an official city regulation). Returns cited policy sections and the deadline hours for each severity band.",
  get_contractor_scorecards: "Contractor counts: assigned, approved, rejected, disputed, on time, and on-time rate. Null rate means no eligible sample.",
  get_impact_summary: "All-time prototype KPIs with sample sizes and limitations (includes demo and test activity).",
  verify_audit_chain: "Check the hash chain of recorded audit entries: valid, broken or empty.",
};

// For Groq's "openai/…" models Mastra marks every field required (unused ones as null), and the
// model sometimes leaves one out, which Groq rejects (askCivicTrust then asks again). The
// assistant shows top results and doesn't page, so dropping `offset` leaves fewer fields to miss;
// parsing with the full MCP schema in execute fills it back in as 0.
const agentInputs: { [K in ToolName]: z.ZodType } = {
  ...inputs,
  list_issues: inputs.list_issues.omit({ offset: true }),
  get_contractor_scorecards: inputs.get_contractor_scorecards.omit({ offset: true }),
};

function mcpTool(name: ToolName) {
  return createTool({
    id: name,
    description: descriptions[name],
    inputSchema: agentInputs[name],
    outputSchema: outputs[name],
    execute: async (args) => {
      try {
        // Parse at both edges, as the MCP server does: defaults in, privacy allowlist out.
        const invoke = civicTrustServices[name] as (a: unknown) => Promise<unknown>;
        return outputs[name].parse(await invoke(inputs[name].parse(args)));
      } catch (e) {
        // Database text can hold private details; the model only gets messages written for it.
        if (e instanceof McpToolError) throw e;
        console.error(`Assistant tool failed: ${name}`);
        throw new Error("The tool could not complete this request; no result should be inferred.");
      }
    },
  });
}

const overdueOutput = z.object({
  total: z.number().int().nonnegative(),
  repairs: z.array(
    z.object({
      work_order_id: z.number().int(),
      issue_id: z.number().int(),
      assignee_type: z.string(),
      status: z.string(),
      deadline: z.string(),
      hours_late: z.number().int().nonnegative(),
    }),
  ),
});

const listOverdueRepairs = createTool({
  id: "list_overdue_repairs",
  description: "Work orders past their repair deadline without an approved repair, most overdue first, with hours late. Use get_issue_timeline or list_issues for details of an issue.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(25).default(10) }).strict(),
  outputSchema: overdueOutput,
  execute: async ({ limit }) => {
    const now = Date.now();
    const rows = await listOverdueOrders(now);
    return overdueOutput.parse({
      total: rows.length,
      repairs: rows.slice(0, limit).map((o) => ({
        work_order_id: o.id,
        issue_id: o.issue_id,
        assignee_type: o.assignee_type,
        status: o.status,
        deadline: o.deadline,
        hours_late: hoursLate(o.deadline, now),
      })),
    });
  },
});

// Graph RAG: the part of the accountability graph (area → issue → work order → contractor/NGO,
// with review flags) that a question is about. See src/lib/accountability-subgraph.ts.
const optionalText = z.string().trim().min(2).max(80).nullish();
const graphInput = z
  .object({
    issue_id: z.number().int().positive().nullish(),
    work_order_id: z.number().int().positive().nullish(),
    contractor_or_ngo: optionalText,
    area: optionalText,
    road: optionalText,
    flagged_only: z.boolean().nullish(),
  })
  .strict();

const graphOutput = z.object({
  matched: z.object({ issues: z.number().int(), work_orders: z.number().int(), assignees: z.number().int(), areas: z.number().int() }),
  areas: z.array(z.object({ name: z.string() })),
  issues: z.array(z.object({ issue_id: z.number().int(), type: z.string(), status: z.string(), road: z.string().nullable(), area: z.string().nullable() })),
  work_orders: z.array(
    z.object({
      work_order_id: z.number().int(),
      issue_id: z.number().int(),
      assignee: z.string(),
      status: z.string(),
      payment_status: z.string(),
      deadline: z.string(),
      repair_approved: z.boolean(),
    }),
  ),
  assignees: z.array(z.object({ name: z.string(), kind: z.enum(["contractor", "ngo"]), jobs: z.number().int(), open_flags: z.number().int() })),
  relations: z.array(
    z.object({ from: z.string(), relation: z.enum(["in_area", "has_work_order", "assigned_to", "reported_again_after_repair"]), to: z.string() }),
  ),
  flags: z.array(
    z.object({
      kind: z.enum(["repeat_failure", "high_rejection", "paid_then_disputed", "often_late"]),
      assignee: z.string(),
      issue_ids: z.array(z.number().int()),
      work_order_ids: z.array(z.number().int()),
      evidence: z.record(z.string(), z.union([z.number(), z.string()])),
    }),
  ),
  truncated: z.boolean(),
});

const getAccountabilityGraph = createTool({
  id: "get_accountability_graph",
  description:
    "Accountability graph (Graph RAG): how areas, issues, work orders with payment status, and contractors/NGOs connect, with review flags " +
    "(repeat_failure: reported again near an approved repair within 90 days; high_rejection; paid_then_disputed; often_late). " +
    "Filters: issue_id, work_order_id, contractor_or_ngo (part of the name), area (a neighbourhood such as Lalmatia, in English or Bangla; Dhanmondi means the whole pilot area), road, or flagged_only. " +
    "Leave every filter empty for the whole graph, e.g. for questions about all contractors. " +
    "Use it for questions about who did which jobs, where, whether they were paid, repeat failures and flags. Flags prompt a review; they are not accusations.",
  inputSchema: graphInput,
  outputSchema: graphOutput,
  execute: async (args) => {
    const q = graphInput.parse(args);
    try {
      const data = await loadAccountabilityData();
      return graphOutput.parse(
        accountabilitySubgraph(data, accountabilityFlags(data, Date.now()), {
          issueId: q.issue_id ?? undefined,
          workOrderId: q.work_order_id ?? undefined,
          assignee: q.contractor_or_ngo ?? undefined,
          area: q.area ?? undefined,
          road: q.road ?? undefined,
          flaggedOnly: q.flagged_only ?? undefined,
        }),
      );
    } catch {
      // Database text can hold private details; the model only gets messages written for it.
      console.error("Assistant tool failed: get_accountability_graph");
      throw new Error("The tool could not complete this request; no result should be inferred.");
    }
  },
});

export const assistantTools = {
  list_issues: mcpTool("list_issues"),
  get_issue_timeline: mcpTool("get_issue_timeline"),
  search_repair_policy: mcpTool("search_repair_policy"),
  get_contractor_scorecards: mcpTool("get_contractor_scorecards"),
  get_impact_summary: mcpTool("get_impact_summary"),
  verify_audit_chain: mcpTool("verify_audit_chain"),
  list_overdue_repairs: listOverdueRepairs,
  get_accountability_graph: getAccountabilityGraph,
};
