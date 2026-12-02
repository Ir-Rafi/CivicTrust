"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { expireTags, TAGS } from "@/lib/cache-tags";
import { describePlace, type PlaceDescription } from "@/lib/location";
import { isRetryableSyncError, type SyncErrorCode } from "@/lib/offline-report-rules";
import type { LowRatingReason } from "@/lib/rating-math";
import { getIssueRatingSummary, submitContractorRating } from "@/lib/ratings";
import { AiBusyError, submitCitizenReport } from "@/lib/reports";
import { submitCitizenFeedback } from "@/lib/workflow";
import { getAccount, getStaff, requireAccount } from "@/lib/auth/server";

export type ReportFormState = { error: "too_old" | "bad_file" | "not_civic" | "outside_area" | "ai_busy" | "sign_in" | "generic"; detail?: string } | null;

export type SyncReportResult =
  | { ok: true; kind: "created" | "merged" | "already_synced"; issueId: number }
  | { ok: false; retryable: boolean; error: SyncErrorCode; detail?: string };

const fieldsSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  accuracy: z.union([z.literal(""), z.coerce.number().nonnegative()]).optional(),
  capturedAt: z.iso.datetime(),
  locationSource: z.enum(["gps", "demo", "pin"]),
  // The device fix, sent along when the citizen moved the pin.
  gpsLat: z.coerce.number().min(-90).max(90).optional(),
  gpsLng: z.coerce.number().min(-180).max(180).optional(),
  gpsAccuracy: z.coerce.number().nonnegative().optional(),
  // Optional offline-queue metadata for idempotent syncing and capture-to-queue freshness checks.
  clientReportId: z.uuid().optional(),
  queuedAt: z.iso.datetime().optional(),
});

export async function submitReport(_prev: ReportFormState, formData: FormData): Promise<ReportFormState> {
  // Reports come from signed-in citizens, so each one is linked to a real account.
  const citizen = await getAccount();
  if (!citizen) return { error: "sign_in" };
  const photo = formData.get("photo");
  const fields = fieldsSchema.safeParse(Object.fromEntries(formData));
  if (!(photo instanceof File) || !fields.success) return { error: "bad_file" };

  let outcome;
  try {
    outcome = await submitCitizenReport({
      photo,
      lat: fields.data.lat,
      lng: fields.data.lng,
      accuracyM: typeof fields.data.accuracy === "number" ? fields.data.accuracy : null,
      capturedAt: new Date(fields.data.capturedAt),
      locationSource: fields.data.locationSource,
      gpsFix:
        fields.data.gpsLat !== undefined && fields.data.gpsLng !== undefined
          ? { lat: fields.data.gpsLat, lng: fields.data.gpsLng, accuracyM: fields.data.gpsAccuracy ?? null }
          : null,
      reporterName: citizen.name,
      reporterUserId: citizen.userId,
      clientReportId: fields.data.clientReportId ?? null,
      queuedAt: fields.data.queuedAt ? new Date(fields.data.queuedAt) : null,
    });
  } catch (e) {
    console.error("submitReport failed", e);
    // The photo analysis timed out or the AI is over its quota: worth retrying in a minute.
    return { error: e instanceof AiBusyError ? "ai_busy" : "generic" };
  }

  if (outcome.kind === "rejected") return { error: outcome.code, detail: outcome.detail };
  expireTags(TAGS.issues, TAGS.reports, TAGS.privacy, TAGS.audit, TAGS.kpis);
  redirect(`/citizen/issues/${outcome.issueId}?${outcome.kind === "merged" ? "merged" : "new"}=1`);
}

/**
 * Non-redirecting, idempotent report submission for syncing offline-queued reports.
 * Requires a client-generated UUID (`clientReportId`) and optional `queuedAt` timestamp.
 */
