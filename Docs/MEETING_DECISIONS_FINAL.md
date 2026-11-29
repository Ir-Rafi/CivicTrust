# CivicTrust: Meeting Minutes for Finals

## 1. Checking a repair before it counts as fixed

Every check must pass. A failed check rejects the repair, and an unsure result goes to an officer.

| Check | Rule | Status |
|---|---|---|
| GPS distance | After-photo taken within **15 m** of the issue | Built |
| GPS source | Measured by the phone only; a manual pin or demo location can't be approved automatically | Built |
| GPS accuracy | Accuracy **≤ 15 m** approves automatically; 15–25 m goes to an officer; worse is rejected | New |
| Time | Photo taken after the job was assigned and uploaded within **30 min** | Built |
| Photo (Gemini) | Same place, problem resolved, confidence ≥ 0.6 | Built |
| Road damage (YOLOX) | No pothole or crack left in the after-photo | Finals |
| Reused photo | The same or almost the same photo as an earlier upload is rejected | New |
| Citizen | Reporters confirm or dispute within **7 days**; a dispute goes to an officer | Built (7-day limit new) |

## 2. Contractor rating (1–5 stars) and Bayesian score

### a) AI preliminary score (1.0–5.0, predictive)

- During repair verification (`verifyRepairPhotos`), the Gemini vision model also assesses repair quality on a **1.0–5.0** scale when the location matches and the issue is resolved or partially resolved (future vision/ML models such as YOLOX can write to `recordAiPreliminaryScore()` in-process).
- Stored on `work_orders.ai_preliminary_rating` and logged in the audit chain (`ai_preliminary_score_recorded`).
- Shown in the UI with `isPredictive: true` when no citizen has rated yet, along with a clear note that it is a predictive AI estimate and may not be accurate until citizens rate the repair.

*(Separate operational evidence scorecard, 0–100 per job, planned for the accountability phase: Verification up to 40, On time up to 25, Lasting repair 90 days up to 25, Citizen outcome up to 10.)*

### b) Citizen rating: 1–5 stars

- **Anyone signed in except contractor accounts** can rate a **confirmed** repair once per work order, within **14 days** of confirmation (`contractor_ratings` enforces one rating per account per work order). NGO staff can't rate a job their own NGO did.
- The rater must be within **100 m** of the issue by phone GPS, counting the GPS accuracy (`RATING_MAX_DISTANCE_M`). Only the distance and accuracy go in the audit log, never the location.
- A rating of **1–2 stars** requires a structured reason: `not_fixed` / `poor_quality` / `site_left_messy` / `too_slow`.
- Choosing `not_fixed`, or giving 1–2 stars when the AI preliminary score is **4.0 or higher**, sets `flagged_for_review = true` so an officer can review it.

### c) Combining the two with a Bayesian blend (`rating-math.ts`)

**Final rating = ai_score × (1 − w) + citizen_avg × w**, where **w = 0.88 × n ÷ (n + 1)** and *n* is the number of citizen ratings (if no AI score exists, citizen ratings count for 100%). As citizen assessments grow, citizen weight approaches **88%** (within the 85–90% target) while keeping **12%** on the initial AI assessment (within 10–15%):

| Ratings (*n*) | Tier | Citizen weight (*w*) | AI weight | Display note |
|---|---|---|---|---|
| 0 (no AI) | `unrated` | — | — | Not yet rated |
| 0 (with AI) | `ai_predictive` | **0%** | **100%** | Predictive AI estimate — may not be accurate until citizens rate the repair |
| 1–2 | `early_citizen` | **44%–58.7%** | **56%–41.3%** | Early citizen rating blended with AI — much more accurate than AI alone |
| 3–9 | `citizen_backed` | **66%–79.2%** | **34%–20.8%** | Mostly based on citizen assessments and accurate |
| 10+ | `high_confidence` | **80%–88%** | **20%–12%** | Rated by 10+ citizens — strongly citizen-driven and reliable |

- AI preliminary scores guide the initial assessment and never overshadow citizen ratings once citizens start rating.
- One rating per citizen per work order is enforced in the database (`unique (work_order_id, citizen_user_id)`).
- A low rating that contradicts strong AI evidence (`ai_score >= 4.0`) or selects `not_fixed` is saved and flagged for officer review (`flagged_for_review`).
- Public scorecards also aggregate each contractor's `ai_rating_avg`, `citizen_rating_avg`, `citizen_rating_count`, and overall Bayesian `rating`.

## 3. Edge cases

| Case | What happens |
|---|---|
| No citizen rating | Shows predictive AI score only (`ai_predictive`, `isPredictive: true`, accuracy disclaimer), or `unrated` if no AI score exists |
| One rating | `early_citizen` tier: blends **44%** citizen rating with **56%** AI score |
| Rating contradicts evidence | Saved with `flagged_for_review = true`; an officer reviews it |
| Contractor account tries to rate | Refused |
| NGO staff rate their own NGO's job | Refused |
| Rater more than 100 m away, or GPS accuracy worse than 100 m | Refused, with the distance shown |
| AI unsure, officer approved | Counts as approved, with no penalty |
| GPS not measured, or poor accuracy | Can't be approved automatically; an officer reviews it |
| Road fails again after payment | Score lowered afterwards and flagged; the payment record stays |
| Dispute after payment released | Flagged for review |
| Job cancelled or reassigned | Not scored, unless it was already late |
| New contractor | No score yet; gets trial jobs |
| NGO jobs | Scored the same way, shown separately, no payment |

## 4. Accountability graph with repeat-failure flags

The graph links **issue → road segment / area → job → contractor → payment**.

| Flag | Rule |
|---|---|
| Repeat failure | Same road segment repaired again within **90 days** |
| High rejection | Rejection rate at least **2×** the area average (5 or more jobs) |
| Paid, then disputed | Payment released, issue disputed later |
| Often late | **30% or more** late jobs in the period |

Flags prompt a review. They are not accusations.

## 5. Assigning work by score

- When assigning, the officer sees contractors ranked by score, with job count, open jobs and flags.
- The officer decides. Choosing a lower-ranked contractor needs a reason, which goes in the audit log.
- New contractors get 1 in 5 recommendations until they have done 5 jobs.
- Contractors with many open or late jobs move down the list.

## 6. Changing contractors each period

The review happens **every 3 months** (monthly during the pilot).

| Result in the period | What happens |
|---|---|
| 75+ and no flags | Normal share of jobs |
| 60–74, or 1 flag | Warning |
| Below 60, or 2+ flags | Probation: recommended only when no one else is available |
| Probation two periods in a row | Admin may deactivate the contractor |

- No contractor gets more than **50%** of an area's jobs in a period.
- The system suggests; officers and the admin decide; every change goes in the audit log.

## 7. Transparency

- The formula, weights and thresholds are published in the pilot policy and kept in sync with the code, the same way as the severity rule.
- Contractors see their own score breakdown. The public sees the score, its parts and the number of jobs, never citizens' names.

## Open decisions

The remaining operational parameters below are still open for team sign-off:

1. **Decided**: Bayesian rating uses a 1–5 star scale where citizen weight follows `w = 0.88 × n / (n + 1)` (converging to 88% citizen / 12% AI); 0–100 evidence scorecard weights (40 / 25 / 25 / 10) remain to be finalized.
2. **Open**: Review period — 1 month or 3 months?
3. **Open**: Do NGO jobs count toward contractor changes?
4. **Decided**: Aggregate Bayesian ratings, tiers, and counts are public (citizen names and comments stay private).
