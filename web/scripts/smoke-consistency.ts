/**
 * Read-only consistency check against the configured Supabase DB and Gemini vision API.
 * Writes nothing to the database or audit log.
 *
 *   pnpm smoke:consistency
 */
import assert from "node:assert/strict";
import { verifyRepairPhotos, type ImageInput } from "@/lib/ai/gemini";
import { toStrictJsonSchema } from "@/lib/ai/json-schema";
import { repairCheckSchema } from "@/lib/ai/schemas";
import { outputs } from "@/lib/mcp/contracts";
import { civicTrustServices } from "@/lib/mcp/services";
import {
  OFFLINE_QUEUE_TTL_MS,
  checkReportFreshness,
  isOfflineItemExpired,
} from "@/lib/offline-report-rules";
import { getIssueRatingSummary, getWorkOrderRatingSummary } from "@/lib/ratings";
import { db, PHOTO_BUCKET } from "@/lib/supabase/server";
import { listContractorScorecards, verifyAuditChain } from "@/lib/workflow";

type Status = "PASS" | "WARN" | "FAIL";
const results: { name: string; status: Status; detail: string }[] = [];

function record(name: string, status: Status, detail: string) {
  results.push({ name, status, detail });
  console.log(`[${status}] ${name}: ${detail}`);
}

async function checkColumnOrTable(label: string, probe: () => Promise<{ error: { message: string } | null }>) {
  const { error } = await probe();
  if (!error) {
    record(label, "PASS", "schema present");
    return true;
  }
  record(label, "WARN", `pending migration (${error.message})`);
  return false;
}

