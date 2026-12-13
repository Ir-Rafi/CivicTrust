// Live, explicitly labelled demo fixtures. Uses real sign-in/server actions and a real vision call.
// Always removes its accounts, organisations, issues and photos; append-only audit entries remain.
// Run: tsx --conditions=react-server --env-file=.env scripts/smoke-phases.mjs
// Install pg + playwright under CIVICTRUST_TEST_TOOLS; start the local app on PHASE_TEST_URL (default :3210).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { computeSeverity } from "../src/lib/severity.ts";
const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");
const testRequire = createRequire(
  path.join(process.env.CIVICTRUST_TEST_TOOLS, "package.json"),
);
const { Client } = testRequire("pg");
const { chromium } = testRequire("playwright");
const sql = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const base = process.env.PHASE_TEST_URL ?? "http://localhost:3210";
const run = crypto.randomBytes(5).toString("hex");
const password = crypto.randomBytes(24).toString("base64url");
const users = [];
const orgs = [];
const issues = [];
const photos = [];
const contexts = [];
let browser;
let passed = 0;
const errors = [];
const check = (value, message) => {
  assert.ok(value, message);
  passed++;
};
const query = async (text, args = []) => (await sql.query(text, args)).rows;
async function until(fn, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await fn();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Timed out waiting for workflow state");
}
const localDate = (ms) => new Date(ms + 6 * 3600000).toISOString().slice(0, 10);
async function account(role, org) {
  const email = `civictrust-phase-${run}-${role}${org ?? ""}@example.com`;
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw new Error(`Create test account: ${error.message}`);
  users.push(data.user.id);
  const res = await supabase.from("staff_accounts").insert({
    user_id: data.user.id,
    role: role === "officer" ? "officer" : "contractor",
    display_name: `CivicTrust Phase Test ${run} ${role}`,
    contractor_id: org ?? null,
  });
  if (res.error) throw new Error(`Create test staff: ${res.error.message}`);
  return { email, id: data.user.id };
}
async function signIn(user) {
  const context = await browser.newContext({
    timezoneId: "Asia/Dhaka",
    locale: "en-US",
    geolocation: { latitude: 23.7465, longitude: 90.374, accuracy: 5 },
    permissions: ["geolocation"],
  });
  contexts.push(context);
  await context.addCookies([{ name: "ct_lang", value: "en", url: base }]);
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/sign-in`);
  await page.locator("input[name=email]").fill(user.email);
  await page.locator("input[name=password]").fill(password);
  await page
    .locator("main")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await page.waitForURL(
    user.email.includes("-officer") ? "**/officer" : "**/contractor",
  );
  return { context, page };
}
async function fillPlan(page, count, baseline = 0) {
  await page.locator("select[name=phaseCount]").selectOption(String(count));
  const end = Date.now() + 4 * 86400000;
  await page.locator("[name=workDeadline]").fill(localDate(end));
  for (let i = 0; i < count; i++) {
    await page
      .locator(`[name=phase-${i}-description]`)
      .fill(
        i === count - 1
          ? "Demo finish remaining repair"
          : "Demo prepare and patch forty percent",
      );
    if (i < count - 1) {
      await page
        .locator(`[name=phase-${i}-target]`)
        .fill(String(Math.max(40, baseline + 1)));
      await page
        .locator(`[name=phase-${i}-due]`)
        .fill(localDate(Date.now() + 86400000));
    } else {
      check(
        (await page.locator(`[name=phase-${i}-due]`).inputValue()) ===
          localDate(end),
        "Final phase inherits the task deadline",
      );
    }
    await page.locator(`[name=phase-${i}-threshold]`).fill("1");
  }
}
try {
  await sql.connect();
  for (const name of ["A", "B"])
    orgs.push(
      (
        await query(
          "insert into contractors(name,company) values($1,$2) returning id",
          [
            `CivicTrust Phase Test ${run} ${name}`,
            "Temporary demo; remove after verification",
          ],
        )
      )[0].id,
    );
  const officer = await account("officer");
  const crewA = await account("crewA", orgs[0]);
  const crewB = await account("crewB", orgs[1]);
  const photo = await fs.readFile(
    new URL("../public/examples/pothole.jpg", import.meta.url),
  );
  const photoPath = `reports/phase-test-${run}.jpg`;
  photos.push(photoPath);
  const upload = await supabase.storage
    .from("photos")
    .upload(photoPath, photo, { contentType: "image/jpeg" });
  if (upload.error) throw upload.error;
  const context = {
    ward: null,
    road: null,
    nearest_school: null,
    nearest_hospital: null,
  };
  const severity = computeSeverity({
    visualClass: "moderate",
    context,
    reportCount: 1,
    daysOpen: 0,
  });
  const analysis = {
    is_civic_issue: true,
    issue_type: "pothole",
    visual_class: "moderate",
    confidence: 0.8,
    observations:
      "Explicitly labelled demo fixture using the repository pothole example.",
    hazards: [],
    people_or_plates_visible: false,
    rejection_reason: null,
  };
  const issue = (
    await query(
      "insert into issues(issue_type,visual_class,severity,severity_components,status,location,road_name,area_en) values('pothole','moderate',$1,$2,'verified',extensions.st_geogfromtext('SRID=4326;POINT(90.374 23.7465)'),$3,'Dhanmondi') returning id",
      [
        severity.score,
        JSON.stringify({ ...severity, context, analysis }),
        `Phase test ${run}`,
      ],
    )
  )[0];
  issues.push(issue.id);
  await query(
    "insert into reports(issue_id,reporter_name,reporter_user_id,photo_path,location,captured_at,ai_raw) values($1,$2,$3,$4,extensions.st_geogfromtext('SRID=4326;POINT(90.374 23.7465)'),now(),$5)",
    [
      issue.id,
      "Temporary phase test reporter",
      officer.id,
      photoPath,
      JSON.stringify(analysis),
    ],
  );
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const o = await signIn(officer);
  const a = await signIn(crewA);
  const b = await signIn(crewB);
  check(true, "Three demo staff accounts signed in through the app");
  console.log("Demo sign-in passed (officer and two contractors).");
  await o.page.goto(`${base}/officer?issue=${issue.id}`);
  await o.page.locator("#as-who").selectOption(String(orgs[0]));
  await o.page.locator("#as-cost").fill("100000");
  await fillPlan(o.page, 2);
  await o.page
    .getByRole("button", { name: "Create work order", exact: true })
    .click();
  const first = await until(
    async () =>
      (
        await query("select * from work_orders where issue_id=$1", [issue.id])
      )[0],
  );
  const phaseRows = await query(
    "select * from work_order_phases where work_order_id=$1 order by position",
    [first.id],
  );
  check(phaseRows.length === 2, "Officer created two manual phases");
  console.log("Manual phased assignment through the officer UI passed.");
  await a.page.goto(`${base}/contractor?wo=${first.id}`);
  await a.page.getByText("Work progress phases", { exact: true }).waitFor();
  check(
    (await a.page
      .getByRole("button", { name: "Submit progress", exact: true })
      .count()) === 1,
    "Crew can submit current phase",
  );
  await a.page.locator("input[type=file]").setInputFiles({
    name: "progress.jpg",
    mimeType: "image/jpeg",
    buffer: photo,
  });
  await a.page
    .getByRole("button", { name: "Submit progress", exact: true })
    .click();
  const evidence = await until(
    async () =>
      (
        await query(
          "select * from work_order_phase_evidence where phase_id=$1",
          [phaseRows[0].id],
        )
      )[0],
    65000,
  );
  photos.push(evidence.photo_path);
  check(
    evidence.ai || evidence.ai_error,
    "Progress evidence recorded with a real AI result or explicit outage",
  );
  check(
    !!evidence.ai,
    "Real Gemini phase evaluation must succeed in this smoke run",
  );
  console.log("Real vision phase assessment passed:", {
    completion_percent: evidence.ai.completion_percent,
    confidence: evidence.ai.confidence,
    model: evidence.ai.ai_model,
  });
  const manifest = JSON.parse(
    await fs.readFile(
      new URL(
        "../.next/server/server-reference-manifest.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const [uploadAction] = Object.entries(manifest.node).find(
    ([, meta]) => meta.exportedName === "uploadPhaseProgress",
  );
  const forged = new FormData();
  for (const [key, value] of Object.entries({
    phaseId: String(phaseRows[0].id),
    lat: "23.7465",
    lng: "90.374",
    accuracy: "5",
    capturedAt: new Date().toISOString(),
  }))
    forged.set(key, value);
  const {
    encodeReply,
  } = require("next/dist/compiled/react-server-dom-turbopack/client.browser");
  const request = new Request(`${base}/contractor`, {
    method: "POST",
    body: await encodeReply([forged]),
  });
  const response = await b.context.request.post(`${base}/contractor`, {
    headers: {
      "next-action": uploadAction,
      "content-type": request.headers.get("content-type"),
      origin: base,
      cookie: (await b.context.cookies())
        .map((c) => `${c.name}=${c.value}`)
        .join("; "),
    },
    data: Buffer.from(await request.arrayBuffer()),
  });
  const denied = await response.text();
  if (!denied.includes("not assigned to your organisation"))
    console.log(
      "Permission response:",
      response.status(),
      denied.slice(0, 1800),
    );
  check(
    denied.includes("not assigned to your organisation"),
    "Cross-contractor progress submission refused",
  );
  await o.page.goto(`${base}/officer?issue=${issue.id}`);
  await o.page
    .getByLabel("Verified cumulative completion %", { exact: true })
    .fill("40");
  await o.page
    .getByLabel("Review reason", { exact: true })
    .fill("Explicit demo inspection: forty percent for settlement test.");
  await o.page
    .getByRole("button", { name: "Save assessment", exact: true })
    .click();
  await until(
    async () =>
      Number(
        (
          await query(
            "select completed_percent from work_order_phase_plans where work_order_id=$1",
            [first.id],
          )
        )[0]?.completed_percent,
      ) === 40,
  );
  check(true, "Officer reviewed AI evidence");
  // Accelerate only this fixture's second cutoff. The database cron, not the test, must stop it.
  await query(
    "update work_order_phases set due_at=now()-interval '2 minutes',cutoff_at=now()-interval '1 second' where id=$1",
    [phaseRows[1].id],
  );
  // Close all pages so the browser deadline action cannot do the stopping.
  await Promise.all(
    contexts.map((ctx) => Promise.all(ctx.pages().map((page) => page.close()))),
  );
  await until(
    async () =>
      (
        await query(
          "select state from work_order_phase_plans where work_order_id=$1",
          [first.id],
        )
      )[0]?.state === "stopped",
    75000,
  );
  check(true, "Minute scheduler stopped the job with all browser pages closed");
  console.log("Automatic database cutoff passed with browser pages closed.");
  const op = await o.context.newPage();
  op.setDefaultTimeout(45000);
  o.page = op;
  await op.goto(`${base}/officer?f=unfinished&issue=${issue.id}`);
  await op
    .getByText("Cutoff passed · work stopped · unfinished", { exact: true })
    .waitFor();
  check(
    (await op.getByText("Unfinished · reassign", { exact: true }).count()) > 0,
    "Unfinished job appears in urgent reassignment category",
  );
  await op
    .getByLabel("Cumulative completion verified by inspection %", {
      exact: true,
    })
    .fill("40");
  await op
    .getByLabel("Manual inspection and settlement reason", { exact: true })
    .fill("Explicit demo handover inspection confirms forty percent.");
  await op
    .getByRole("button", { name: "Approve partial settlement", exact: true })
    .click();
  await until(
    async () =>
      (
        await query(
          "select partial_status from work_order_phase_plans where work_order_id=$1",
          [first.id],
        )
      )[0]?.partial_status === "eligible",
  );
  await op
    .getByRole("button", { name: "Release partial payment", exact: true })
    .click();
  await until(
    async () =>
      (
        await query(
          "select partial_status from work_order_phase_plans where work_order_id=$1",
          [first.id],
        )
      )[0]?.partial_status === "released",
  );
  const [settled] = await query(
    "select * from work_order_phase_plans where work_order_id=$1",
    [first.id],
  );
  check(
    Number(settled.partial_amount) === 40000,
    "Partial payment equals forty percent of original cost",
  );
  check(
    Number(settled.completion_score) === 40,
    "Separate completion score is forty",
  );
  await op.locator("#as-who").selectOption(String(orgs[1]));
  await fillPlan(op, 1, 40);
  await op
    .getByLabel("Manual review and handover reason", { exact: true })
    .fill(
      "Demo handover to replacement contractor; original assessment preserved.",
    );
  await op
    .getByRole("button", { name: "Create work order", exact: true })
    .click();
  const successor = await until(
    async () =>
      (
        await query("select * from work_orders where issue_id=$1 and id<>$2", [
          issue.id,
          first.id,
        ])
      )[0],
  );
  const [p] = await query(
    "select * from work_order_phase_plans where work_order_id=$1",
    [successor.id],
  );
  check(
    Number(successor.agreed_cost) === 60000,
    "Replacement budget is remaining sixty thousand",
  );
  check(
    Number(p.baseline_percent) === 40,
    "Replacement starts at forty percent",
  );
  check(
    (await query("select severity from issues where id=$1", [issue.id]))[0]
      .severity === severity.score,
    "Original issue urgency was not re-evaluated",
  );
  const bp = await b.context.newPage();
  await bp.goto(`${base}/contractor?wo=${successor.id}`);
  await bp.getByText("Work progress phases", { exact: true }).waitFor();
  check(true, "Replacement sees remaining job");
  await bp.goto(`${base}/officer?issue=${issue.id}`);
  check(
    (await bp
      .getByRole("heading", { name: "Work progress phases", exact: true })
      .count()) === 0,
    "Contractor cannot open officer workflow",
  );
  await op.goto(`${base}/public?view=contractors`);
  await op
    .getByRole("columnheader", { name: "Completion / 100", exact: true })
    .waitFor();
  check(true, "Public completion score column loads");
  await o.context.addCookies([{ name: "ct_lang", value: "bn", url: base }]);
  await op.goto(`${base}/officer?issue=${issue.id}`);
  await op
    .getByRole("heading", { name: "কাজের অগ্রগতির ধাপ", exact: true })
    .first()
    .waitFor();
  check(true, "Bangla phase screen loads");
  await op.setViewportSize({ width: 390, height: 844 });
  check(
    await op.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    "Phase screen fits a phone viewport",
  );
  check(errors.length === 0, `Browser errors: ${errors.join("; ")}`);
  console.log(
    `PASS: ${passed} live demo assertions, including actual AI, officer review, automatic cutoff, partial payment, reassignment, permissions, Bangla and phone layout.`,
  );
} catch (e) {
  console.error("Live phase test failed:", e.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (issues.length) {
    const stored = await query(
      "select e.photo_path from work_order_phase_evidence e join work_order_phases f on f.id=e.phase_id join work_orders w on w.id=f.work_order_id where w.issue_id=any($1::bigint[])",
      [issues],
    );
    photos.push(...stored.map((r) => r.photo_path));
    await query("delete from issues where id=any($1::bigint[])", [issues]);
  }
  if (photos.length) {
    const r = await supabase.storage
      .from("photos")
      .remove([...new Set(photos)]);
    if (r.error) {
      console.error("Photo cleanup failed");
      process.exitCode = 1;
    }
  }
  for (const id of users) {
    const r = await supabase.auth.admin.deleteUser(id);
    if (r.error) {
      console.error("Account cleanup failed");
      process.exitCode = 1;
    }
  }
  if (orgs.length)
    await query("delete from contractors where id=any($1::bigint[])", [orgs]);
  if (issues.length || users.length)
    await query(
      "insert into audit_log(actor_role,actor_name,action,entity,payload) values('system','Phase integration test','phase_demo_cleanup','test',$1)",
      [
        JSON.stringify({
          run,
          removed_accounts: users.length,
          removed_issues: issues.length,
          removed_organisations: orgs.length,
        }),
      ],
    );
  console.log(
    "Cleanup complete: temporary accounts, organisations, issues and photos removed; audit records retained.",
  );
  await sql.end();
}
