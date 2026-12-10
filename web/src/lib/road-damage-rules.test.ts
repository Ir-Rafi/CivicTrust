import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateRoadDamageResolution,
  isRoadDamageIssueType,
  resolveDisplayedRoadDamage,
  shouldShowRoadDamageBoxes,
  type RoadDamageDetectionResult,
  YOLOX_AFTER_RESIDUAL_CONF,
  YOLOX_BEFORE_MIN_CONF,
} from "@/lib/road-damage-rules";

const okBox = (class_name: "pothole" | "road_crack", confidence: number): RoadDamageDetectionResult => ({
  status: "ok",
  model_version: "yolox-nano-rdd2022-v1",
  model_sha: "abc123def456",
  duration_ms: 42,
  detections: [{ class_name, bbox: [0.2, 0.3, 0.6, 0.7], confidence }],
  error: null,
});

const okClean: RoadDamageDetectionResult = {
  status: "ok",
  model_version: "yolox-nano-rdd2022-v1",
  model_sha: "abc123def456",
  duration_ms: 38,
  detections: [],
  error: null,
};

describe("isRoadDamageIssueType", () => {
  it("applies only to pothole and road_crack", () => {
    assert.equal(isRoadDamageIssueType("pothole"), true);
    assert.equal(isRoadDamageIssueType("road_crack"), true);
    assert.equal(isRoadDamageIssueType("garbage"), false);
    assert.equal(isRoadDamageIssueType("open_drain"), false);
    assert.equal(isRoadDamageIssueType("waterlogging"), false);
    assert.equal(isRoadDamageIssueType("other"), false);
  });
});

describe("evaluateRoadDamageResolution", () => {
  it("bypasses non-road issue types even in active mode", () => {
    const res = evaluateRoadDamageResolution({
      mode: "active",
      issueType: "garbage",
      before: null,
      after: null,
    });
    assert.equal(res.enforced, false);
    assert.equal(res.outcome, "not_road_damage");
  });

  it("logs comparison in shadow mode without enforcing the gate", () => {
    const agree = evaluateRoadDamageResolution({
      mode: "shadow",
      issueType: "pothole",
      before: okBox("pothole", 0.82),
      after: okClean,
    });
    assert.equal(agree.enforced, false);
    assert.equal(agree.outcome, "bypassed_shadow");
    assert.equal(agree.shadow_would_agree, true);

    const disagree = evaluateRoadDamageResolution({
      mode: "shadow",
      issueType: "pothole",
      before: okBox("pothole", 0.82),
      after: okBox("pothole", 0.65),
    });
    assert.equal(disagree.enforced, false);
    assert.equal(disagree.outcome, "bypassed_shadow");
    assert.equal(disagree.shadow_would_agree, false);
    assert.equal(disagree.reason, "yolox_still_detects_damage");
  });

  it("agrees resolved in active mode only when before damage is established and after is clean", () => {
    const res = evaluateRoadDamageResolution({
      mode: "active",
      issueType: "road_crack",
      before: okBox("road_crack", 0.74),
      after: okClean,
    });
    assert.equal(res.enforced, true);
    assert.equal(res.outcome, "agreed_resolved");
    assert.equal(res.reason, null);
  });

  it("sends to officer review when before damage was not established (prevents false absence-of-box approval)", () => {
    const res = evaluateRoadDamageResolution({
      mode: "active",
      issueType: "pothole",
      before: okClean,
      after: okClean,
    });
    assert.equal(res.enforced, true);
    assert.equal(res.outcome, "needs_review");
    assert.equal(res.reason, "before_damage_not_established");
  });

  it("sends to officer review when after photo still has confident or low-confidence residual damage", () => {
    const stillThere = evaluateRoadDamageResolution({
      mode: "active",
      issueType: "pothole",
      before: okBox("pothole", 0.85),
      after: okBox("pothole", 0.52),
    });
    assert.equal(stillThere.outcome, "needs_review");
    assert.equal(stillThere.reason, "yolox_still_detects_damage");

    const residual = evaluateRoadDamageResolution({
      mode: "active",
      issueType: "pothole",
      before: okBox("pothole", 0.85),
      after: okBox("road_crack", 0.27),
    });
    assert.equal(residual.outcome, "needs_review");
    assert.equal(residual.reason, "yolox_low_confidence_residual");
  });

  it("never downgrades to Gemini-only approval when YOLOX times out, errors, or model is unavailable", () => {
    const timeout: RoadDamageDetectionResult = {
      status: "error",
      model_version: null,
      model_sha: null,
      duration_ms: 8000,
      detections: [],
      error: "timeout",
    };
    const unavailable: RoadDamageDetectionResult = {
      status: "model_unavailable",
      model_version: null,
      model_sha: null,
      duration_ms: 5,
      detections: [],
      error: "yolox_nano_rdd2022.onnx_not_loaded",
    };

    const r1 = evaluateRoadDamageResolution({ mode: "active", issueType: "pothole", before: okBox("pothole", 0.8), after: timeout });
    assert.equal(r1.enforced, true);
    assert.equal(r1.outcome, "needs_review");
    assert.equal(r1.reason, "yolox_unavailable_or_error");

    const r2 = evaluateRoadDamageResolution({ mode: "active", issueType: "pothole", before: unavailable, after: unavailable });
    assert.equal(r2.enforced, true);
    assert.equal(r2.outcome, "needs_review");
    assert.equal(r2.reason, "yolox_model_unavailable");
  });
});

