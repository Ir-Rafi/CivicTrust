# Finals checklist

## Citizen

- [x] Sign in with Google; reports and confirmations linked to the account
- [ ] Rate the contractor after a confirmed repair — **backend done** (Bayesian rating, Gemini preliminary score, migration, `rateContractor` / `getIssueRating` / `uiRateContractor` / updated scorecards in `web/BACKEND_CONTRACT.md`); **frontend needed** (citizen rating UI, predictive badge & scorecard display); **ML optional** (custom YOLOX/vision score via `recordAiPreliminaryScore`)
- [ ] Offline report queue — **backend done** (idempotent `syncQueuedReport` / `uiSyncQueuedReport`, offline freshness & 1-day cache TTL `isOfflineItemExpired` / `OFFLINE_QUEUE_TTL_MS`, migration `20261128140000_offline_report_queue.sql` in `web/BACKEND_CONTRACT.md`); **frontend needed** (IndexedDB queue, auto-prune cache after 1 day, offline capture UI & auto-sync on reconnect)

## Ward officer

- [ ] Map clustering and hotspot heatmap
- [ ] Accountability graph with repeat-failure flags
- [ ] Assistant: issue and work-order numbers checked against tool results; fully Bangla answers

## Contractor and NGO

- [ ] "Work started" update

## Public

- [ ] Before/after gallery of checked repairs, with blurred photos

## Platform and AI

- [x] Staff sign-in (email or Google) with per-account permissions
- [x] Admin screen for accounts and organisations
- [ ] Face and number-plate blurring
- [ ] YOLOX road-damage detector
- [ ] Open311 (GeoReport v2) API
