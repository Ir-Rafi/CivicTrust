# CivicTrust Backend Contract

## Phased work and unfinished handovers

New assignments default to an officer-defined phase plan (1–10 phases); existing jobs and the explicit
"No phases" option retain the previous repair workflow. `createWorkOrder` additionally accepts `phases`
(`description`, cumulative `target` percentage, ISO `dueAt`, integer `threshold`, `unit`: day/week/month),
an officer-selected `deadline`, and `handoverReason` when taking over unfinished work. Targets and due
times must increase; the last phase reaches 100% at the work deadline. Thresholds are elapsed durations:
one week is 7 days and one month is 30 days. The displayed window is due ± threshold; earlier evidence
is accepted. A phase must be officer-approved at its target by due + threshold. Pending evidence does
not extend this cutoff.

The assignment form uses dates only. Dates serialize to the end of the selected day in Bangladesh
(23:59:59.999, UTC+06:00), preserving the existing timestamp API and database schema. The last phase's
date and 100% target follow the task deadline automatically. Each earlier phase must have a later date
than its predecessor and an earlier date than the task deadline. Later phases unlock after the preceding
phase is complete; invalid dates show immediate bilingual errors and block submission in the browser.

`src/app/actions/phases.ts` authenticates every action. Crews upload a fresh photo and measured GPS
(within 15 m, accuracy ≤15 m) for their own next unfinished phase. Gemini estimates cumulative completion
from the original photo, current photo, and phase descriptions. An unavailable/uncertain model never
approves progress: the officer reviews the evidence and records a percentage and reason. Images remain
private and are never added to the public gallery. All phases need officer approval before the existing
final-repair verification can run; phase approval alone never marks an issue fixed or releases full payment.

Migration `20261213120000_work_order_phases.sql` adds three tables and one nullable issue marker.
`20261213123000_phase_handover_integrity.sql` preserves normal cascading issue deletion for linked
orders and prevents stale evidence reviews/submissions when requests wait on another officer's lock.
It does not change existing status enums, the full-payment trigger, existing rows, or quality ratings.
Database functions lock each order and audit every phase mutation in its transaction. Supabase `pg_cron`
runs `civic_phase_expire()` every minute, independently of browsers. The existing overdue endpoint and
authenticated screen refresh also enforce cutoffs. Scheduler precision is one minute; write paths
reject late evidence immediately. Only jobs with phases are eligible for automatic phase stopping.

Stopped orders retain their history as `cancelled` internally, and appear as **Unfinished** in crew
screens and the officer's new highest-priority Unfinished filter. The original issue severity is preserved.
Officer queue priority is unfinished → phases past due → timely phase evidence awaiting review → normal queue.

Before reassignment, the officer inspects and finalizes cumulative completion with a recorded reason.
Partial settlement = agreed cost × (completion − starting completion) / (100 − starting completion),
rounded to currency precision. NGO jobs receive no partial payment. Release is a separate, audited
officer action; it records payment status, not a bank transfer. Zero-progress jobs receive zero.
The separate 0–100 completion score uses the same fraction of that contractor's assigned scope;
the existing 1–5 quality rating and Bayesian blend are unchanged.

A replacement organisation receives a linked work order on the same issue, starting at the confirmed
completion percentage, with the remaining original budget and a new manual phase schedule. A reason,
completed settlement review, and a different organisation are required. The issue and original contract
budget are not re-evaluated; each predecessor keeps its own evidence, settlement and completion score.

Database verification: `scripts/verify-phase-db.mjs` exercises atomic assignment, invalid plans,
cutoff/dry-run/idempotency, final-repair blocking, settlement, payment release, successor budget,
permissions, audit integrity and legacy repair compatibility in a transaction that is rolled back.
It requires a temporary installation of `pg` via `CIVICTRUST_TEST_TOOLS`, and `DATABASE_URL` from `.env`.
`--apply` applies this migration and records its version only after the assertions pass.
The live `scripts/smoke-phases.mjs` check uses temporary staff sign-ins, a real Gemini phase assessment,
officer review, the database scheduler with browser pages closed, proportional settlement, linked
reassignment, cross-contractor action denial, Bangla and phone layouts. Start a fresh production server
on port 3210 first; fixtures created directly in the test database bypass the admin cache invalidation.
The script removes its demo accounts, organisations, issues and private photos in `finally`; permanent
audit records remain and explicitly identify demo activity. Test-only `pg` and `playwright` are loaded
from `CIVICTRUST_TEST_TOOLS`; neither changes the application's dependencies.

