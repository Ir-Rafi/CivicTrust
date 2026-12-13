/** Live ML + Supabase integration test. Creates 30–50 marked reports. Use --keep to retain the batch for inspection. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { IssueType } from "../src/lib/ai/schemas";
import { privacyEnv, roadDamageConfig } from "../src/lib/env";
import { blurPrivacyRegions, processAndUploadDisplayPhoto } from "../src/lib/privacy";
import { canPublishPhoto, toPublicDisplayPhoto } from "../src/lib/privacy-rules";
import { listPublicIssues } from "../src/lib/public-log";
import { detectRoadDamage } from "../src/lib/road-damage";
import { evaluateRoadDamageResolution, isRoadDamageIssueType, resolveDisplayedRoadDamage } from "../src/lib/road-damage-rules";
import { computeSeverity } from "../src/lib/severity";
import { db, PHOTO_BUCKET, pointWkt } from "../src/lib/supabase/server";

async function main() {
  const { values } = parseArgs({ options: {
    run: { type: "boolean", default: false }, count: { type: "string", default: "40" },
    keep: { type: "boolean", default: false },
    out: { type: "string" }, "privacy-fixtures": { type: "string" },
  } });
  assert.ok(values.run && values.out, "Use --run --out /private/tmp/result.json [--count 40] [--privacy-fixtures DIR]");
  const count = Number(values.count);
  assert.ok(Number.isInteger(count) && count >= 30 && count <= 50);
  const output = resolve(values.out);
  const recoveryFile = `${output}.recovery.json`;
  const client = db();
  const bucket = client.storage.from(PHOTO_BUCKET);
  const batch = `DUMMY-ML-${randomUUID()}`;
  const prefix = `reports/smoke/${batch}/`;
  const paths = new Set<string>();
  let issueId: number | null = null;
  const cases: Record<string, unknown>[] = [];
  const checks: Record<string, boolean | number | string> = {};
  const cleanup: Record<string, unknown> = {};
  const started = new Date().toISOString();
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  function recover() { writeFileSync(recoveryFile, JSON.stringify({ batch, issueId, paths: [...paths] }, null, 2), { mode: 0o600 }); }
  async function counts() {
    const entries = await Promise.all(["issues", "reports", "work_orders", "repair_proofs", "audit_log"].map(async table => {
      const r = await client.from(table).select("id", { head: true, count: "exact" });
      assert.ifError(r.error);
      return [table, r.count] as const;
    }));
    return Object.fromEntries(entries);
  }
  const before = await counts();
  let failure: string | null = null;

  try {
    const cfg = roadDamageConfig();
    assert.equal(cfg.mode, "shadow", "This smoke test requires shadow mode");
    const env = privacyEnv();
    assert.ok(cfg.url && cfg.token);
    const url = env.PRIVACY_SERVICE_URL.replace(/\/+$/, "");
    const health = await fetch(`${cfg.url}/health`, { signal: AbortSignal.timeout(20000) });
    assert.equal(health.status, 200);
    const loaded = await health.json();
    assert.equal(loaded.road_damage_model_sha, "6553b869a5cb");
    assert.ok(loaded.face_model_loaded && loaded.plate_model_loaded && loaded.road_damage_model_loaded);
    checks.models_loaded = true;
    const meta = await client.storage.getBucket(PHOTO_BUCKET);
    assert.ifError(meta.error);
    assert.equal(meta.data?.public, false);
    checks.private_bucket = true;

    // Real endpoints must authenticate before parsing invalid input.
    for (const endpoint of ["/v1/privacy/blur", "/v1/road-damage/detect"]) {
      for (const authorization of [null, "Bearer dummy-invalid-token"]) {
        const r = await fetch(`${url}${endpoint}`, {
          method: "POST", headers: authorization ? { authorization } : {}, body: "{}", signal: AbortSignal.timeout(15000),
        });
        assert.equal(r.status, 401);
      }
    }
    checks.authentication_rejections = 4;

    for (const kind of ["privacy", "road"] as const) {
      const input = { bytes: Buffer.from("DUMMY corrupt image"), mimeType: "image/jpeg" };
      if (kind === "privacy") {
        const r = await blurPrivacyRegions({ ...input, geminiFlagged: null });
        assert.equal(r.evaluation.status, "failed");
        assert.equal(r.blurredBytes, null);
      } else {
        const r = await detectRoadDamage({ ...input, issueType: "pothole" });
        assert.equal(r.result.status, "error");
        assert.equal(r.result.error, "http_400");
      }
    }
    checks.corrupt_image_rejections = 2;

    recover();
    const context = { ward: null, road: null, nearest_school: null, nearest_hospital: null };
    const severity = computeSeverity({ visualClass: "minor", context, reportCount: count, daysOpen: 0 });
    const parent = await client.from("issues").insert({
      issue_type: "other", visual_class: "minor", severity: severity.score, status: "rejected",
      severity_components: { ...severity, context, dummy: true, batch }, ai_reason_en: batch,
      location: pointWkt(0, 0), road_name: values.keep ? `DUMMY — ${count} retained test reports` : "DUMMY integration test, remove after run",
      report_count: count,
    }).select("id").single();
    assert.ifError(parent.error);
    issueId = parent.data!.id;
    recover();
    assert.deepEqual(await listPublicIssues(1, issueId!), []);
    checks.hidden_from_public_issues = true;

    const fixtures: { name: string; type: IssueType; path: string; plate?: boolean; flagged?: boolean }[] = [];
    function add(name: string, type: IssueType, repeats: number, path = `public/examples/${name}.jpg`, plate = false) {
      for (let i = 0; i < repeats; i++) fixtures.push({ name, type, path, plate });
    }
    add("road_crack", "road_crack", 10);
    add("pothole", "pothole", 10);
    if (values["privacy-fixtures"]) {
      add("Dhaka-rain", "other", 5, resolve(values["privacy-fixtures"], "21.jpg"), true);
      add("Dhaka-busy-street", "other", 5, resolve(values["privacy-fixtures"], "27.jpg"), true);
    } else {
      add("road_crack", "road_crack", 5);
      add("pothole", "pothole", 5);
    }
    add("garbage", "garbage", 4);
    add("open_drain", "open_drain", 3);
    add("waterlogging", "waterlogging", 3);
    for (let i = 0; i < count; i++) {
      const spec = fixtures[i % fixtures.length];
      const began = Date.now();
      const bytes = readFileSync(spec.path);
      const original = `${prefix}${String(i + 1).padStart(2, "0")}.jpg`;
      paths.add(original);
      recover();
      const up = await bucket.upload(original, bytes, { contentType: "image/jpeg", upsert: false });
      assert.ifError(up.error);
      const road = await detectRoadDamage({ bytes, mimeType: "image/jpeg", issueType: spec.type });
      const flagged = spec.plate ? true : i % 2 === 0 ? true : null;
      const privacy = await processAndUploadDisplayPhoto({ bytes, mimeType: "image/jpeg", kind: "report", geminiFlagged: flagged });
      if (privacy.fields.display_photo_path) paths.add(privacy.fields.display_photo_path);
      recover();
      assert.equal(road.mode, "shadow");
      assert.equal(road.result.status, isRoadDamageIssueType(spec.type) ? "ok" : "unsupported_issue_type");
      assert.ok(privacy.fields.display_photo_path && privacy.evaluation.status !== "failed");
      assert.equal(privacy.fields.privacy_detector_version, "yunet-2023mar+yolov9t-640-plate-v2");
      if (spec.plate) assert.ok(privacy.evaluation.counts.license_plate >= 1, "Plate regression");
      if (isRoadDamageIssueType(spec.type)) {
        assert.equal(road.result.model_sha, "6553b869a5cb");
        assert.equal(road.result.model_version, "yolox-nano-rdd2022-v1");
      }
      if (spec.type === "road_crack") assert.ok(road.result.detections.some(b => b.class_name === "road_crack"));
      const record = {
        issue_id: issueId, reporter_name: batch, photo_path: original, ...privacy.fields,
        road_damage_result: isRoadDamageIssueType(spec.type) ? road.result : null,
        road_damage_mode: isRoadDamageIssueType(spec.type) ? road.mode : null,
        road_damage_model_version: road.result.model_version,
        location: pointWkt(0, 0), captured_at: new Date().toISOString(),
        device: `${batch} case ${i + 1}`, client_report_id: randomUUID(),
        ai_raw: { dummy: true, batch, case_number: i + 1, fixture: spec.name, issue_type: spec.type,
          analysis_source: "test fixture only; Gemini and citizen submission are not exercised" },
      };
      const saved = await client.from("reports").insert(record).select("id").single();
      assert.ifError(saved.error);
      const id = saved.data!.id;
      const reread = await client.from("reports").select("id,photo_path,display_photo_path,privacy_status,privacy_detector_version,privacy_result,public_approved,road_damage_result,road_damage_mode,road_damage_model_version,ai_raw,client_report_id")
        .eq("id", id).eq("reporter_name", batch).single();
      assert.ifError(reread.error);
      const row = reread.data!;
      for (const key of ["photo_path", "display_photo_path", "privacy_status", "privacy_detector_version", "privacy_result", "public_approved", "road_damage_result", "road_damage_mode", "road_damage_model_version", "ai_raw", "client_report_id"] as const) {
        assert.deepEqual(row[key], record[key], `Stored ${key} differs`);
      }
      assert.equal(canPublishPhoto(row), false);
      assert.equal(toPublicDisplayPhoto(row), null);
      assert.deepEqual(resolveDisplayedRoadDamage({ runtimeMode: "shadow", storedMode: row.road_damage_mode, result: row.road_damage_result }).boxes, []);
      const gate = evaluateRoadDamageResolution({ mode: "shadow", issueType: spec.type, before: road.result, after: road.result });
      assert.equal(gate.enforced, false);
      if (isRoadDamageIssueType(spec.type)) assert.equal(gate.shadow_would_agree, false, "Same damaged photo cannot prove repair");

      for (const file of [original, row.display_photo_path]) {
        const download = await bucket.download(file);
        assert.ifError(download.error);
        const read = Buffer.from(await download.data!.arrayBuffer());
        assert.ok(read.length > 0);
        if (file === original) assert.equal(hash(read), hash(bytes));
        else assert.equal(read.subarray(0, 2).toString("hex"), "ffd8");
      }
      cases.push({ number: i + 1, fixture: spec.name, id, issue_type: spec.type, road_status: road.result.status,
        detections: road.result.detections, model_sha: road.result.model_sha, privacy_status: row.privacy_status,
        privacy_counts: privacy.evaluation.counts, hold_reason: privacy.evaluation.holdReason,
        db_roundtrip: true, storage_roundtrip: true, public_blocked: true, shadow_gate: gate,
        inference_ms: { road: road.result.duration_ms, privacy: privacy.evaluation.durationMs }, elapsed_ms: Date.now() - began });
      console.log(`PASS ${i + 1}/${count} ${spec.name} road=${road.result.status} blur=${row.privacy_status} plates=${privacy.evaluation.counts.license_plate}`);
    }
    assert.equal(cases.length, count);
    const stored = await client.from("reports").select("id", { head: true, count: "exact" }).eq("issue_id", issueId!).eq("reporter_name", batch);
    assert.ifError(stored.error);
    assert.equal(stored.count, count);
    checks.all_database_rows_verified = true;
    const rowId = Number(cases[0].id);
    const invalidPublish = await client.from("reports").update({ public_approved: true, display_photo_path: null }).eq("id", rowId).eq("reporter_name", batch);
    assert.equal(invalidPublish.error?.code, "23514", "Database must reject approval without a blurred copy");
    checks.database_blocks_unblurred_publication = true;
    const originalUrl = bucket.getPublicUrl(`${prefix}01.jpg`).data.publicUrl;
    const publicRead = await fetch(originalUrl, { signal: AbortSignal.timeout(10000) });
    assert.ok(!publicRead.ok);
    checks.original_public_download_blocked = true;
    const displayPath = [...paths].find(p => p.startsWith("display/"))!;
    const publicDisplay = await fetch(bucket.getPublicUrl(displayPath).data.publicUrl, { signal: AbortSignal.timeout(10000) });
    assert.ok(!publicDisplay.ok);
    checks.display_public_download_blocked = true;
    if (process.env.SUPABASE_PUBLISHABLE_KEY) {
      const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
      const r = await anon.from("reports").select("id").eq("reporter_name", batch);
      assert.ok((r.error && ["42501", "PGRST301"].includes(r.error.code)) || (!r.error && r.data.length === 0));
      checks.anonymous_database_read_blocked = true;
    }
  } catch (e) {
    failure = e instanceof Error ? e.message.slice(0, 300) : "Test failed";
    console.error("FAIL", failure);
  } finally {
    // Preserve the complete batch when requested. Otherwise delete only this run's objects.
    if (issueId !== null && !values.keep) {
      const r = await client.from("reports").delete().eq("issue_id", issueId).eq("reporter_name", batch).select("id");
      cleanup.reports_deleted = r.data?.length ?? 0;
      cleanup.reports_error = r.error?.code ?? null;
      const issue = await client.from("issues").delete().eq("id", issueId).eq("ai_reason_en", batch).eq("status", "rejected").select("id");
      cleanup.issues_deleted = issue.data?.length ?? 0;
      cleanup.issues_error = issue.error?.code ?? null;
    }
    if (paths.size && !values.keep) {
      const r = await bucket.remove([...paths]);
      cleanup.objects_removed = r.data?.length ?? 0;
      cleanup.storage_error = r.error?.message ?? null;
    }
    const remaining = await client.from("reports").select("id", { head: true, count: "exact" }).eq("reporter_name", batch);
    cleanup.reports_remaining = remaining.count;
    const issue = await client.from("issues").select("id", { head: true, count: "exact" }).eq("ai_reason_en", batch);
    cleanup.issues_remaining = issue.count;
    let objectsRemaining = 0;
    let storageVerified = true;
    for (const file of paths) {
      const split = file.lastIndexOf("/");
      const r = await bucket.list(file.slice(0, split), { search: file.slice(split + 1), limit: 10 });
      if (r.error) { storageVerified = false; continue; }
      objectsRemaining += r.data.filter(o => o.name === file.slice(split + 1)).length;
    }
    cleanup.objects_remaining = objectsRemaining;
    const after = await counts();
    const passed = failure === null && storageVerified && remaining.count === (values.keep ? count : 0)
      && issue.count === (values.keep ? 1 : 0) && objectsRemaining === (values.keep ? paths.size : 0);
    writeFileSync(output, JSON.stringify({ batch, started, ended: new Date().toISOString(), passed, requested: count,
      retained: values.keep, issue_id: issueId, officer_url: issueId ? `https://civictrust-eight.vercel.app/officer?f=all&issue=${issueId}` : null,
      scope: "Live deployed ML + app privacy storage + Supabase reports. Fixture analysis is supplied. Gemini, browser authentication, deduplication, audit writes and payment are not exercised.",
      repeated_fixtures: true, checks, cases, failure, cleanup, before, after }, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ passed, completed: cases.length, cleanup, before, after }));
    if (!passed) process.exitCode = 1;
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : "Smoke test failed"); process.exitCode = 1; });