export async function syncQueuedReport(formData: FormData): Promise<SyncReportResult> {
  const citizen = await getAccount();
  if (!citizen) return { ok: false, retryable: false, error: "sign_in" };
  const photo = formData.get("photo");
  const fields = fieldsSchema.safeParse(Object.fromEntries(formData));
  if (!(photo instanceof File) || !fields.success || !fields.data.clientReportId) {
    return { ok: false, retryable: false, error: "bad_file" };
  }

  let outcome;
  try {
    outcome = await submitCitizenReport({
      photo,
      lat: fields.data.lat,
      lng: fields.data.lng,
      accuracyM: typeof fields.data.accuracy === "number" ? fields.data.accuracy : null,
      capturedAt: new Date(fields.data.capturedAt),
      locationSource: fields.data.locationSource,
      gpsFix:
        fields.data.gpsLat !== undefined && fields.data.gpsLng !== undefined
          ? { lat: fields.data.gpsLat, lng: fields.data.gpsLng, accuracyM: fields.data.gpsAccuracy ?? null }
          : null,
      reporterName: citizen.name,
      reporterUserId: citizen.userId,
      clientReportId: fields.data.clientReportId,
      queuedAt: fields.data.queuedAt ? new Date(fields.data.queuedAt) : null,
    });
  } catch (e) {
    console.error("syncQueuedReport failed", e);
    const code: SyncErrorCode = e instanceof AiBusyError ? "ai_busy" : "generic";
    return { ok: false, retryable: isRetryableSyncError(code), error: code };
  }

  if (outcome.kind === "rejected") {
    return {
      ok: false,
      retryable: isRetryableSyncError(outcome.code),
      error: outcome.code,
      detail: outcome.detail,
    };
  }
  expireTags(TAGS.issues, TAGS.reports, TAGS.privacy, TAGS.audit, TAGS.kpis);
  return { ok: true, kind: outcome.kind, issueId: outcome.issueId };
}

const pointSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), lang: z.enum(["bn", "en"]) });

/** Place name, nearest road and landmark for the report form's location preview; null when the lookup fails. */
export async function describeLocation(input: { lat: number; lng: number; lang: "bn" | "en" }): Promise<PlaceDescription | null> {
  const point = pointSchema.safeParse(input);
  if (!point.success) return null;
  try {
    return await describePlace(point.data.lat, point.data.lng, point.data.lang);
  } catch (e) {
    console.error("describeLocation failed", e);
    return null;
  }
}

export async function submitFeedback(input: Omit<Parameters<typeof submitCitizenFeedback>[0], "citizenName" | "citizenUserId">) {
  // The signed-in account must be one that reported the issue (checked in submitCitizenFeedback).
  const citizen = await requireAccount();
  const result = await submitCitizenFeedback({ ...input, citizenName: citizen.name, citizenUserId: citizen.userId });
  expireTags(TAGS.issues, TAGS.workOrders, TAGS.audit, TAGS.kpis);
  return result;
}

/**
 * Rate a confirmed repair once within 14 days (1-5 stars). Anyone signed in may rate except
 * contractor accounts and the staff of the NGO that did the job, from within 100 m of the issue
 * (device GPS). The role and organisation come from the signed-in account, never from the browser.
 */
export async function rateContractor(input: {
  issueId: number;
  rating: number;
  lowRatingReason?: LowRatingReason;
  comment?: string;
  lat: number;
  lng: number;
  accuracyM: number;
}) {
  const [account, staff] = await Promise.all([requireAccount(), getStaff()]);
  const result = await submitContractorRating({
    issueId: input.issueId,
    rating: input.rating,
    lowRatingReason: input.lowRatingReason,
    comment: input.comment,
    location: { lat: input.lat, lng: input.lng, accuracyM: input.accuracyM },
    citizenUserId: account.userId,
    citizenName: staff?.name ?? account.name,
    raterRole: staff?.role ?? null,
    raterNgoId: staff?.ngoId ?? null,
  });
  expireTags(TAGS.ratings, TAGS.audit);
  return result;
}

/** Current Bayesian rating summary and viewer eligibility for a repaired issue. */
export async function getIssueRating(issueId: number) {
  const parsed = z.number().int().positive().safeParse(issueId);
  if (!parsed.success) return null;
  const [account, staff] = await Promise.all([getAccount(), getStaff()]);
  return getIssueRatingSummary(parsed.data, account?.userId ?? null, staff ? { role: staff.role, ngoId: staff.ngoId } : null);
}