The frontend can build against the server actions below. They are server-only and use the Supabase service connection; browser code must not import `db()` or expose secret keys.

## Officer actions

Import from `src/app/officer/actions.ts`:

- `getOfficerQueue({ status?, issueType?, wardId?, area?, limit?, offset? })`: each item includes `lat` and `lng` for the map (officer screens only) and `area_en` / `area_bn`, the OpenStreetMap area (suburb level, e.g. Lalmatia) recorded when the issue was reported. `area` filters on `area_en`. `offset` is a zero-based row offset; rows are ordered by severity descending, creation time, then ID. The officer screen loads the pilot queue in pages and applies its filters locally, avoiding a database round trip for each chip selection. Officer actions still refresh server data.
- `getIssueHistory(issueId)`: every audit entry for the issue and its work orders, oldest first (report, AI assessment, corrections, assignment, repair evidence, reviews, citizen feedback, payment, NGO offers). Includes names and comments, so officers only.
- `getIssueOffers(issueId)`: NGOs and volunteer groups that offered to fix the issue (`ngoName`, `note`, `createdAt`).
- `correctIssue({ issueId, reason, issueType?, visualClass?, severity? })`
- `createWorkOrder({ issueId, assigneeType, contractorId?, ngoId?, agreedCost?, deadline? })`
- `reviewRepairProof({ workOrderId, decision: "approved" | "rejected", reason })`
- `releaseWorkOrderPayment({ workOrderId })`
- `askAssistant({ question })`: "Ask CivicTrust" answer (`answer`, `tools`, `ms`, `model`, `lang`) from a Mastra agent with read-only tools (`src/lib/agent`). `get_accountability_graph` (Graph RAG) retrieves the part of the accountability graph a question is about (`src/lib/accountability-subgraph.ts`): seeds from an issue, work order, contractor/NGO, area, road or the flagged parts (none: the whole graph, at most 60 nodes), walked along area → issue → work order → contractor/NGO without turning back, plus repeat-failure relations and review flags. No coordinates, costs or citizen details. Questions are 3–500 characters; each answered question is written to the audit log as `assistant_question` with the tools used.

The actor name in the audit log is set on the server from the signed-in account; the browser does not send it.

`correctIssue` recomputes the severity breakdown with the corrected photo class. An explicit `severity` is stored as `severity_components.officer_score` and shown as the issue's severity; later duplicate reports do not overwrite it.

`createWorkOrder` calculates a deadline from the severity and stores the policy citation. Payment begins as `withheld`. It fails if the issue already has an open, in-progress or submitted work order; an earlier rejected order is cancelled when a new one is created.

`reviewRepairProof` decides a work order in `submitted` status: a repair the AI was unsure about, or an approved repair a citizen disputed. Approving makes payment `eligible` and marks the issue `fixed`; rejecting withholds payment and sends the issue back to `assigned` so the crew can resubmit.

`releaseWorkOrderPayment` only succeeds when the work order is approved, its latest repair proof is approved (by the AI or an officer), and the issue is `fixed` or `confirmed`, not `disputed`. A database trigger enforces the same rule.

## Contractor and NGO actions

Import from `src/app/contractor/actions.ts`:

- `getContractorWorkOrders(contractorId, status?)`
- `getNgoWorkOrders(ngoId, status?)`
- `submitRepair(formData)`

NGO only, from `src/app/ngo/actions.ts`: `offerToHelp({ issueId, ngoId, note? })` records that the group can fix an open, unassigned issue. Repeating it is a no-op (`alreadyOffered: true`). The officer sees the offers in the issue detail and decides by assigning.