async function main() {
  // 1. Migration status probes (read-only)
  const hasWorkOrderAiCols = await checkColumnOrTable("Migration 20261128120000 (work_orders.ai_preliminary_rating)", async () =>
    db().from("work_orders").select("ai_preliminary_rating").limit(0),
  );
  const hasRatingsTable = await checkColumnOrTable("Migration 20261128120000 (contractor_ratings table)", async () =>
    db().from("contractor_ratings").select("id").limit(0),
  );
  await checkColumnOrTable("Migration 20261128140000 (reports.client_report_id, queued_at)", async () =>
    db().from("reports").select("client_report_id, queued_at").limit(0),
  );

  // 2. Audit chain integrity
  try {
    const chain = await verifyAuditChain();
    assert.equal(chain.first_broken_id, null, `broken audit link at #${chain.first_broken_id}`);
    record("Audit chain integrity", "PASS", `${chain.total} entries, chain intact`);
  } catch (e) {
    record("Audit chain integrity", "FAIL", e instanceof Error ? e.message : String(e));
  }

  // 3. Contractor scorecards + Bayesian rating consistency
  try {
    const cards = await listContractorScorecards();
    for (const c of cards) {
      assert.ok(c.contractor_id > 0);
      assert.ok(["unrated", "ai_predictive", "early_citizen", "citizen_backed", "high_confidence"].includes(c.rating.tier));
      if (c.rating.score !== null) {
        assert.ok(c.rating.score >= 1 && c.rating.score <= 5, `score out of range: ${c.rating.score}`);
        assert.ok(Math.abs(c.rating.citizenWeight + c.rating.aiWeight - 1) <= 0.002, "weights must sum to 1");
      } else {
        assert.equal(c.rating.citizenWeight, 0);
        assert.equal(c.rating.aiWeight, 0);
      }
      assert.ok(c.rating.labelEn && c.rating.labelBn && c.rating.messageEn && c.rating.messageBn);
    }
    record("Contractor scorecards + Bayesian rating", "PASS", `${cards.length} contractor(s) validated`);
  } catch (e) {
    record("Contractor scorecards + Bayesian rating", "FAIL", e instanceof Error ? e.message : String(e));
  }

  // 4. MCP backward compatibility
  try {
    const mcpResult = await civicTrustServices.get_contractor_scorecards({ limit: 10, offset: 0 });
    const parsed = outputs.get_contractor_scorecards.parse(mcpResult);
    record("MCP get_contractor_scorecards compatibility", "PASS", `${parsed.contractors.length} contractor(s) match strict MCP output schema`);
  } catch (e) {
    record("MCP get_contractor_scorecards compatibility", "FAIL", e instanceof Error ? e.message : String(e));
  }

  // 5. Work order & issue rating summary consistency (when migration is applied)
  if (hasWorkOrderAiCols && hasRatingsTable) {
    try {
      const { data: order, error } = await db()
        .from("work_orders")
        .select("id, issue_id")
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!order) {
        record("Work order & issue rating summary", "WARN", "no approved work order found in DB to inspect");
      } else {
        const [byOrder, byIssue] = await Promise.all([
          getWorkOrderRatingSummary(order.id),
          getIssueRatingSummary(order.issue_id),
        ]);
        assert.ok(byOrder, "work order summary should not be null");
        assert.ok(byIssue, "issue summary should not be null");
        assert.equal(byOrder.workOrderId, order.id);
        assert.equal(byOrder.viewer.cannotRateReason, "sign_in_required");
        assert.equal(byOrder.viewer.canRate, false);
        assert.deepEqual(byOrder.rating, byIssue.rating);
        record("Work order & issue rating summary", "PASS", `WO-${order.id} / #CT-${order.issue_id}: tier=${byOrder.rating.tier}`);
      }
    } catch (e) {
      record("Work order & issue rating summary", "FAIL", e instanceof Error ? e.message : String(e));
    }
  } else {
    record("Work order & issue rating summary", "WARN", "skipped until 20261128120000_contractor_ratings.sql is pushed");
  }

  // 6. Gemini strict schema + live repair vision quality score check (read-only)
  try {
    const strictSchema = toStrictJsonSchema(repairCheckSchema) as { properties?: Record<string, unknown>; required?: string[] };
    assert.ok(strictSchema.properties && "repair_quality_score" in strictSchema.properties, "repair_quality_score missing from strict JSON schema");
    assert.ok(strictSchema.required?.includes("repair_quality_score"), "repair_quality_score must be in required list");

    const { data: proof, error: proofErr } = await db()
      .from("repair_proofs")
      .select("id, photo_path, work_order_id, work_orders!inner(issue_id)")
      .eq("verdict", "approved")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (proofErr) throw new Error(proofErr.message);

    if (!proof) {
      record("Gemini repair_quality_score live check", "WARN", "schema OK; no approved repair_proofs found for live image test");
    } else {
      const issueId = (proof.work_orders as unknown as { issue_id: number }).issue_id;
      const { data: report } = await db()
        .from("reports")
        .select("photo_path")
        .eq("issue_id", issueId)
        .order("merged_as_duplicate", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (!report) {
        record("Gemini repair_quality_score live check", "WARN", "schema OK; original report photo missing");
      } else {
        const [beforeRes, afterRes] = await Promise.all([
          db().storage.from(PHOTO_BUCKET).download(report.photo_path),
          db().storage.from(PHOTO_BUCKET).download(proof.photo_path),
        ]);
        if (!beforeRes.data || !afterRes.data) {
          record("Gemini repair_quality_score live check", "WARN", "schema OK; could not download sample before/after photos");
        } else {
          const before: ImageInput = {
            base64: Buffer.from(await beforeRes.data.arrayBuffer()).toString("base64"),
            mimeType: beforeRes.data.type || "image/jpeg",
          };
          const after: ImageInput = {
            base64: Buffer.from(await afterRes.data.arrayBuffer()).toString("base64"),
            mimeType: afterRes.data.type || "image/jpeg",
          };
          const started = Date.now();
          const check = await verifyRepairPhotos(before, after, 35_000);
          assert.ok(
            check.repair_quality_score === null || (check.repair_quality_score >= 1 && check.repair_quality_score <= 5),
            `invalid score: ${check.repair_quality_score}`,
          );
          record(
            "Gemini repair_quality_score live check",
            "PASS",
            `model=${check.ai_model}, same=${check.same_location}, resolved=${check.issue_resolved}, score=${check.repair_quality_score} (${Date.now() - started} ms)`,
          );
        }
      }
    }
  } catch (e) {
    record("Gemini repair_quality_score live check", "FAIL", e instanceof Error ? e.message : String(e));
  }

  // 7. Offline queue 1-day TTL & freshness invariants
  try {
    assert.equal(OFFLINE_QUEUE_TTL_MS, 24 * 60 * 60 * 1000);
    const now = Date.now();
    const queuedAt = new Date(now - 6 * 3_600_000);
    const capturedAt = new Date(queuedAt.getTime() - 10 * 60_000);
    assert.deepEqual(checkReportFreshness({ capturedAt, queuedAt, locationSource: "gps", nowMs: now }), {
      ok: true,
      queuedOffline: true,
    });
    assert.equal(isOfflineItemExpired(queuedAt, now), false);
    assert.equal(isOfflineItemExpired(new Date(now - OFFLINE_QUEUE_TTL_MS - 1_000), now), true);
    record("Offline queue 1-day TTL & freshness rules", "PASS", "24h TTL and capture-to-queue invariants verified");
  } catch (e) {
    record("Offline queue 1-day TTL & freshness rules", "FAIL", e instanceof Error ? e.message : String(e));
  }

  const fails = results.filter((r) => r.status === "FAIL").length;
  const warns = results.filter((r) => r.status === "WARN").length;
  const passes = results.filter((r) => r.status === "PASS").length;
  console.log(`\nSummary: ${passes} PASS, ${warns} WARN, ${fails} FAIL`);
  if (fails > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error("smoke:consistency crashed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
