# Phased-work verification — 13 December 2026

Implemented on `backend-dev`, using the existing Next.js, Supabase and Gemini stack, and since merged into `main`.
The app was tested as a local production build against the configured Supabase database.
Application deployment and Git push were not performed.

## Results

- 187 unit tests passed; ESLint, TypeScript checking and production build passed.
- 34 transactional database assertions passed. These cover invalid plans, duplicate evidence,
  officer review, cutoff/dry-run/idempotency, blocked premature final repair/payment, proportional
  settlement, duplicate payment rejection, handover restrictions, remaining budget, completion
  scoring, RLS/function permissions, normal cascading deletion, legacy repair/payment compatibility
  and audit-chain integrity. Fixtures are rolled back. Existing application rows and the definition
  of the original full-payment gate were fingerprinted before/after and remained unchanged.
- 20 live browser assertions passed with temporary officer and contractor accounts. The test used
  the real sign-in screens, server actions, database and Gemini vision; no AI response was mocked.
- Both additive migrations were applied and recorded: `20261213120000` and `20261213123000`.
- The database cutoff job runs every minute. The live test closed all browser pages and verified
  that the database scheduler independently stopped the overdue demo job.
- Temporary accounts, organisations, issues, linked orders and private photos were removed after
  the final test. Append-only audit records intentionally remain and identify the demo activity.

## Live demo scenario

1. Sign in as an officer and two different contractor organisations.
2. Assign a clearly labelled demo issue for ৳100,000 with two manually defined phases.
3. Submit a fresh test photo with emulated on-site GPS through the assigned contractor's screen.
   A real vision assessment is stored for officer review.
4. Attempt the same phase action using the other contractor's authenticated session: refused.
5. Record an explicitly labelled demo officer assessment of 40% completion.
6. Move only this fixture's second cutoff into the past and close every browser page. Verify the
   scheduler stops the job, blocks further work, and exposes it in the urgent Unfinished category.
7. Confirm 40% through manual settlement review and release the recorded ৳40,000 partial payment.
8. Assign a different organisation to the same issue, preserving severity and carrying forward
   40% starting completion and ৳60,000 remaining budget.
9. Check the replacement workspace, officer-only access, public completion score column, Bangla
   phase screen and 390-pixel phone layout.
10. Delete the entire demo chain and verify account/photo cleanup.

## Interpretation and operating rules

Vision percentages are estimates, not measurements of physical construction. On the unchanged
sample image, different configured fallback models returned different completion estimates
(including 0% and 40%). No result automatically approved progress or payment. The mandatory officer
review and reason are therefore essential. The browser test uses emulated GPS and a phone viewport;
it does not establish physical-device GPS accuracy or field estimation accuracy.

Phase targets are cumulative. Thresholds are due ± an officer-selected duration; early evidence is
accepted. One month means 30 elapsed days. Pending reviews do not extend the late cutoff. The
scheduler checks every minute, while submission endpoints reject late evidence immediately.

Full repair closure/payment still uses the original verification gate. Partial settlements are
separate, audited records and do not mark an issue fixed. The separate 0–100 completion score
credits only the current contractor's assigned scope; existing 1–5 quality ratings are unchanged.

Contracts and repeatable test commands: [backend contract](../web/BACKEND_CONTRACT.md#phased-work-and-unfinished-handovers).

## Date-only assignment form follow-up

21 focused browser checks passed for date-only inputs, automatic last-phase deadline and 100% target,
sequential phase entry, immediate errors for earlier/equal dates, blocked submission, updated task
deadlines, changed phase counts, a one-phase plan, end-of-day Bangladesh serialization in a UTC
browser, Bangla errors and removal of the requested helper line. No database changes were needed.