The repair form must contain `photo`, `workOrderId`, `lat`, `lng`, `capturedAt` (ISO 8601) and `locationSource`: `gps` for a measured fix, `site` when the "work site" demo option sent the issue's own coordinates. A `site` repair is recorded as such and can be rejected or sent to an officer, but is never approved automatically, so payment can't unlock on an unmeasured location. The service checks file type and size, photo freshness, capture time after work-order creation, distance within 15 metres, and Gemini before/after verification against the issue's first citizen photo. Results:

- `rejected`: a hard check failed, or the AI is confident the location differs or the problem is not fixed. Payment stays `withheld`; the crew can submit again on the same work order.
- `approved`: the AI is confident it is the same place and the problem is resolved. Payment becomes `eligible` and the issue is `fixed`.
- `needs_review`: the AI says partial or unclear, has low confidence, or was unavailable. The work order moves to `submitted` and waits for `reviewRepairProof`; the crew cannot resubmit meanwhile.

## Citizen actions

Import `submitReport`, `syncQueuedReport`, `submitFeedback`, `rateContractor`, and `getIssueRating` from `src/app/citizen/actions.ts` (client forms can also import `uiRateContractor` and `uiSyncQueuedReport` from `src/app/actions/ui.ts`).

`locationSource` is `gps`, `pin` (must be inside the pilot area) or `demo`. A `demo` report skips the photo-age check, so its coordinates must be one of the four spots in `src/lib/demo-spots.ts`; any other point returns `outside_area`.

Repair review (`reviewRepairProof`), citizen confirm/dispute (`submitFeedback`) and payment release use conditional updates: only the first of two simultaneous or repeated requests changes the record and writes an audit entry; the second gets an error ("already decided" / "already released").

`syncQueuedReport(formData)` (and `uiSyncQueuedReport(formData)`) provides non-redirecting, idempotent submission for browser offline queues (e.g. IndexedDB). In addition to the standard `submitReport` `FormData` fields (`photo`, `lat`, `lng`, `accuracy`, `capturedAt`, `locationSource`, optional `gpsLat`/`gpsLng`/`gpsAccuracy`), it accepts:
- `clientReportId` (required UUID): deduplicates retries via `(reporter_user_id, client_report_id)` so a dropped connection after server persistence returns `{ ok: true, kind: "already_synced", issueId }` without re-running Gemini or creating a duplicate report.
- `queuedAt` (optional ISO 8601 datetime): when set, photo freshness validates both capture-to-queue (`<= 30 min`) and queue-to-sync (`<= 24 h`) instead of capture-to-now (`<= 30 min`), and logs `queued_offline: true` and `queued_at` in `audit_log`.
- Browser cache expiry (1 day): offline-queued items expire after 24 hours (`OFFLINE_QUEUE_TTL_MS` in `src/lib/offline-report-rules.ts`). Frontend should prune expired items on load and before syncing via `isOfflineItemExpired(queuedAt)`, and any expired item sent to the server returns `{ ok: false, retryable: false, error: "too_old" }` so the client deletes it from cache.
- Return type `SyncReportResult`: `{ ok: true, kind: "created" | "merged" | "already_synced", issueId }` or `{ ok: false, retryable: boolean, error, detail? }` (`retryable` is `true` for `"ai_busy"` and `"generic"`, `false` for `"too_old"`, `"bad_file"`, `"not_civic"`, `"outside_area"`, and `"sign_in"`).

`submitFeedback({ issueId, verdict, rating?, comment? })` accepts `confirmed` or `disputed`. It works only when the issue is `fixed`, and only for a citizen who reported it. Confirmation moves the issue to `confirmed`. A dispute moves it to `disputed`, puts the work order back to `submitted` for officer review, and withholds payment; if payment was already released, the dispute is still recorded and counted on the scorecard.

`startWorkOrder({ workOrderId })` (`src/app/contractor/actions.ts`; client: `uiStartWork`) lets the signed-in contractor or NGO mark its own `open` work order as started. The work order becomes `in_progress`, the issue moves from `assigned` to `in_progress`, and `work_started` is written to the audit log and shown in the public update log. It works only once, while the order is open.

