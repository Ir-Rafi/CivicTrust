# CivicTrust: a guide for your first day in the code

This guide assumes you have never seen this project. It explains what the app does, how the parts fit together, and what happens in the code when someone uses it.

It was written by reading the source code, not from memory of how it was planned.

- Blocks labelled **Output** were produced by running the project's own functions with the inputs shown.
- Everything else describes what the code says it does. No AI provider was called while writing this.
- Section 14 lists places where the code, its comments and the policy text disagree.

**Short on time?** Read sections 1 to 5. That is enough to find your way around.

| Understand the app | Go deeper | Work on it |
|---|---|---|
| [1. What the app does](#1-what-the-app-does) | [6. Roles and sign-in](#6-roles-and-sign-in) | [12. Run it on your machine](#12-run-it-on-your-machine) |
| [2. The big picture](#2-the-big-picture) | [7. The rules, with real numbers](#7-the-rules-with-real-numbers) | [13. Where to make common changes](#13-where-to-make-common-changes) |
| [3. Where things live](#3-where-things-live) | [8. The database](#8-the-database) | [14. Things that may surprise you](#14-things-that-may-surprise-you) |
| [4. The pattern every feature follows](#4-the-pattern-every-feature-follows) | [9. How AI is used](#9-how-ai-is-used) | [15. Glossary](#15-glossary) |
| [5. One pothole, start to finish](#5-one-pothole-start-to-finish) | [10. Phased work](#10-phased-work) | |
| | [11. Other ways in](#11-other-ways-in) | |

---

## 1. What the app does

A citizen photographs a street problem, such as a pothole. The app then:

1. uses AI to check that the photo shows a real civic problem and what kind it is;
2. works out an urgency score from 1 to 10 with a visible formula;
3. lets a ward officer assign the repair to a contractor or an NGO, with a deadline;
4. checks the crew's "after" photo before the job can be approved;
5. keeps the payment locked until the repair is approved;
6. lets the citizen confirm or dispute the repair;
7. records these steps in a log that shows if someone tampers with it.

The central idea: **no approved proof of repair, no payment.**

The pilot area is Dhanmondi, Dhaka. The interface is in Bangla (the default) and English.

## 2. The big picture

```mermaid
flowchart LR
  B["Browser<br/>pages and forms"] --> N["Next.js app<br/>web/"]
  N --> D[("Supabase<br/>database, sign-in, photos")]
  N --> G["Gemini<br/>looks at photos"]
  N --> T["OpenAI, Groq, GLM, Ollama<br/>write text"]
  N --> M["ML service<br/>ml-service/"]
  N --> O["OpenStreetMap lookup<br/>area names"]
  C["Daily scheduler"] --> N
```

There are two programs in this repository:

| Program | Language | Job |
|---|---|---|
| [`web/`](../web) | TypeScript, Next.js 16, React 19 | The whole product: pages, rules, database access, AI calls |
| [`ml-service/`](../ml-service) | Python, FastAPI | Blurs faces and number plates, and detects road damage. It stores nothing and has no database access. |

There is no separate backend server. The backend is the server-side part of the Next.js app.

The most important boundary is that **the browser never talks to the database directly**. Every read and write goes through the server, using `db()` from [`supabase/server.ts`](../web/src/lib/supabase/server.ts). The database backs this up: row-level security is on, with no rules that let a browser in.

## 3. Where things live

```text
web/
  src/app/          Pages, server actions and API routes (the URL structure)
  src/components/   What people see: forms, maps, panels
  src/lib/          The logic. Most of your reading will be here.
    ai/             Calls to AI providers
    auth/           Who you are and what you may do
    agent/          The officer's question-answering assistant
    mcp/  open311/  Read-only access for other software
  supabase/migrations/   Database tables, functions and triggers
  data/             The policy document and map data
  scripts/          Command-line tools
ml-service/         The Python image service
automation/         Optional n8n scheduler and Ollama tunnel
Docs/               Documentation
```

Two naming habits help a lot:

- **`*-rules.ts` and `*-math.ts` are pure logic.** They use no database or network, so they are the easiest files to read first and to test. `severity.ts` and `repair-verdict.ts` are pure too.
- **The file without the suffix does the real work.** For example, `phase-rules.ts` holds the calculations and `phases.ts` talks to the database.

## 4. The pattern every feature follows

Almost every button in the app follows the same path. Once you know it, you can trace any feature.

```mermaid
flowchart TD
  F["1. Form in the browser<br/>src/components"] --> W["2. UI wrapper<br/>src/app/actions/ui.ts"]
  W --> A["3. Server action<br/>checks who you are"]
  A --> L["4. Logic<br/>src/lib"]
  L --> S[("5. Database and AI")]
  L --> U["6. Audit log entry"]
  A --> R["7. Clear cached data<br/>so the screen updates"]
```

**Example: an officer corrects the AI.**

| Step | Code | What happens |
|---|---|---|
| 1 | `OverrideForm` in [`officer-forms.tsx`](../web/src/components/officer/officer-forms.tsx) | Checks that a field and a reason were filled in |
| 2 | `uiCorrectIssue` in [`ui.ts`](../web/src/app/actions/ui.ts) | Turns a thrown error into `{ ok: false, error }` |
| 3 | `correctIssue` in [`officer/actions.ts`](../web/src/app/officer/actions.ts) | Confirms the user is a signed-in officer and takes their name from the account |
| 4 | `overrideIssue` in [`workflow.ts`](../web/src/lib/workflow.ts) | Validates the input, recalculates the score and saves it |
| 5 | `audit()` in [`audit.ts`](../web/src/lib/audit.ts) | Records the old value, new value, reason and officer |

**Why does step 2 exist?** Next.js hides the text of server errors in production. The wrapper returns the message as ordinary data, so the user can read "issue already has an active work order" instead of a generic failure.

**The rule to remember:** the browser can send any value it likes. The server never accepts a role, user ID or organisation ID from it. Those always come from the signed-in account.

### Caching, briefly

Public pages reuse recent results instead of querying the database each time. The cached reads are in [`cached-reads.ts`](../web/src/lib/cached-reads.ts), and each has labels called tags. After a change, the action expires the matching tags so the next read is fresh. If you add a write and the screen shows old data, a missing `expireTags(...)` call is the first thing to check.

## 5. One pothole, start to finish

We will follow one report through the code. The people and places are invented; the rules and the scores are real.

```mermaid
stateDiagram-v2
  [*] --> reported: AI less than 70% sure
  [*] --> verified: AI at least 70% sure
  reported --> assigned: officer assigns
  verified --> assigned: officer assigns
  assigned --> in_progress: crew starts
  assigned --> fixed: repair approved
  in_progress --> fixed: repair approved
  fixed --> confirmed: citizen agrees
  fixed --> disputed: citizen disagrees
  disputed --> fixed: officer approves
  disputed --> assigned: officer rejects
```

### Step 1. Rahima reports a pothole

Rahima signs in with Google, takes a photo and presses submit.

**In the browser** ([`report-form.tsx`](../web/src/components/citizen/report-form.tsx)): the photo is shrunk to at most 1024 pixels on its long side. Redrawing the image also removes hidden data such as embedded GPS. The form gets the location from the device, or from a pin on the map.

**On the server**, `submitReport` checks that she is signed in, then calls `submitCitizenReport` in [`reports.ts`](../web/src/lib/reports.ts). That function is the heart of the app. In order, it:

1. **Checks the file.** JPEG, PNG or WebP, up to 4 MB.
2. **Checks the photo is recent.** At most 30 minutes old. Reports queued offline have their own rule (section 7), and the built-in demo spots skip this check.
3. **Asks Gemini what is in the photo.** The answer has a fixed shape: issue type, seriousness, confidence and a one-sentence description.
4. **Stops if it is not a civic problem.** The photo is not saved; the rejection is logged.
5. **Looks up the surroundings.** A database function finds the nearest road, school and hospital.
6. **Looks for duplicates.** Are there open issues of the same type within 25 metres?
7. **Saves the original photo privately** and asks the ML service for a blurred copy.
8. **Calculates the score** and asks a text model to explain it in Bangla and English.
9. **Saves the issue and the report**, and writes to the audit log.

Suppose Gemini says "severe pothole". The road is a secondary road and a school is 150 metres away:

```text
What the photo shows   severe          6
Road importance        secondary       1
Near a school          150 m           1.5
Extra reports          none            0
Days open              0               0
                                 total 8.5
```

**Output** of `computeSeverity`: score **9**. `deadlineHoursFor(9)` gives **48 hours**, band `critical (8-10)`.

Notice the split. **The AI judges the photo; ordinary code calculates the score.** The text model only explains a score that already exists.

**What if the AI is down?** If Gemini fails, nothing is stored except a log entry, and Rahima is told the AI is busy. The app does not invent a result. If only the explanation fails, the report is still saved and Gemini's description is used as the English text.

### Step 2. A neighbour reports the same pothole

Karim reports it too. The server finds Rahima's issue within 25 metres and asks Gemini to compare the two photos. If Gemini answers "yes, same problem" with at least 60% confidence, Karim's report is added to the existing issue and the score is recalculated.

If the comparison fails, his report becomes a new issue. A possible duplicate is better than a lost report.

### Step 3. The officer assigns the job

The officer opens the queue at `/officer` and assigns a contractor with an agreed cost. `assignWorkOrder` in [`workflow.ts`](../web/src/lib/workflow.ts):

- refuses if the issue is closed or already has an active work order;
- sets the deadline from the severity score, unless the officer supplied one;
- finds the matching policy passage to cite as the reason;
- creates the work order with payment **withheld**.

The deadline comes from code, not from AI. The policy search only provides the citation, so assignment still works if that search is offline.

### Step 4. The contractor uploads proof

The crew marks the job as started, repairs the pothole and uploads an "after" photo. `submitRepairProof` runs three factual checks first:

| Check | Rule |
|---|---|
| Is the photo recent? | At most 30 minutes old |
| Was it taken after the job was created? | Yes |
| Is it the right place? | Within 15 metres of the report |

Only if all three pass does Gemini compare the before and after photos. Then one small function, `decideRepairVerdict` in [`repair-verdict.ts`](../web/src/lib/repair-verdict.ts), makes the decision.

**Output** of `decideRepairVerdict`:

| Situation | Verdict |
|---|---|
| All checks pass; AI is 90% sure it is the same place and fixed | `approved` |
| Photo taken too far away | `rejected` |
| AI is 90% sure it is **not** fixed | `rejected` |
| AI says fixed, but is only 50% sure | `needs_review` |
| AI says partly fixed | `needs_review` |
| AI is unavailable | `needs_review` |
| Location was not measured (the "work site" demo option) | `needs_review` |

The principle: **when the machine is unsure, a person decides.** A failed AI call never approves a repair.

| Verdict | Work order | Payment | What happens next |
|---|---|---|---|
| `approved` | approved | eligible | Issue becomes `fixed` |
| `needs_review` | submitted | withheld | An officer approves or rejects it |
| `rejected` | rejected | withheld | The crew can try again |

### Step 5. Rahima confirms or disputes

Only someone who reported the issue can answer, and only while it is `fixed`.

- **Confirm:** the issue becomes `confirmed`. People near the site can then rate the work.
- **Dispute:** the issue becomes `disputed`. If the money has not been released, the job returns to the officer and payment is withheld again. If it has, the dispute is still recorded.

### Step 6. The officer releases payment

`releasePayment` requires an approved work order, an `eligible` payment, and an issue that is `fixed` or `confirmed`. The database has its own trigger, `enforce_payment_gate`, that applies the gate again. A mistake in the TypeScript alone cannot release the money.

Two details to know:

- Citizen confirmation is **not** required before payment. An open dispute blocks it.
- "Released" is a status in the database. **No real money moves**; there is no bank connection.

## 6. Roles and sign-in

| Role | Signs in with | Can do |
|---|---|---|
| Public | Nothing | See the public pages |
| Citizen | Google | Report, confirm, dispute, rate |
| Officer | Email and password, or Google | Assign, correct the AI, review, release payment |
| Contractor, NGO | Email and password, or Google | Work on **their own** jobs |
| Admin | Email and password, or Google | Manage staff accounts and organisations |

Two questions are answered separately:

1. **Who are you?** `getAccount()` verifies the sign-in token.
2. **What may you do?** `getStaff()` reads the `staff_accounts` table on every request, so a deactivated account loses access immediately.

Both are in [`auth/server.ts`](../web/src/lib/auth/server.ts). The decisions are in [`auth/permissions.ts`](../web/src/lib/auth/permissions.ts).

A cookie called `ct_role` remembers which screen you chose, but it cannot grant power. **Output** of the permission functions:

| Situation | Result |
|---|---|
| Nobody signed in, cookie edited to say `officer` | `null` (no role) |
| Signed-in contractor, cookie edited to say `officer` | `contractor` |
| Crew account whose company was deactivated | `null` (no access) |
| Contractor 7 uploads proof for contractor 7's job | allowed |
| Contractor 7 uploads proof for contractor 8's job | refused |

## 7. The rules, with real numbers

### Urgency score: [`severity.ts`](../web/src/lib/severity.ts)

| Factor | Points |
|---|---|
| Photo shows | minor 2, moderate 4, severe 6 |
| Road | main +2, connecting +1, other 0 |
| Nearest school or hospital | within 200 m +1.5, within 500 m +0.5 |
| Extra reports | +0.5 each, at most +1 |
| Days open | +0.1 a day, at most +1 |

The total is rounded and kept between 1 and 10. Extra reports are capped so that a well-connected area cannot outvote a quiet one.

| Score | Time to repair |
|---|---|
| 8 to 10 | 48 hours |
| 5 to 7 | 7 days |
| 3 to 4 | 14 days |
| 1 to 2 | 30 days |

**Try it yourself.** From `web/`, with no keys or database:

```bash
pnpm exec tsx -e '
import { computeSeverity } from "./src/lib/severity.ts";
const result = computeSeverity({
  visualClass: "severe",
  context: {
    ward: null,
    road: { highway: "secondary", name: null, distance_m: 4 },
    nearest_school: { name: null, distance_m: 150 },
    nearest_hospital: null,
  },
  reportCount: 1,
  daysOpen: 0,
});
console.log(result.raw, result.score);
'
```

**Output:** `8.5 9`

### Photo age: [`offline-report-rules.ts`](../web/src/lib/offline-report-rules.ts)

If the phone is offline, the report waits in the browser and is sent later. **Output** of `checkReportFreshness`:

| Situation | Result |
|---|---|
| Online, photo 10 minutes old | accepted |
| Online, photo 45 minutes old | `too_old` |
| Queued 5 minutes after the photo, sent 6 hours later | accepted |
| Queued 5 minutes after the photo, sent 25 hours later | `too_old` |

Each queued report carries a unique ID, so sending it twice does not create two reports.

### Star rating: [`rating-math.ts`](../web/src/lib/rating-math.ts)

A repair starts with an AI estimate. Citizen ratings gradually take over, using `citizen weight = 0.88 × n ÷ (n + 1)`, where `n` is the number of ratings.

**Output** when the AI says 4 stars and citizens average 2:

| Citizen ratings | Citizen weight | Final score |
|---|---|---|
| 0 | 0% | 4.00 |
| 1 | 44% | 3.12 |
| 3 | 66% | 2.68 |
| 10 | 80% | 2.40 |

A rater must be signed in, near the site, within 14 days of confirmation, and cannot rate the same job twice. Contractors cannot rate, and an NGO cannot rate its own work.

### Photo privacy: [`privacy-rules.ts`](../web/src/lib/privacy-rules.ts)

Original photos stay private. A photo becomes public only if a blurred copy exists, the blur check passed **and** an officer approved it. **Output** of the privacy functions:

| Situation | Result |
|---|---|
| Face found with 90% confidence and blurred | `ready` for an officer to approve |
| Face found with only 50% confidence | `needs_review` |
| Gemini saw a person but the detector found nobody | `needs_review` |
| Blur service is not set up | `needs_review` |
| Ready, but no officer has approved it | not published |
| "Blurred" path points at the original photo | not published |

## 8. The database

It is PostgreSQL, hosted by Supabase, with two extensions: PostGIS for distances on a map and pgvector for searching text by meaning. The definitions are in [`supabase/migrations`](../web/supabase/migrations), applied in filename order. A later file can replace a function from an earlier one, so check for a newer version before you rely on what you read.

```mermaid
erDiagram
  issues ||--o{ reports : "has"
  issues ||--o{ work_orders : "is repaired through"
  contractors |o--o{ work_orders : "carries out"
  ngos |o--o{ work_orders : "carries out"
  work_orders ||--o{ repair_proofs : "is proved by"
  issues ||--o{ citizen_feedback : "receives"
  work_orders ||--o{ contractor_ratings : "is rated by"
```

**A report is not an issue.** A report is one citizen's photo. An issue is the actual problem. Five people reporting one pothole should give five reports and one issue.

Other tables: `staff_accounts` (roles), `roads`, `pois` and `wards` (map data), `policy_chunks` (searchable policy text), `ngo_offers`, the `work_order_phase*` tables, `workflow_examples` (labelled examples, kept apart from live data) and `audit_log`.

### The tamper-evident log

Each `audit_log` row stores a SHA-256 fingerprint of its own contents **plus the previous row's fingerprint**:

```text
row 1: fingerprint A = hash(row 1)
row 2: fingerprint B = hash(A + row 2)
row 3: fingerprint C = hash(B + row 3)
```

If someone changes row 2, its fingerprint no longer matches. The function `verify_audit_chain()` finds the first broken row, and the `/audit` page shows the result. Triggers also block updating, deleting and truncating the table.

This makes tampering **visible**, not impossible. Someone with full control of the database could remove the triggers and rebuild the whole chain.

## 9. How AI is used

| Job | Provider | If it fails |
|---|---|---|
| Recognise the problem | Gemini | Report is not saved; the user can retry |
| Compare possible duplicates | Gemini | Saved as a new issue |
| Compare before and after | Gemini | Goes to an officer |
| Explain the score in two languages | OpenAI, then Groq, GLM and Ollama | The score is still shown |
| Answer officers' questions | OpenAI, then Groq | The question gets an error |
| Find faces and plates | ML service (YuNet, YOLOv9) | Photo is held back from the public |
| Detect road damage | ML service (YOLOX) | Depends on the mode; see below |

OpenAI and Ollama are used only if they are configured. Default model names are in [`env.ts`](../web/src/lib/env.ts).

**Answers have a fixed shape.** The schemas in [`ai/schemas.ts`](../web/src/lib/ai/schemas.ts) tell the model what to return, and the reply is checked before it is used.

**Busy providers are handled in one place**, [`provider-pool.ts`](../web/src/lib/ai/provider-pool.ts). It can hold several keys and backup models. **Output** when the first key hits its limit:

```text
vision-1 with key-A   → rate limit, key-A rests
vision-1 with key-B   → "answer"
```

If backup Gemini models are configured and the first one is slow, the next is started alongside it and the first answer wins.

**Time is budgeted.** A report has 50 seconds for its AI steps, because the page is limited to 60. Later steps get less time if earlier ones were slow. **Output** of the budget:

| When | Time allowed |
|---|---|
| Photo analysis, at the start | 40 s |
| Duplicate check, starting after 35 s | 7 s |
| Duplicate check, starting after 44 s | 0 s (the explanation's time is protected) |

### Road-damage detection has three modes

[`road-damage-rules.ts`](../web/src/lib/road-damage-rules.ts) reads `YOLOX_MODE`:

- `off`: not used.
- `shadow`: runs and records its opinion, but **changes nothing**. This is the default once the service is configured.
- `active`: a repair can be approved automatically only if this detector agrees too.

Shadow mode lets the team measure a model before trusting it.

### The officer's assistant

Officers can ask questions such as "Which repairs are late?" The assistant ([`lib/agent`](../web/src/lib/agent)) has eight tools, and **all of them only read**. It cannot assign, approve or pay.

Code also checks its answers. If the model mentions an issue that its tools never returned, that line is removed. **Output** of `enforceCitations` when only issue 16 was looked up:

```text
Model wrote:   - #CT-16 is overdue.
               - #CT-99 is overdue.
Officer sees:  - #CT-16 is overdue.
```

### Searching the policy

The [policy document](../web/data/policy/pilot-sla-policy.md) is split into passages and stored. A search looks for matching meaning **and** matching words, then combines the two rankings. A passage that does well in both rises to the top. After changing the document, run `pnpm seed:policy` to rebuild the index.

## 10. Phased work

For larger jobs, an officer can split the work into 1 to 10 phases, such as 40%, then 70%, then 100%. The calculations are in [`phase-rules.ts`](../web/src/lib/phase-rules.ts).

- Each phase has a due date and a grace period. **Output:** due 10 January with 2 days' grace gives a cutoff of 12 January at the same time.
- The crew uploads evidence, AI estimates the progress, and **the officer sets the official percentage**.
- If a phase misses its cutoff, the plan stops and the work order is cancelled.
- The officer can then approve part payment and give the remaining work to a different organisation.

**Output** for a job worth 100,000 taka:

| | Starts at | Stops at | Budget | Share of own work done | Payment |
|---|---|---|---|---|---|
| First contractor | 0% | 40% | 100,000 | 40% | 40,000 |
| Second contractor | 40% | 70% | 60,000 | 50% | 30,000 |

The second contractor was responsible for the remaining 60% and completed 30 points of it, which is half.

Unlike the ordinary flow, the database changes for each step run inside one function (`civic_phase_*`), so they all succeed or all fail together. A scheduled database job (pg_cron) checks for missed cutoffs every minute, and the app checks too.

## 11. Other ways in

These routes are for other software, not people.

| Route | Purpose | Protection |
|---|---|---|
| `GET /api/health` | Shows what is configured and whether the database answers | None; never shows keys |
| `GET /api/automation/overdue` | Daily check for late jobs | `CRON_SECRET` |
| `POST /api/mcp` | Lets AI assistants read public-safe data | `MCP_AUTH_TOKEN` |
| `GET /api/open311/v2/…` | Lets city systems read issues in a standard format | `OPEN311_API_TOKEN` |

The overdue check logs each late job once, however often it runs. To see what it would do without writing anything:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  "http://localhost:3000/api/automation/overdue?dry_run=1"
```

More detail: [MCP guide](MCP_GUIDE.md) and [Open311 guide](OPEN311_GUIDE.md).

## 12. Run it on your machine

You need Node 24, pnpm and, for a local database, Docker.

```bash
cd web
nvm use                       # Node 24
pnpm install
cp .env.example .env.local    # then fill it in
pnpm db:start                 # local database; prints its URL and keys
pnpm seed:load                # load roads, schools and hospitals
pnpm seed:policy              # optional: needs Gemini plus Groq or GLM
pnpm dev                      # http://localhost:3000
```

If you were given a hosted database instead, skip `db:start`. **Ask before running `seed:load` on a shared database: it deletes and reloads the road and facility tables.**

What each setting unlocks:

| Setting | Needed for |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Anything that uses data |
| `SUPABASE_PUBLISHABLE_KEY` | Signing in |
| `AUTH_GOOGLE_ENABLED`, plus Google set up in Supabase | Citizen sign-in, and so submitting reports |
| `GEMINI_API_KEY` | Reports and repair checks |
| `OPENAI_API_KEY`, `GROQ_API_KEY` or `GLM_API_KEY` | Explanations; the assistant needs OpenAI or Groq |
| `PRIVACY_SERVICE_URL`, `PRIVACY_SERVICE_TOKEN` | Blurring and road-damage detection |

Never give a secret a name starting with `NEXT_PUBLIC_`. Next.js sends those values to the browser.

Create the first admin, who can then add everyone else at `/admin`:

```bash
STAFF_PASSWORD='at least 12 characters' pnpm staff add \
  --email you@example.com --name "Your Name" --role admin
```

Open `/api/health` to see what is configured. To run the image service, follow the [ML service guide](../ml-service/README.md).

### Before you commit

```bash
pnpm test && pnpm typecheck && pnpm lint && pnpm build
```

The unit tests need no keys or database: all 240 passed when this guide was written. They mostly cover the pure rules. The `smoke:*` and `eval:*` scripts call real services and use quota.

## 13. Where to make common changes

| I want to… | Start here | Also update |
|---|---|---|
| Change the scoring or deadlines | [`severity.ts`](../web/src/lib/severity.ts) | Its tests and the [policy document](../web/data/policy/pilot-sla-policy.md), then re-run `seed:policy` |
| Change when a repair is approved | [`repair-verdict.ts`](../web/src/lib/repair-verdict.ts) | Its tests and the policy document |
| Change a distance or time limit | [`geo.ts`](../web/src/lib/geo.ts) | The policy document, if it states the limit |
| Change text on screen | [`i18n.ts`](../web/src/lib/i18n.ts) | Both English and Bangla |
| Change what Gemini is asked | [`ai/gemini.ts`](../web/src/lib/ai/gemini.ts) | [`ai/schemas.ts`](../web/src/lib/ai/schemas.ts), if the answer's shape changes |
| Add an officer action | [`officer/actions.ts`](../web/src/app/officer/actions.ts) | `ui.ts`, an audit entry, and the cache tags |
| Change the database | A **new** file in `supabase/migrations` | Never edit a migration that has already been applied |

A good order for reading the code: `severity.ts`, `repair-verdict.ts`, `reports.ts`, then `workflow.ts`.

Next.js 16 differs from older versions. Read [`web/AGENTS.md`](../web/AGENTS.md) before writing Next.js code. In particular, anything that reads cookies or live data must sit inside `<Suspense>`.

## 14. Things that may surprise you

**Limits of the design**

- **Location and photo time come from the user's device.** The server checks the values it receives, but it cannot prove they are genuine. A modified client could send false ones.
- **The "days open" points do not grow by themselves.** The score is saved, and is recalculated only when a duplicate is merged or an officer makes a correction.
- **The ordinary workflow is not one database transaction.** Assigning, for example, makes several separate writes. A crash between them could leave a partial result. Conditional updates protect the main decisions, such as reviews and payment release, from double clicks.
- **Rate limits are kept in memory.** The MCP and Open311 limits apply to each running server process, not to the system as a whole.
- **Suspicious low ratings are flagged, but nothing acts on the flag yet.** `ratings.ts` saves `flagged_for_review`, and no other code reads that column.
- **An issue can have the status `rejected`, but no code was found that sets it.** Other code still checks for it.

**Where the policy document and the code disagree**

| The policy says | The code does |
|---|---|
| Photos are never public and blurring is planned | Blurring exists, and officer-approved blurred copies are public |
| Changing a deadline requires a reason | A custom deadline is accepted without one |
| Jobs over 7 days late go to a senior officer | No such step was found in the code |

**Outdated comments**

- `.env.example` says Google sign-in is only for staff. Citizens use it too.
- The first migration says there is no user sign-in. Later migrations add it.
- `ratings.ts` mentions a route, `/api/ml/repair-score`, that does not exist.
- `BACKEND_CONTRACT.md` gives photo analysis 30 seconds. The code allows 40.

**Local setup**

- `supabase/seed.sql` adds clearly labelled fictional organisations to a new database. Do not treat them as real.
- Ward boundaries are not included, so public figures are grouped by OpenStreetMap area instead.

## 15. Glossary

| Word | Meaning here |
|---|---|
| **Issue** | One real problem on the street |
| **Report** | One citizen's photo of an issue |
| **Work order** | A repair job given to a contractor or NGO |
| **Repair proof** | The "after" photo and the results of its checks |
| **Verdict** | `approved`, `rejected` or `needs_review` |
| **Withheld, eligible, released** | Payment locked, unlocked, and marked as paid |
| **Server action** | A function the browser can call that runs on the server |
| **Migration** | A file that changes the database structure |
| **Trigger** | Database code that runs by itself when a row changes |
| **Embedding** | Text turned into numbers, so that similar meanings can be found |
| **Audit log** | The record of what happened, who did it and when |
| **Shadow mode** | A model runs and is recorded, but does not affect decisions |
| **MCP** | A standard way for AI assistants to use tools |
| **Open311** | A standard format for sharing city service requests |

## Read next

- [README](../README.md): project overview and current status
- [Backend contract](../web/BACKEND_CONTRACT.md): exact inputs and outputs of each action
- [Web developer guide](../web/README.md): deployment and measurement tools
- [Test guide](../TEST.md): scenarios to check by hand
