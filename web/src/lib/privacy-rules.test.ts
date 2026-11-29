import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDisplayPhotoPath,
  canPublishPhoto,
  evaluatePrivacyOutcome,
  isSafeDisplayPath,
  PRIVACY_MIN_CONFIDENCE,
  toPublicDisplayPhoto,
} from "@/lib/privacy-rules";

describe("evaluatePrivacyOutcome", () => {
  it("marks ready when detector succeeds with high-confidence boxes and blurred copy", () => {
    const res = evaluatePrivacyOutcome({
      detector: {
        ok: true,
        detectorVersion: "yunet-2023+plate-v1",
        boxes: [
          { kind: "face", bbox: [0.1, 0.2, 0.3, 0.4], confidence: 0.91 },
          { kind: "license_plate", bbox: [0.5, 0.6, 0.7, 0.68], confidence: 0.84 },
        ],
        uncertain: false,
        durationMs: 120,
        hasBlurredCopy: true,
      },
      geminiFlagged: true,
    });
    assert.equal(res.status, "ready");
    assert.equal(res.holdReason, null);
    assert.deepEqual(res.counts, { face: 1, license_plate: 1 });
    assert.equal(res.minConfidence, 0.84);
  });

  it("forces needs_review when Gemini flags people/plates but detector returns zero boxes", () => {
    const res = evaluatePrivacyOutcome({
      detector: {
        ok: true,
        detectorVersion: "yunet-2023+plate-v1",
        boxes: [],
        uncertain: false,
        durationMs: 90,
        hasBlurredCopy: true,
      },
      geminiFlagged: true,
    });
    assert.equal(res.status, "needs_review");
    assert.equal(res.holdReason, "gemini_flagged_no_boxes");
  });

  it("forces needs_review when any detected box is below confidence threshold", () => {
    const res = evaluatePrivacyOutcome({
      detector: {
        ok: true,
        detectorVersion: "yunet-2023+plate-v1",
        boxes: [{ kind: "license_plate", bbox: [0.2, 0.2, 0.4, 0.3], confidence: PRIVACY_MIN_CONFIDENCE - 0.1 }],
        uncertain: false,
        durationMs: 110,
        hasBlurredCopy: true,
      },
      geminiFlagged: false,
    });
    assert.equal(res.status, "needs_review");
    assert.equal(res.holdReason, "low_confidence_detection");
  });

  it("forces needs_review when detector reports uncertainty (e.g. plate model unavailable)", () => {
    const res = evaluatePrivacyOutcome({
      detector: {
        ok: true,
        detectorVersion: "yunet-only",
        boxes: [],
        uncertain: true,
        durationMs: 70,
        hasBlurredCopy: true,
      },
      geminiFlagged: false,
    });
    assert.equal(res.status, "needs_review");
    assert.equal(res.holdReason, "detector_uncertain");
  });

  it("marks failed when detector errors or produces no blurred copy", () => {
    const errRes = evaluatePrivacyOutcome({
      detector: { ok: false, detectorVersion: null, error: "timeout", durationMs: 8000 },
      geminiFlagged: false,
    });
    assert.equal(errRes.status, "failed");
    assert.equal(errRes.holdReason, "timeout");

    const missingCopy = evaluatePrivacyOutcome({
      detector: {
        ok: true,
        detectorVersion: "yunet-2023",
        boxes: [],
        uncertain: false,
        durationMs: 50,
        hasBlurredCopy: false,
      },
      geminiFlagged: false,
    });
    assert.equal(missingCopy.status, "failed");
    assert.equal(missingCopy.holdReason, "missing_display_copy");
  });

  it("marks needs_review (not failed) when privacy service is unconfigured", () => {
    const res = evaluatePrivacyOutcome({
      detector: { ok: false, detectorVersion: null, error: "unconfigured", durationMs: 0, unconfigured: true },
      geminiFlagged: null,
    });
    assert.equal(res.status, "needs_review");
    assert.equal(res.holdReason, "privacy_service_unconfigured");
  });
});

describe("public publication guards", () => {
  it("blocks publication of unreviewed photos even when privacy_status is ready", () => {
    const record = {
      photo_path: "reports/orig-1.jpg",
      display_photo_path: "display/reports/blur-1.jpg",
      privacy_status: "ready" as const,
      public_approved: false,
    };
    assert.equal(canPublishPhoto(record), false);
    assert.equal(toPublicDisplayPhoto(record), null);
  });

  it("blocks publication when privacy_status is needs_review or failed", () => {
    for (const privacy_status of ["needs_review", "failed"] as const) {
      const record = {
        photo_path: "reports/orig-2.jpg",
        display_photo_path: "display/reports/blur-2.jpg",
        privacy_status,
        public_approved: true,
      };
      assert.equal(canPublishPhoto(record), false);
      assert.equal(toPublicDisplayPhoto(record), null);
    }
  });

  it("blocks any attempt to serve an original photo_path or path traversal as display copy", () => {
    assert.equal(isSafeDisplayPath("reports/orig.jpg", "reports/orig.jpg"), false);
    assert.equal(isSafeDisplayPath("repairs/12/orig.jpg", "repairs/12/orig.jpg"), false);
    assert.equal(isSafeDisplayPath("display/../reports/orig.jpg", "reports/orig.jpg"), false);
    assert.equal(isSafeDisplayPath("display/reports/same.jpg", "display/reports/same.jpg"), false);

    const sneaky = {
      photo_path: "reports/orig-3.jpg",
      display_photo_path: "reports/orig-3.jpg",
      privacy_status: "ready" as const,
      public_approved: true,
    };
    assert.equal(canPublishPhoto(sneaky), false);
    assert.equal(toPublicDisplayPhoto(sneaky), null);
  });

  it("returns only displayPhotoPath and never exposes photo_path when approved", () => {
    const approved = {
      photo_path: "reports/orig-4.jpg",
      display_photo_path: buildDisplayPhotoPath("report", "image/jpeg", "abc-123"),
      privacy_status: "ready" as const,
      public_approved: true,
    };
    assert.equal(canPublishPhoto(approved), true);
    const pub = toPublicDisplayPhoto(approved);
    assert.deepEqual(pub, { displayPhotoPath: "display/reports/abc-123.jpg" });
    assert.equal("photo_path" in (pub as Record<string, unknown>), false);
  });
});