`rateContractor({ issueId, rating, lowRatingReason?, comment?, lat, lng, accuracyM })` lets anyone signed in rate the latest approved work order of a `confirmed` issue once (1–5 stars), within 14 days of confirmation. Contractor accounts can't rate, and NGO staff can't rate a job their own NGO did; the role and organisation come from the signed-in staff account, never from the browser. The rater's device GPS fix (`lat`, `lng`, `accuracyM`) must place them within 100 m of the issue even in the worst case, distance plus accuracy (`RATING_MAX_DISTANCE_M` in `src/lib/rating-math.ts`); only the distance and accuracy are written to the audit log, never the location. Ratings of 1–2 stars require `lowRatingReason` (`"not_fixed" | "poor_quality" | "site_left_messy" | "too_slow"`). Choosing `"not_fixed"` or giving 1–2 stars against an AI preliminary score >= 4 flags the rating for officer review (`flaggedForReview: true`) and logs `contractor_rated` in the audit log.

`getIssueRating(issueId)` returns the current `WorkOrderRatingSummary` (Bayesian blended `rating`, `aiModel`, `aiNotes`, `aiScoredAt`, and `viewer` eligibility `{ hasRated, rating, canRate, cannotRateReason, maxDistanceM }`, where `cannotRateReason` can also be `"contractor_account"` or `"own_work"`) or `null` if no approved work order exists. The distance rule is checked when the rating is sent.

## Bayesian rating and AI preliminary score

Pure math lives in `src/lib/rating-math.ts` (`computeBayesianRating`), combining the AI preliminary score (1.00–5.00) with citizen ratings (1–5 stars) via `w = 0.88 * n / (n + 1)` (converging to 88% citizen / 12% AI):

- `unrated`: `n = 0`, no AI score (`score: null`).
- `ai_predictive`: `n = 0`, AI score present (`isPredictive: true`, warns that the estimate may not be accurate until citizens rate the repair).
- `early_citizen`: `n = 1..2`, early citizen blend (`isPredictive: false`, much more accurate than AI alone).
- `citizen_backed`: `n = 3..9`, mostly citizen-based and accurate.
- `high_confidence`: `n = 10+`, strongly citizen-driven (approaching the 88% citizen / 12% AI weight split).

During `submitRepairProof()`, the existing Gemini vision repair verification (`verifyRepairPhotos`) also returns a 1–5 `repair_quality_score` when the location matches and the issue is resolved or partially resolved. When the verdict is `approved` or `needs_review`, `recordAiPreliminaryScore()` (`src/lib/ratings.ts`) automatically persists that preliminary score on `work_orders` and logs `ai_preliminary_score_recorded` to `audit_log`. Future in-process vision/ML models (such as YOLOX) can call `recordAiPreliminaryScore()` directly.

## Public actions

Import from `src/app/public/actions.ts`:

- `getPublicWardStats()`: per official ward; while no ward boundaries are loaded, per OpenStreetMap area instead (rows with a negative `ward_id`, name `null` for issues without a recorded area).
- `getPublicContractorScorecards()`: returns each contractor's job counts (`assigned_count`, `approved_count`, `rejected_count`, `disputed_count`, `on_time_count`, `on_time_rate`), `ai_rating_avg`, `ai_rated_jobs`, `citizen_rating_avg`, `citizen_rating_count`, and the computed `rating` (`BayesianRatingResult` with `tier`, `isPredictive`, and bilingual `labelEn`/`labelBn`/`messageEn`/`messageBn`).
- `getPublicWorkOrderRating(workOrderId)`: returns the `WorkOrderRatingSummary` for a single work order with no citizen PII.

- `getPublicIssues(limit?)`: every reported problem, newest first, with `issue_type`, `place` (`road` name, `area` `{ en, bn }` from OpenStreetMap, and nearest named school/hospital within 500 m as `landmark`), `stage` (`reported`, `assigned`, `fixed`, `confirmed`, `disputed`), `report_count`, and the `reported_at`, `assigned_at` and `fixed_at` dates.
- `getPublicLog(limit?)`: plain-language update log, newest first. Each entry has `kind` (`reported`, `assigned`, `fixed`, `not_accepted`, `overdue`, `disputed`, `confirmed`), `verified_by` (`ai` or `officer` for fixes), the time, the issue's type and place, and the audit record `id`.

