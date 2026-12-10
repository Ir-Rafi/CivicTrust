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
- [ ] YOLOX road-damage detector — **code done, model not trained yet.** Done: RDD2022 prep with leakage-safe splits, YOLOX-Nano config, ONNX export with parity check, mAP@0.5 evaluation, `/v1/road-damage/detect`, migration (applied), shadow mode, repair agreement rule, model card (states it is not trained). Next: run `ml-service/yolox/train_rdd2022_colab.ipynb` on a GPU, report mAP@0.5 on the RDD2022 test split, confirm the RDD2022 licence, set the Render `ROAD_DAMAGE_MODEL_*` settings, keep `YOLOX_MODE=shadow`, then evaluate on held-out Dhaka photos before `active`
- [ ] Open311 (GeoReport v2) API
