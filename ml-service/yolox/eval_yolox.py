"""Evaluate an exported YOLOX-Nano ONNX road-damage detector on a COCO-formatted dataset.

Computes per-class AP@0.5, mAP@0.5, precision, recall, F1, and inference latency (p50/p95).
Use separately for:
  1) RDD2022 held-out test split (never validation)
  2) Locked held-out Dhaka evaluation set (never used for training or tuning)
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.road_damage import ROAD_DAMAGE_CLASSES, YoloxRoadDamageDetector  # noqa: E402


def box_iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    x1 = max(a[0], b[0])
    y1 = max(a[1], b[1])
    x2 = min(a[2], b[2])
    y2 = min(a[3], b[3])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    area_b = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    return inter / max(1e-9, area_a + area_b - inter)


def compute_ap50(preds: list[tuple[int, float, tuple[float, float, float, float]]], gts: dict[int, list[tuple[float, float, float, float]]], iou_thresh: float = 0.5) -> dict:
    total_gt = sum(len(v) for v in gts.values())
    if total_gt == 0:
        return {"gt_count": 0, "pred_count": len(preds), "ap50": None, "precision": None, "recall": None, "f1": None}

    preds_sorted = sorted(preds, key=lambda x: x[1], reverse=True)
    matched: dict[int, list[bool]] = {img_id: [False] * len(boxes) for img_id, boxes in gts.items()}

    tp = np.zeros(len(preds_sorted), dtype=np.float64)
    fp = np.zeros(len(preds_sorted), dtype=np.float64)
    for i, (img_id, _score, pred_box) in enumerate(preds_sorted):
        gt_boxes = gts.get(img_id, [])
        best_iou = 0.0
        best_j = -1
        for j, gt_box in enumerate(gt_boxes):
            if matched[img_id][j]:
                continue
            iou = box_iou(pred_box, gt_box)
            if iou > best_iou:
                best_iou = iou
                best_j = j
        if best_iou >= iou_thresh and best_j >= 0:
            matched[img_id][best_j] = True
            tp[i] = 1.0
        else:
            fp[i] = 1.0

    cum_tp = np.cumsum(tp)
    cum_fp = np.cumsum(fp)
    recalls = cum_tp / float(total_gt)
    precisions = cum_tp / np.maximum(cum_tp + cum_fp, 1e-9)

    # All-point interpolated AP (VOC 2010 / COCO style)
    mrec = np.concatenate(([0.0], recalls, [1.0]))
    mpre = np.concatenate(([0.0], precisions, [0.0]))
    for idx in range(len(mpre) - 2, -1, -1):
        mpre[idx] = max(mpre[idx], mpre[idx + 1])
    changes = np.where(mrec[1:] != mrec[:-1])[0]
    ap = float(np.sum((mrec[changes + 1] - mrec[changes]) * mpre[changes + 1]))

    final_tp = float(cum_tp[-1]) if len(cum_tp) else 0.0
    final_fp = float(cum_fp[-1]) if len(cum_fp) else 0.0
    precision = final_tp / max(1e-9, final_tp + final_fp) if (final_tp + final_fp) > 0 else 0.0
    recall = final_tp / float(total_gt)
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    return {
        "gt_count": total_gt,
        "pred_count": len(preds_sorted),
        "tp": int(final_tp),
        "fp": int(final_fp),
        "ap50": round(ap, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
    }


OPERATING_CONF_THRESHOLDS = (0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.45)


def evaluate_operating_points(
    preds_by_class: dict[str, list[tuple[int, float, tuple[float, float, float, float]]]],
    gts_by_class: dict[str, dict[int, list[tuple[float, float, float, float]]]],
    thresholds: tuple[float, ...] = OPERATING_CONF_THRESHOLDS,
    iou_thresh: float = 0.5,
) -> dict[str, dict]:
    """Compute precision/recall/F1 at realistic confidence cutoffs for threshold tuning on val."""
    summary: dict[str, dict] = {}
    for cls_name in ROAD_DAMAGE_CLASSES:
        all_preds = preds_by_class.get(cls_name, [])
        gts = gts_by_class.get(cls_name, {})
        points: list[dict] = []
        best_point: dict | None = None
        for conf in thresholds:
            filtered = [p for p in all_preds if p[1] >= conf]
            res = compute_ap50(filtered, gts, iou_thresh=iou_thresh)
            point = {
                "conf_threshold": conf,
                "gt_count": res["gt_count"],
                "pred_count": res["pred_count"],
                "tp": res.get("tp", 0),
                "fp": res.get("fp", 0),
                "precision": res["precision"],
                "recall": res["recall"],
                "f1": res["f1"],
            }
            points.append(point)
            if point["f1"] is not None and (best_point is None or point["f1"] > best_point["f1"]):
                best_point = point
        summary[cls_name] = {
            "best_f1_threshold": best_point["conf_threshold"] if best_point else None,
            "best_f1": best_point["f1"] if best_point else None,
            "points": points,
        }
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate YOLOX-Nano ONNX model on COCO-format road-damage dataset.")
    parser.add_argument("--onnx", type=Path, required=True)
    parser.add_argument("--coco-json", type=Path, required=True)
    parser.add_argument("--images-root", type=Path, required=True)
    parser.add_argument("--dataset-name", type=str, required=True)
    parser.add_argument("--conf", type=float, default=0.001, help="Low cut-off so mAP covers the full precision-recall curve.")
    parser.add_argument("--nms", type=float, default=0.45)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    coco = json.loads(args.coco_json.read_text(encoding="utf-8"))
    detector = YoloxRoadDamageDetector(args.onnx, conf_threshold=args.conf, nms_threshold=args.nms)

    cat_id_to_name = {c["id"]: c["name"] for c in coco["categories"]}
    gts_by_class: dict[str, dict[int, list[tuple[float, float, float, float]]]] = {c: defaultdict(list) for c in ROAD_DAMAGE_CLASSES}
    img_sizes = {img["id"]: (img["width"], img["height"]) for img in coco["images"]}

    for ann in coco["annotations"]:
        cname = cat_id_to_name.get(ann["category_id"])
        if cname not in gts_by_class:
            continue
        w, h = img_sizes[ann["image_id"]]
        x, y, bw, bh = ann["bbox"]
        gts_by_class[cname][ann["image_id"]].append((x / w, y / h, (x + bw) / w, (y + bh) / h))

    preds_by_class: dict[str, list[tuple[int, float, tuple[float, float, float, float]]]] = {c: [] for c in ROAD_DAMAGE_CLASSES}
    latencies_ms: list[float] = []
    missing_images = 0

    for img_meta in coco["images"]:
        path = args.images_root / img_meta["file_name"]
        if not path.is_file():
            missing_images += 1
            continue
        img = cv2.imread(str(path))
        if img is None:
            missing_images += 1
            continue
        t0 = time.perf_counter()
        dets = detector.detect(img)
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        for d in dets:
            preds_by_class[d.class_name].append((img_meta["id"], d.confidence, d.bbox))

    per_class = {c: compute_ap50(preds_by_class[c], gts_by_class[c]) for c in ROAD_DAMAGE_CLASSES}
    operating_points = evaluate_operating_points(preds_by_class, gts_by_class)
    aps = [m["ap50"] for m in per_class.values() if m["ap50"] is not None]
    report = {
        "dataset": args.dataset_name,
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "model_version": detector.model_version,
        "model_sha": detector.model_sha,
        "conf_threshold": args.conf,
        "nms_threshold": args.nms,
        "images_evaluated": len(latencies_ms),
        "images_missing": missing_images,
        "map50": round(float(np.mean(aps)), 4) if aps else None,
        "per_class": per_class,
        "operating_points": operating_points,
        "latency_ms": {
            "p50": round(float(np.percentile(latencies_ms, 50)), 2) if latencies_ms else None,
            "p95": round(float(np.percentile(latencies_ms, 95)), 2) if latencies_ms else None,
        },
    }
    text = json.dumps(report, indent=2)
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