Both return no coordinates, reporter names, comments, costs or AI internals. The log is read from the hash-chained audit log, so it updates by itself with every workflow action; rejected or unsure repair attempts and internal actions (AI scores, overrides, payments) are not shown. The mapping rules are in `src/lib/public-log-rules.ts` with tests.

The ward stats and scorecards call the database functions `ward_stats()` and `contractor_scorecards()`. `on_time_rate` is the share of due jobs whose approved repair was submitted by the deadline; unfinished jobs past their deadline count as late. It is `null` when no job is due yet.

## Audit actions

Import from `src/app/audit/actions.ts`:

- `getAuditChainStatus()`
- `getAuditEntries({ entity?, entityId?, limit? })`

The chain status returns the total number of records and the first broken record ID, or `null` when the chain is intact. Officers get full entries; every other role gets citizen names replaced with "Citizen" and comments hidden.

## Overdue check

`GET /api/automation/overdue` (`src/app/api/automation/overdue/route.ts`) runs the daily overdue check, scheduled by Vercel Cron (`vercel.json`) or the n8n workflow in `automation/n8n`:

- Authentication: `Authorization: Bearer <CRON_SECRET>`. Without a secret of at least 16 characters configured, it returns 503; a missing or wrong one returns 401.
- It finds work orders past their deadline whose status is not `approved` or `cancelled`, and writes one `work_order_overdue` audit entry per work order (payload: `issue_id`, `deadline`, `hours_late`, `assignee_type`). Orders already recorded are skipped, so repeated runs are safe.
- `?dry_run=1` returns the same counts (`overdue`, `to_record`) and writes nothing.
- The public update log shows these entries as "overdue"; the officer queue flags such issues "Past deadline" (review and payment flags take precedence).

## MCP endpoint

`POST /api/mcp` (`src/app/api/mcp/route.ts`) is a read-only MCP server over Streamable HTTP for AI assistants. It is separate from the server actions above and from the demo-role cookie:

- Authentication: `Authorization: Bearer <MCP_AUTH_TOKEN>`. Without a token of at least 32 characters configured, it returns 503; a missing or wrong token returns 401. Requests that send an `Origin` header must match `MCP_ALLOWED_ORIGINS`.
- Stateless JSON responses only: `GET`, `DELETE` and `OPTIONS` return 405. Bodies over 16 KB are rejected; each server process allows 60 requests per minute and 4 at once.
- Tools: `list_issues`, `get_issue_timeline`, `search_repair_policy`, `get_contractor_scorecards`, `get_impact_summary`, `verify_audit_chain`. Inputs and outputs are Zod schemas in `src/lib/mcp/contracts.ts`; the output schemas strip every unlisted field, so no coordinates, photos, names, comments, costs or AI internals are returned.
- Adapters in `src/lib/mcp/services.ts` reuse `listOfficerQueue` (with `minSeverity` and `excludeRejected`), `listPublicIssues`, `listIssueHistory` filtered through `publicEvent`, `searchPilotPolicy` (`src/lib/policy.ts`, shared with work-order deadline citations), `listContractorScorecards`, `computeKpis` and `verifyAuditChain`. No tool writes to the database or the audit log.
- `list_issues` matches `area` as a whole name, ignoring case (`lalmatia` finds `Lalmatia`). `Dhanmondi` (English or Bangla) means the whole pilot area: every issue inside `PILOT_BOUNDS`, whatever smaller area it is recorded under.
- Tool errors return an `isError` result. An unknown or non-public issue ID gets a specific "not found" message; any other failure gets a generic message, so raw database or provider errors are never sent to the client.

Setup, client configuration and verification: [`../Docs/MCP_GUIDE.md`](../Docs/MCP_GUIDE.md).

## Open311 endpoint

