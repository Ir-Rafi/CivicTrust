import "server-only";
import { z } from "zod";
import type { IssueType } from "@/lib/ai/schemas";
import { audit } from "@/lib/audit";
import { roadDamageConfig } from "@/lib/env";
import {
  isRoadDamageIssueType,
  ROAD_DAMAGE_CLASSES,
  type RoadDamageAgreement,
  type RoadDamageDetectionResult,
  type YoloxMode,
} from "@/lib/road-damage-rules";

const responseSchema = z.object({
  status: z.enum(["ok", "model_unavailable", "error"]),
  model_version: z.string().nullable().default(null),
  model_sha: z.string().nullable().default(null),
  input_size: z.number().int().positive().optional(),
  duration_ms: z.number().nonnegative().optional(),
  detections: z
    .array(
      z.object({
        class_name: z.enum(ROAD_DAMAGE_CLASSES),
        bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
        confidence: z.number().min(0).max(1),
      }),
    )
    .default([]),
  error: z.string().nullable().default(null),
});

const shortError = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);

/**
 * Call the external YOLOX-Nano ONNX road-damage inference service.
 * Only pothole and road_crack issues use this detector; all other issue types return
 * `unsupported_issue_type`. Never throws — returns explicit typed failure states.
 */
export async function detectRoadDamage(input: {
  bytes: Buffer;
  mimeType: string;
  issueType: IssueType;
  timeoutMs?: number;
}): Promise<{ mode: YoloxMode; result: RoadDamageDetectionResult }> {
  const cfg = roadDamageConfig();

  if (!isRoadDamageIssueType(input.issueType)) {
    return {
      mode: cfg.mode,
      result: {
        status: "unsupported_issue_type",
        model_version: null,
        model_sha: null,
        duration_ms: 0,
        detections: [],
        error: null,
      },
    };
  }

  if (cfg.mode === "off" || !cfg.url) {
    return {
      mode: cfg.mode,
      result: {
        status: "unconfigured",
        model_version: null,
        model_sha: null,
        duration_ms: 0,
        detections: [],
        error: cfg.mode === "off" ? "yolox_mode_off" : "road_damage_service_unconfigured",
      },
    };
  }

  const timeoutMs = Math.max(500, Math.min(input.timeoutMs ?? cfg.timeoutMs, cfg.timeoutMs));
  const started = Date.now();
  const endpoint = `${cfg.url.replace(/\/+$/, "")}/v1/road-damage/detect`;

  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (cfg.token) headers.authorization = `Bearer ${cfg.token}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        image_base64: input.bytes.toString("base64"),
        mime_type: input.mimeType,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      return {
        mode: cfg.mode,
        result: {
          status: "error",
          model_version: null,
          model_sha: null,
          duration_ms: Date.now() - started,
          detections: [],
          error: `http_${res.status}`,
        },
      };
    }

    const parsed = responseSchema.safeParse(await res.json());
    if (!parsed.success) {
      return {
        mode: cfg.mode,
        result: {
          status: "error",
          model_version: null,
          model_sha: null,
          duration_ms: Date.now() - started,
          detections: [],
          error: "invalid_yolox_response",
        },
      };
    }

    return {
      mode: cfg.mode,
      result: {
        status: parsed.data.status,
        model_version: parsed.data.model_version,
        model_sha: parsed.data.model_sha,
        duration_ms: parsed.data.duration_ms ?? Date.now() - started,
        detections: parsed.data.detections,
        error: parsed.data.error,
      },
    };
  } catch (e) {
    return {
      mode: cfg.mode,
      result: {
        status: "error",
        model_version: null,
        model_sha: null,
        duration_ms: Date.now() - started,
        detections: [],
        error: shortError(e),
      },
    };
  }
}

/** Audit YOLOX road-damage assessment on a report (no raw photos stored in trace). */
export async function auditRoadDamageReport(input: {
  reportId: number;
  issueId: number;
  issueType: IssueType;
  mode: YoloxMode;
  result: RoadDamageDetectionResult;
}): Promise<void> {
  if (input.mode === "off" || input.result.status === "unsupported_issue_type") return;
  await audit({
    actorRole: "ai",
    actorName: input.result.model_version ? `YOLOX road detector (${input.result.model_version})` : "YOLOX road detector",
    action: "yolox_road_damage_assessed",
    entity: "report",
    entityId: input.reportId,
    payload: {
      issue_id: input.issueId,
      issue_type: input.issueType,
      mode: input.mode,
      status: input.result.status,
      model_version: input.result.model_version,
      model_sha: input.result.model_sha,
      box_count: input.result.detections.length,
      classes: input.result.detections.map((d) => d.class_name),
      max_confidence: input.result.detections.length ? Math.max(...input.result.detections.map((d) => d.confidence)) : null,
      duration_ms: input.result.duration_ms,
      error: input.result.error,
    },
  });
}

/** Audit YOLOX before/after road-repair check (shadow comparison or active agreement gate). */
export async function auditRoadDamageRepair(input: {
  workOrderId: number;
  proofId: number;
  issueId: number;
  issueType: IssueType;
  agreement: RoadDamageAgreement;
  before: RoadDamageDetectionResult | null;
  after: RoadDamageDetectionResult | null;
}): Promise<void> {
  if (input.agreement.mode === "off" || input.agreement.outcome === "not_road_damage") return;
  const modelVersion = input.after?.model_version ?? input.before?.model_version ?? null;
  await audit({
    actorRole: "ai",
    actorName: modelVersion ? `YOLOX repair gate (${modelVersion})` : "YOLOX repair gate",
    action: "yolox_repair_checked",
    entity: "work_order",
    entityId: input.workOrderId,
    payload: {
      repair_proof_id: input.proofId,
      issue_id: input.issueId,
      issue_type: input.issueType,
      mode: input.agreement.mode,
      rule_version: input.agreement.rule_version,
      enforced: input.agreement.enforced,
      outcome: input.agreement.outcome,
      reason: input.agreement.reason,
      shadow_would_agree: input.agreement.shadow_would_agree,
      before_status: input.before?.status ?? null,
      after_status: input.after?.status ?? null,
      before_box_count: input.agreement.before_box_count,
      after_box_count: input.agreement.after_box_count,
      before_max_confidence: input.agreement.before_max_confidence,
      after_max_confidence: input.agreement.after_max_confidence,
      model_version: modelVersion,
      before_ms: input.before?.duration_ms ?? null,
      after_ms: input.after?.duration_ms ?? null,
    },
  });
}
