import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PHOTO_AGE_MINUTES } from "@/lib/geo";
import {
  CLOCK_SKEW_MS,
  OFFLINE_QUEUE_MAX_HOURS,
  OFFLINE_QUEUE_TTL_MS,
  checkReportFreshness,
  isOfflineItemExpired,
  isRetryableSyncError,
  canQueueReport,
  queueActionFor,
} from "./offline-report-rules";

const now = new Date("2026-11-28T15:00:00Z").getTime();

test("online reports must be captured within MAX_PHOTO_AGE_MINUTES", () => {
  const fresh = new Date(now - (MAX_PHOTO_AGE_MINUTES - 5) * 60_000);
  const stale = new Date(now - (MAX_PHOTO_AGE_MINUTES + 1) * 60_000);
  assert.deepEqual(checkReportFreshness({ capturedAt: fresh, locationSource: "gps", nowMs: now }), {
    ok: true,
    queuedOffline: false,
  });
  assert.deepEqual(checkReportFreshness({ capturedAt: stale, locationSource: "pin", nowMs: now }), {
    ok: false,
    code: "too_old",
  });
});

test("demo reports skip freshness checks", () => {
  const ancient = new Date("2020-01-01T00:00:00Z");
  assert.deepEqual(checkReportFreshness({ capturedAt: ancient, locationSource: "demo", nowMs: now }), {
    ok: true,
    queuedOffline: false,
  });
});

test("offline-queued reports pass when captured fresh at queue time and synced within 24 hours", () => {
  const queuedAt = new Date(now - 3 * 3_600_000);
  const capturedAt = new Date(queuedAt.getTime() - 5 * 60_000);
  assert.deepEqual(checkReportFreshness({ capturedAt, queuedAt, locationSource: "gps", nowMs: now }), {
    ok: true,
    queuedOffline: true,
  });
});

test("offline-queued reports reject old gallery photos (capture-to-queue > 30 min)", () => {
  const queuedAt = new Date(now - 2 * 3_600_000);
  const capturedAt = new Date(queuedAt.getTime() - (MAX_PHOTO_AGE_MINUTES + 1) * 60_000);
  assert.deepEqual(checkReportFreshness({ capturedAt, queuedAt, locationSource: "gps", nowMs: now }), {
    ok: false,
    code: "too_old",
  });
});

test("offline-queued reports reject items older than OFFLINE_QUEUE_MAX_HOURS", () => {
  const queuedAt = new Date(now - (OFFLINE_QUEUE_MAX_HOURS * 3_600_000 + 1));
  const capturedAt = new Date(queuedAt.getTime() - 60_000);
  assert.deepEqual(checkReportFreshness({ capturedAt, queuedAt, locationSource: "gps", nowMs: now }), {
    ok: false,
    code: "too_old",
  });
});

test("future timestamps beyond CLOCK_SKEW_MS fail freshness", () => {
  const futureCapture = new Date(now + CLOCK_SKEW_MS + 10_000);
  const futureQueue = new Date(now + CLOCK_SKEW_MS + 10_000);
  assert.deepEqual(checkReportFreshness({ capturedAt: futureCapture, locationSource: "gps", nowMs: now }), {
    ok: false,
    code: "too_old",
  });
  assert.deepEqual(
    checkReportFreshness({
      capturedAt: new Date(futureQueue.getTime() - 5_000),
      queuedAt: futureQueue,
      locationSource: "gps",
      nowMs: now,
    }),
    { ok: false, code: "too_old" },
  );
});

test("isOfflineItemExpired marks queued items older than 1 day (24 h) or invalid for removal", () => {
  assert.equal(isOfflineItemExpired(new Date(now - (OFFLINE_QUEUE_TTL_MS - 1_000)), now), false);
  assert.equal(isOfflineItemExpired(new Date(now - OFFLINE_QUEUE_TTL_MS).toISOString(), now), false);
  assert.equal(isOfflineItemExpired(now - (OFFLINE_QUEUE_TTL_MS + 1), now), true);
  assert.equal(isOfflineItemExpired("not-a-date", now), true);
});

test("isRetryableSyncError marks transient failures retryable and permanent rejections non-retryable", () => {
  assert.equal(isRetryableSyncError("ai_busy"), true);
  assert.equal(isRetryableSyncError("generic"), true);
  for (const code of ["too_old", "bad_file", "not_civic", "outside_area", "sign_in"] as const) {
    assert.equal(isRetryableSyncError(code), false, code);
  }
});

test("queueActionFor: keep on temporary failures, remove when sent or finally refused", () => {
  assert.equal(queueActionFor({ ok: true }), "sent");
  assert.equal(queueActionFor("network_error"), "retry");
  assert.equal(queueActionFor({ ok: false, retryable: true, error: "ai_busy" }), "retry");
  assert.equal(queueActionFor({ ok: false, retryable: false, error: "sign_in" }), "retry");
  assert.equal(queueActionFor({ ok: false, retryable: false, error: "too_old" }), "drop");
  assert.equal(queueActionFor({ ok: false, retryable: false, error: "not_civic" }), "drop");
  assert.equal(queueActionFor({ ok: false, retryable: false, error: "outside_area" }), "drop");
});

test("canQueueReport: only photos still within 30 minutes (demo locations always)", () => {
  const now = Date.parse("2026-12-11T10:00:00Z");
  assert.equal(canQueueReport({ capturedAt: now - 10 * 60_000, locationSource: "gps", nowMs: now }), true);
  assert.equal(canQueueReport({ capturedAt: now - 31 * 60_000, locationSource: "gps", nowMs: now }), false);
  assert.equal(canQueueReport({ capturedAt: now - 31 * 60_000, locationSource: "demo", nowMs: now }), true);
});