describe("shouldShowRoadDamageBoxes", () => {
  it("hides boxes in off and shadow modes, shows only in active mode with detections", () => {
    const boxes = okBox("pothole", 0.8).detections;
    assert.equal(shouldShowRoadDamageBoxes("off", boxes), false);
    assert.equal(shouldShowRoadDamageBoxes("shadow", boxes), false);
    assert.equal(shouldShowRoadDamageBoxes("active", []), false);
    assert.equal(shouldShowRoadDamageBoxes("active", boxes), true);
  });
});

describe("resolveDisplayedRoadDamage", () => {
  it("blocks historical shadow-mode boxes even after runtime mode switches to active", () => {
    const res = resolveDisplayedRoadDamage({
      runtimeMode: "active",
      storedMode: "shadow",
      result: okBox("pothole", 0.91),
    });
    assert.deepEqual(res.boxes, []);
    assert.equal(shouldShowRoadDamageBoxes(res.mode, res.boxes), false);
  });

  it("blocks active-stored boxes when runtime mode is rolled back to shadow or off", () => {
    for (const runtimeMode of ["shadow", "off"] as const) {
      const res = resolveDisplayedRoadDamage({
        runtimeMode,
        storedMode: "active",
        result: okBox("road_crack", 0.88),
      });
      assert.deepEqual(res.boxes, []);
      assert.equal(shouldShowRoadDamageBoxes(res.mode, res.boxes), false);
    }
  });

  it("displays boxes only when both runtime mode and stored mode are active with status ok", () => {
    const res = resolveDisplayedRoadDamage({
      runtimeMode: "active",
      storedMode: "active",
      result: okBox("pothole", 0.84),
    });
    assert.equal(res.mode, "active");
    assert.equal(res.boxes.length, 1);
    assert.equal(shouldShowRoadDamageBoxes(res.mode, res.boxes), true);
  });
});

it("the ML service returns detections down to the residual threshold this rule uses", async () => {
  // The service drops boxes below its own cut-off. If that were above YOLOX_AFTER_RESIDUAL_CONF,
  // faint leftover damage could never reach the rule and a road repair could be approved wrongly.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = join(process.cwd(), "..", "ml-service");
  const service = readFileSync(join(root, "app", "main.py"), "utf8");
  const serviceDefault = Number(/ROAD_DAMAGE_CONF_THRESHOLD", "([\d.]+)"/.exec(service)?.[1]);
  const exported = Number(/RUNTIME_CONF_THRESHOLD = ([\d.]+)/.exec(readFileSync(join(root, "yolox", "export_and_verify_onnx.py"), "utf8"))?.[1]);
  assert.equal(serviceDefault, YOLOX_AFTER_RESIDUAL_CONF);
  assert.equal(exported, YOLOX_AFTER_RESIDUAL_CONF);
  assert.ok(YOLOX_AFTER_RESIDUAL_CONF < YOLOX_BEFORE_MIN_CONF);
});