`GET /api/open311/v2/…` exposes bearer-authenticated GeoReport v2 reads in JSON and XML. The contract covers discovery, service catalogue and definitions, request lists and detail, filters, opt-in extensions, and error responses.

[Open311 API contract and examples](../Docs/OPEN311_GUIDE.md)

## Database migration

`supabase/migrations/20261018000000_preliminary_workflow.sql` adds:

- `work_orders.agreed_cost`
- `work_orders.payment_status`
- `work_orders.payment_released_at`
- payment release enforcement
- repair distance calculation
- contractor scorecard aggregation

`supabase/migrations/20261018120000_workflow_fixes.sql` adds officer review fields on `repair_proofs`, map coordinates on `issues`, the dispute-aware payment gate, the on-time rate fix, and closes the new functions to browser roles.

`supabase/migrations/20261018130000_fix_lat_lng_shadowing.sql` renames those coordinates to `issues.location_lat`/`location_lng` (the queue still returns them as `lat`/`lng`). Columns named `lat`/`lng` had shadowed the parameters of `nearby_open_issues()` and `repair_distance_to_issue()`, so every distance came out as 0 m.

`supabase/migrations/20261018140000_scorecard_keeps_failed_jobs.sql` links each citizen dispute to its work order and keeps reassigned (cancelled) jobs on the original contractor's scorecard: they count as assigned, and as rejected if their last repair was rejected.

Apply them with the Supabase CLI after starting or linking the target database:

```bash
pnpm exec supabase db push
```

The local migration has not been applied automatically by the application. Run the command above before using the new workflow against the database.

## Report pipeline timing and measurements

`submitReport` runs the AI steps inside a 50 s budget (the page allows 60 s): photo analysis up to 30 s, each duplicate comparison up to 12 s, explanation up to 10 s per provider. Gemini calls have no automatic retries. A failed or timed-out analysis returns `{ error: "ai_busy" }` (shown as "The AI is busy right now…") and is recorded as `report_failed`; a failed duplicate comparison files the report as a new issue; a failed explanation leaves the breakdown to explain the score.

The `issue_assessed` and `report_merged` audit entries carry `timing` (total and per step, in ms), `explanation_provider` (`openai`, `groq`, `glm`, `ollama` or `null`) and duplicate-check counts. `pnpm kpi` turns these into the §8 measurements; `pnpm eval:photos <folder>` measures accuracy on a labelled photo set.

`supabase/migrations/20261019120000_areas_and_ngo_offers.sql` adds `issues.area_en` / `area_bn`, the `area_stats()` function and the `ngo_offers` table (RLS on, server role only). `pnpm backfill:areas` fills the area for issues reported before it existed.

`supabase/migrations/20261128120000_contractor_ratings.sql` adds `work_orders.ai_preliminary_*` columns, the `contractor_ratings` table (RLS on, server role only, one rating per citizen per work order, 1–2 star reason constraint), and updates `contractor_scorecards()` to include `ai_rating_avg`, `ai_rated_jobs`, `citizen_rating_avg`, and `citizen_rating_count`.

`supabase/migrations/20261214120000_policy_contextual_hybrid.sql` adds `policy_chunks.context` / `context_model` (the generated chunk context and the provider:model that wrote it), a weighted full-text column over title, context and content, and `match_policy_chunks_hybrid(query_text, query_embedding, match_count)`: vector and keyword rankings fused by reciprocal rank fusion (k = 60). `searchPilotPolicy` uses it and falls back to `match_policy_chunks` (unchanged) when the function is missing; its results keep the same fields. With `{ rewrite: true }` (used by `search_repair_policy`, so by MCP and the assistant) a text model (OpenAI, else Groq; 4 s limit) also rewrites the question into English search keywords (`src/lib/ai/query-rewrite.ts`); the original and the rewrite are searched and their rankings fused, and a failed rewrite searches only the original. Deadline citations do not rewrite. Run `pnpm seed:policy` after applying it.

`supabase/migrations/20261128140000_offline_report_queue.sql` adds `reports.client_report_id` (unique per `reporter_user_id` when non-null) and `reports.queued_at` for idempotent offline report syncing.
