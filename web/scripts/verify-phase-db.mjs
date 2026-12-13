// Run with Node --env-file=.env. Only labelled fixture rows are created, inside a rolled-back transaction.
// pg is a test-only tool: npm install --prefix <temporary-directory> pg, then set CIVICTRUST_TEST_TOOLS.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(
  path.join(process.env.CIVICTRUST_TEST_TOOLS, "package.json"),
);
const { Client } = require("pg");
const c = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
});
const migrations = [
  ["20261213120000", "work_order_phases"],
  ["20261213123000", "phase_handover_integrity"],
].map(([version, name]) => ({
  version,
  name,
  sql: fs.readFileSync(
    new URL(`../supabase/migrations/${version}_${name}.sql`, import.meta.url),
    "utf8",
  ),
}));
let checks = 0;
async function q(sql, args = []) {
  return (await c.query(sql, args)).rows;
}
async function blocked(sql, args = []) {
  await c.query("savepoint expected_failure");
  let failed = false;
  try {
    await c.query(sql, args);
    await c.query("set constraints all immediate");
  } catch {
    failed = true;
  }
  await c.query("rollback to savepoint expected_failure");
  await c.query("release savepoint expected_failure");
  assert.ok(failed, "Expected database enforcement to reject the operation");
  checks++;
}
async function fingerprint() {
  const tables = [
    "issues",
    "reports",
    "work_orders",
    "repair_proofs",
    "citizen_feedback",
    "contractor_ratings",
    "staff_accounts",
    "audit_log",
  ];
  const result = {};
  for (const t of tables)
    result[t] = (
      await q(
        `select count(*)::integer n,md5(coalesce(string_agg((to_jsonb(t)-'unfinished_work_order_id')::text,'' order by ${t === "staff_accounts" ? "user_id" : "id"}),'')) hash from public.${t} t`,
      )
    )[0];
  result.gate = (
    await q(
      "select pg_get_functiondef('public.enforce_payment_gate()'::regprocedure) definition",
    )
  )[0];
  return result;
}
try {
  await c.connect();
  const before = await fingerprint();
  const applied = new Set(
    (await q("select version from supabase_migrations.schema_migrations")).map(
      (r) => r.version,
    ),
  );
  const pending = migrations.filter((m) => !applied.has(m.version));
  await c.query("begin");
  for (const m of pending) await c.query(m.sql);
  const [a] = await q(
    "insert into contractors(name) values('CivicTrust phase transaction test A') returning id",
  );
  const [b] = await q(
    "insert into contractors(name) values('CivicTrust phase transaction test B') returning id",
  );
  const [issue] = await q(
    "insert into issues(issue_type,visual_class,severity,location,status) values('pothole','moderate',3,extensions.st_geogfromtext('SRID=4326;POINT(90.374 23.7465)'),'verified') returning id",
  );
  const now = Date.now();
  const deadline = new Date(now + 86400000 * 4).toISOString();
  const phases = [
    {
      description: "Site preparation",
      target: 40,
      dueAt: new Date(now + 86400000).toISOString(),
      threshold: 0,
      unit: "day",
    },
    {
      description: "Finish repair",
      target: 100,
      dueAt: deadline,
      threshold: 1,
      unit: "day",
    },
  ];
  const assign =
    "select civic_phase_assign($1,'contractor',$2,$3,$4,'{}'::jsonb,$5::jsonb,'CivicTrust phase test officer',$6) work";
  await blocked(assign, [
    issue.id,
    a.id,
    100000,
    deadline,
    JSON.stringify([{ ...phases[0], target: 100 }, phases[1]]),
    null,
  ]);
  const [{ work: w }] = await q(assign, [
    issue.id,
    a.id,
    100000,
    deadline,
    JSON.stringify(phases),
    null,
  ]);
  assert.equal(
    (await q("select severity from issues where id=$1", [issue.id]))[0]
      .severity,
    3,
  );
  checks++;
  await blocked(assign, [
    issue.id,
    b.id,
    100000,
    deadline,
    JSON.stringify(phases),
    null,
  ]);
  const [f] = await q(
    "select * from work_order_phases where work_order_id=$1 order by position",
    [w.id],
  );
  // Test-only null AI result explicitly exercises an outage, never fabricated model output.
  const [{ eid }] = await q(
    "select civic_phase_submit($1,'phases/test.jpg',now(),2,null,'Test: vision unavailable','Test contractor','contractor') eid",
    [f.id],
  );
  await blocked(
    "select civic_phase_submit($1,'phases/test.jpg',now(),2,null,null,'Test contractor','contractor')",
    [f.id],
  );
  await blocked(
    "select civic_phase_review($1,90,'Impossible progress','Test officer')",
    [eid],
  );
  await q(
    "select civic_phase_review($1,40,'Inspected site and checked progress','Test officer')",
    [eid],
  );
  await blocked(
    "insert into repair_proofs(work_order_id,photo_path,location,captured_at,distance_m,verdict) values($1,'test.jpg',extensions.st_geogfromtext('SRID=4326;POINT(90.374 23.7465)'),now(),2,'approved')",
    [w.id],
  );
  await blocked(
    "update work_orders set status='approved',payment_status='released' where id=$1",
    [w.id],
  );
  await q(
    "update work_order_phases set cutoff_at=now()-interval '1 second' where work_order_id=$1 and position=2",
    [w.id],
  );
  assert.equal(
    (await q("select civic_phase_expire($1,true) n", [w.id]))[0].n,
    1,
  );
  checks++;
  assert.equal(
    (
      await q(
        "select state from work_order_phase_plans where work_order_id=$1",
        [w.id],
      )
    )[0].state,
    "active",
  );
  checks++;
  assert.equal((await q("select civic_phase_expire($1) n", [w.id]))[0].n, 1);
  checks++;
  assert.equal((await q("select civic_phase_expire($1) n", [w.id]))[0].n, 0);
  checks++;
  await blocked(assign, [
    issue.id,
    b.id,
    999999,
    deadline,
    JSON.stringify([{ ...phases[1] }]),
    "Take over remaining work",
  ]);
  await blocked("select civic_phase_release($1,'Test officer')", [w.id]);
  await blocked(
    "select civic_phase_settle($1,100,'Cannot pay full repair','Test officer')",
    [w.id],
  );
  await q(
    "select civic_phase_settle($1,40,'Manual inspection confirms forty percent','Test officer')",
    [w.id],
  );
  let [settled] = await q(
    "select * from work_order_phase_plans where work_order_id=$1",
    [w.id],
  );
  assert.equal(Number(settled.partial_amount), 40000);
  assert.equal(Number(settled.completion_score), 40);
  checks += 2;
  await q("select civic_phase_release($1,'Test officer')", [w.id]);
  await blocked("select civic_phase_release($1,'Test officer')", [w.id]);
  await blocked(assign, [
    issue.id,
    a.id,
    60000,
    deadline,
    JSON.stringify([phases[1]]),
    "Must use another contractor",
  ]);
  const [{ work: successor }] = await q(assign, [
    issue.id,
    b.id,
    999999,
    deadline,
    JSON.stringify([phases[1]]),
    "Inspected remaining work; preserve assessment",
  ]);
  assert.equal(Number(successor.agreed_cost), 60000);
  checks++;
  const [next] = await q(
    "select * from work_order_phase_plans where work_order_id=$1",
    [successor.id],
  );
  assert.equal(Number(next.baseline_percent), 40);
  assert.equal(Number(next.previous_order_id), Number(w.id));
  checks += 2;
  const [unchanged] = await q(
    "select severity,unfinished_work_order_id from issues where id=$1",
    [issue.id],
  );
  assert.equal(unchanged.severity, 3);
  assert.equal(unchanged.unfinished_work_order_id, null);
  checks += 2;
  assert.equal(
    (
      await q(
        "select count(*)::integer n from audit_log where action='phase_work_stopped' and entity_id=$1",
        [w.id],
      )
    )[0].n,
    1,
  );
  checks++;
  const [perms] = await q(
    "select has_function_privilege('anon','public.civic_phase_expire(bigint,boolean)','execute') anon,has_table_privilege('authenticated','work_order_phase_evidence','select') citizen",
  );
  assert.equal(perms.anon, false);
  assert.equal(perms.citizen, false);
  checks += 2;
  // A replacement gets its own 100% scope score and can use the original final-payment gate.
  const [lastPhase] = await q(
    "select id from work_order_phases where work_order_id=$1",
    [successor.id],
  );
  const [{ eid: lastEvidence }] = await q(
    "select civic_phase_submit($1,'phases/test-final.jpg',now(),2,null,'Test: vision unavailable','Replacement test crew','contractor') eid",
    [lastPhase.id],
  );
  await q(
    "select civic_phase_review($1,100,'Demo full scope inspected','Test officer')",
    [lastEvidence],
  );
  await q(
    "insert into repair_proofs(work_order_id,photo_path,location,captured_at,distance_m,verdict) values($1,'test.jpg',extensions.st_geogfromtext('SRID=4326;POINT(90.374 23.7465)'),now(),2,'approved')",
    [successor.id],
  );
  checks++;
  await q("update issues set status='fixed' where id=$1", [issue.id]);
  await q(
    "update work_orders set status='approved',payment_status='released' where id=$1",
    [successor.id],
  );
  checks++;
  assert.equal(
    Number(
      (
        await q(
          "select completion_score from work_order_phase_plans where work_order_id=$1",
          [successor.id],
        )
      )[0].completion_score,
    ),
    100,
  );
  checks++;
  // Legacy orders still accept repair proofs and keep the original full-payment gate.
  const [legacyIssue] = await q(
    "insert into issues(issue_type,visual_class,severity,location) values('garbage','minor',2,extensions.st_geogfromtext('SRID=4326;POINT(90.374 23.7465)')) returning id",
  );
  const [legacy] = await q(
    "insert into work_orders(issue_id,assignee_type,contractor_id,deadline,created_by) values($1,'contractor',$2,now()+interval '1 day','Test officer') returning id",
    [legacyIssue.id, a.id],
  );
  await q(
    "insert into repair_proofs(work_order_id,photo_path,location,captured_at,distance_m,verdict) values($1,'test.jpg',extensions.st_geogfromtext('SRID=4326;POINT(90.374 23.7465)'),now(),2,'approved')",
    [legacy.id],
  );
  checks++;
  await blocked(
    "update work_orders set payment_status='released' where id=$1",
    [legacy.id],
  );
  await q("update issues set status='fixed' where id=$1", [legacyIssue.id]);
  await q(
    "update work_orders set status='approved',payment_status='released' where id=$1",
    [legacy.id],
  );
  checks++;
  assert.equal(
    (await q("select * from verify_audit_chain()"))[0].first_broken_id,
    null,
  );
  checks++;
  await q("delete from issues where id=$1", [issue.id]);
  await q("set constraints all immediate");
  assert.equal(
    (
      await q("select count(*)::integer n from work_orders where issue_id=$1", [
        issue.id,
      ])
    )[0].n,
    0,
  );
  checks++;
  await c.query("rollback");
  assert.deepEqual(await fingerprint(), before);
  console.log(
    `PASS: ${checks} database assertions; legacy rows and payment gate unchanged after rollback.`,
  );
  if (process.argv.includes("--apply") && pending.length) {
    await c.query("begin");
    for (const m of pending) {
      await c.query(m.sql);
      await c.query(
        "insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)",
        [m.version, m.name, [m.sql]],
      );
    }
    await c.query("notify pgrst,'reload schema'");
    await c.query("commit");
    assert.deepEqual(await fingerprint(), before);
    console.log(
      "Applied additive migration and scheduled minute-level cutoff checks. Existing rows and payment gate unchanged.",
    );
  }
} catch (e) {
  await c.query("rollback").catch(() => {});
  console.error("Phase DB verification failed:", e.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
