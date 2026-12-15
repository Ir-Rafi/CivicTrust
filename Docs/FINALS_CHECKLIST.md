# Finals checklist

The preliminary round was submitted on 20 November 2026; its checklist and requirements are kept in git history. Acceptance criteria for the whole product are in [`TEST.md`](../TEST.md).

## Citizen

- [x] Sign in with Google; reports and confirmations linked to the account
- [x] Rate the contractor after a confirmed repair — rating card on the citizen issue page (1–5 stars, reason required for 1–2 stars, optional comment, phone GPS checked within 100 m, AI estimate vs citizen-backed label) and a rating column on the public contractor scorecards; backend: Bayesian blend, one rating per account per job, 14-day window, contractors refused. Shown live only after a real repair is approved and confirmed
- [x] Offline report queue — with no connection, the report form saves the report on the phone (IndexedDB, tied to the signed-in account, only while the photo is under 30 minutes old); a "Waiting to send" panel on `/citizen` lists saved reports, sends them automatically when the connection returns and once a minute while any wait, and removes them when sent, finally refused (with the reason) or older than 24 hours. Backend: idempotent `syncQueuedReport` (no duplicates). Tested in a browser (offline save, reconnect, 24-hour cleanup). Limit: without a service worker the app must already be open; it cannot start with no connection

## Ward officer

- [x] Map clustering and hotspot heatmap
- [x] Accountability graph with repeat-failure flags — officer tab "Accountability": layered graph (area → issue → work order with payment status → contractor/NGO, flagged parts in red, issues open on click) and the four published rules from the team minutes, with evidence and links: repeat failure (new report within 100 m on the same road within 90 days of an approved repair), high rejection (2× pilot-area average, 5+ jobs), paid then disputed, often late (30%+ of 5+ due jobs). Public contractor scorecards show the open flag count. Rules unit-tested (`src/lib/accountability-rules.test.ts`)
- [x] Assistant: issue and work-order numbers checked against tool results; fully Bangla answers — checked in code (`src/lib/agent/rules.ts`): any line citing a #CT-/WO- number the tools did not return is removed; Bangla answers get Bangla statuses and digits, with one stricter retry if still mostly English; fixed test set `pnpm eval:assistant` (14 Bangla/English questions incl. unknown ID, write and private-data requests): 14 of 14 passed on 10 Dec, 1–6 s per answer

## Contractor and NGO

- [x] "Work started" update — crew "Start work" button on `/contractor` and `/ngo`, new step in the work-order stepper (crew and officer), issue moves to "In progress", public log shows "Repair work started", audit entry `work_started`

- [x] Phased work: officer-defined phases with photo evidence, automatic cutoff of late jobs, partial settlement and handover of unfinished work. [Verification record](PHASE_WORKFLOW_VERIFICATION.md)

## Public

- [x] Before/after gallery of checked repairs, with blurred photos — wired on `/public` (`listPublicRepairGallery` / `signedPublicDisplayUrl`, never exposes `photo_path`, PII, or exact GPS) with officer review/approval panel on `/officer` (`PrivacyReviewPanel`); approve a fixed issue's before/after pair in `/officer` to publish it
- [x] Labelled, credited workflow examples in every public section, kept in a separate read-only dataset that never changes live issues, payments or impact figures

## Platform and AI

- [x] Staff sign-in (email or Google) with per-account permissions
- [x] OpenAI `gpt-6-luna` as the primary text model on Eight, with Groq and GLM fallbacks; the assistant also searches the accountability graph (Graph RAG)
- [x] Admin screen for accounts and organisations
- [x] Face and number-plate blurring on Eight. The [23-photo Dhaka review](DHAKA_BLUR_REVIEW.md) found two missed motorcycle plates. The updated service obscured both on retest. Officers review each display copy before publication.
- [x] YOLOX-Nano v1 trained for 30 epochs, exported to ONNX and [evaluated on 5,716 held-out RDD2022 images](../ml-service/yolox/README.md#held-out-rdd2022-results). Test mAP@0.5 was 41.99%. Eight ran v1 in shadow mode until v2 replaced it.
- [ ] Review shadow results and evaluate on labelled, held-out Dhaka images before enabling active decisions. The privacy review tests blurring only.
- [x] YOLOX-S v2 completed 40 epochs on Kaggle. ONNX parity passed. Validation mAP@0.5 is 59.02% and held-out RDD2022 test mAP@0.5 is 58.40% across all 5,716 test images. [Verified evidence](../ml-service/yolox/evidence/v2-final/README.md).
- [x] YOLOX-S v2 deployed on Eight in shadow mode on 15 December 2026. `/health` reports `yolox-s-rdd2022-v2` with the verified model hash.
- [ ] Review v2 thresholds and complete Dhaka validation before enabling active decisions.
- [x] Open311 (GeoReport v2) reads in JSON and XML, including discovery, service definitions, request filters, and opt-in extensions. The API requires a dedicated bearer token and publishes coarse coordinates and officer-approved blurred photos. [Open311 guide](OPEN311_GUIDE.md)
