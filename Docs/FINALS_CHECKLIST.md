# Finals checklist

## Citizen

- [x] Sign in with Google; reports and confirmations linked to the account
- [ ] Rate the contractor after a confirmed repair — **backend done** (Bayesian rating, Gemini preliminary score, migration, `rateContractor` / `getIssueRating` / `uiRateContractor` / updated scorecards in `web/BACKEND_CONTRACT.md`); **frontend needed** (citizen rating UI, predictive badge & scorecard display); **ML optional** (custom YOLOX/vision score via `recordAiPreliminaryScore`)
- [ ] Offline report queue — **backend done** (idempotent `syncQueuedReport` / `uiSyncQueuedReport`, offline freshness & 1-day cache TTL `isOfflineItemExpired` / `OFFLINE_QUEUE_TTL_MS`, migration `20261128140000_offline_report_queue.sql` in `web/BACKEND_CONTRACT.md`); **frontend needed** (IndexedDB queue, auto-prune cache after 1 day, offline capture UI & auto-sync on reconnect)

## Ward officer

- [x] Map clustering and hotspot heatmap
- [ ] Accountability graph with repeat-failure flags
- [ ] Assistant: issue and work-order numbers checked against tool results; fully Bangla answers

## Contractor and NGO

- [ ] "Work started" update

## Public

- [x] Before/after gallery of checked repairs, with blurred photos — wired on `/public` (`listPublicRepairGallery` / `signedPublicDisplayUrl`, never exposes `photo_path`, PII, or exact GPS) with officer review/approval panel on `/officer` (`PrivacyReviewPanel`); approve a fixed issue's before/after pair in `/officer` to publish it

## Platform and AI

- [x] Staff sign-in (email or Google) with per-account permissions
- [x] Admin screen for accounts and organisations
- [x] Face and number-plate blurring — migration `20261129120000_photo_privacy_blur.sql` live, private original vs `display/...` blurred copy wired into `reports.ts` & `workflow.ts`, pinned MIT YuNet face + YOLOv9t-640 plate ONNX `ml-service` live (`privacy: true` on `civic-trust-sigma.vercel.app`), unit & runtime tests passing; manual QA on 20–30 real Dhaka photos (`ml-service/scripts/inspect_blur.py`) still to be completed before final release
- [x] YOLOX road-damage detector — **code & pipeline done** (`ml-service/yolox/` leakage-safe RDD2022 prep, YOLOX-Nano exp, ONNX parity export, mAP@0.5 eval, `/v1/road-damage/detect` with fail-closed SHA-256 weight/meta download, migration `20261204120000_yolox_road_damage.sql`, shadow mode, deterministic repair agreement gate, active-only officer boxes, model card, 135 web + 12 ML tests passing); **live model rollout pending** (apply migration, run RDD2022 GPU training/eval + held-out Dhaka eval, set Render `ROAD_DAMAGE_MODEL_*` env vars, verify shadow mode before flipping `YOLOX_MODE=active`)
- [ ] Open311 (GeoReport v2) API
