import { MAX_PHOTO_AGE_MINUTES } from "@/lib/geo";

/** Maximum age of an offline-queued report before syncing to the server (and browser cache TTL). */
export const OFFLINE_QUEUE_MAX_HOURS = 24;
export const OFFLINE_QUEUE_TTL_MS = OFFLINE_QUEUE_MAX_HOURS * 3_600_000;
/** Tolerance for small client/server clock drift. */
export const CLOCK_SKEW_MS = 2 * 60 * 1000;

export type ReportFreshnessInput = {
  capturedAt: Date;
  queuedAt?: Date | null;
  locationSource: "gps" | "demo" | "pin";
  nowMs?: number;
};

export type ReportFreshnessResult =
  | { ok: true; queuedOffline: boolean }
  | { ok: false; code: "too_old" };

export type SyncErrorCode = "too_old" | "bad_file" | "not_civic" | "outside_area" | "ai_busy" | "sign_in" | "generic";

/**
 * Validates photo freshness for both immediate online reports and offline-queued reports.
 * - Demo reports skip freshness checks.
 * - Online reports must be captured within MAX_PHOTO_AGE_MINUTES (30 min).
 * - Offline-queued reports must be captured within MAX_PHOTO_AGE_MINUTES before queuedAt,
 *   and synced within OFFLINE_QUEUE_MAX_HOURS (24 h) after queuedAt.
 */
export function checkReportFreshness(input: ReportFreshnessInput): ReportFreshnessResult {
  if (input.locationSource === "demo") {
    return { ok: true, queuedOffline: false };
  }

  const nowMs = input.nowMs ?? Date.now();
  const capturedMs = input.capturedAt.getTime();
  if (!Number.isFinite(capturedMs)) {
    return { ok: false, code: "too_old" };
  }

  const maxCaptureAgeMs = MAX_PHOTO_AGE_MINUTES * 60_000;

  if (!input.queuedAt) {
    const ageMs = nowMs - capturedMs;
    if (ageMs > maxCaptureAgeMs || ageMs < -CLOCK_SKEW_MS) {
      return { ok: false, code: "too_old" };
    }
    return { ok: true, queuedOffline: false };
  }

  const queuedMs = input.queuedAt.getTime();
  if (!Number.isFinite(queuedMs)) {
    return { ok: false, code: "too_old" };
  }

  const captureToQueueMs = queuedMs - capturedMs;
  const queueToSyncMs = nowMs - queuedMs;
  const captureStale = captureToQueueMs > maxCaptureAgeMs || captureToQueueMs < -CLOCK_SKEW_MS;
  const queueStale = queueToSyncMs > OFFLINE_QUEUE_TTL_MS || queueToSyncMs < -CLOCK_SKEW_MS;

  if (captureStale || queueStale) {
    return { ok: false, code: "too_old" };
  }
  return { ok: true, queuedOffline: true };
}

/** True when a browser-cached offline item has exceeded the 1-day (24 h) TTL and should be removed. */
export function isOfflineItemExpired(queuedAt: Date | string | number, nowMs = Date.now()): boolean {
  const queuedMs = queuedAt instanceof Date ? queuedAt.getTime() : typeof queuedAt === "number" ? queuedAt : Date.parse(queuedAt);
  if (!Number.isFinite(queuedMs)) return true;
  return nowMs - queuedMs > OFFLINE_QUEUE_TTL_MS;
}

/** Transient errors worth keeping in the offline queue for automatic retry. */
export function isRetryableSyncError(code: SyncErrorCode): boolean {
  return code === "ai_busy" || code === "generic";
}

/** What the phone does with a queued report after one send attempt. */
export type QueueAction = "sent" | "retry" | "drop";

/**
 * Sent (or already sent): remove it. A temporary failure, no connection or a signed-out session:
 * keep it for the next try. A final answer from the server (too old, not a civic problem, outside
 * the pilot area, unreadable photo): remove it and tell the citizen why.
 */
export function queueActionFor(result: { ok: true } | { ok: false; retryable: boolean; error: SyncErrorCode } | "network_error"): QueueAction {
  if (result === "network_error") return "retry";
  if (result.ok) return "sent";
  if (result.error === "sign_in") return "retry";
  return result.retryable ? "retry" : "drop";
}

/** A report can be saved for later only while its photo is still fresh enough to send (30 min). */
export function canQueueReport(input: { capturedAt: number; locationSource: "gps" | "demo" | "pin"; nowMs?: number }): boolean {
  if (input.locationSource === "demo") return true;
  const ageMs = (input.nowMs ?? Date.now()) - input.capturedAt;
  return ageMs <= MAX_PHOTO_AGE_MINUTES * 60_000 && ageMs >= -CLOCK_SKEW_MS;
}
