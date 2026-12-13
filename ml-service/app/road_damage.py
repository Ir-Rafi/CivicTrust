"""YOLOX-Nano ONNX road-damage detector (road_crack, pothole) for CivicTrust ML service.

Matches Megvii YOLOX ValTransform(legacy=False): BGR float32 in [0..255], top-left letterbox
with pad value 114.0, CHW layout. Supports both `decode_in_inference=True` ONNX exports and
raw multi-stride grid outputs (strides 8, 16, 32).
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import cv2
import numpy as np
import onnxruntime as ort

ROAD_DAMAGE_CLASSES: tuple[Literal["road_crack", "pothole"], ...] = ("road_crack", "pothole")
YOLOX_STRIDES = (8, 16, 32)


@dataclass(frozen=True)
class RoadDamageBox:
    class_name: Literal["road_crack", "pothole"]
    bbox: tuple[float, float, float, float]
    confidence: float


def sha256_short(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:12]


def preprocess_yolox(img: np.ndarray, input_size: tuple[int, int] = (416, 416)) -> tuple[np.ndarray, float]:
    """Top-left letterbox resize (pad 114) + CHW float32 BGR tensor matching Megvii YOLOX."""
    in_h, in_w = input_size
    h, w = img.shape[:2]
    ratio = min(in_h / float(h), in_w / float(w))
    resized_w, resized_h = max(1, int(w * ratio)), max(1, int(h * ratio))
    resized = cv2.resize(img, (resized_w, resized_h), interpolation=cv2.INTER_LINEAR)

    padded = np.full((in_h, in_w, 3), 114, dtype=np.uint8)
    padded[:resized_h, :resized_w] = resized
    tensor = np.ascontiguousarray(padded.transpose((2, 0, 1)), dtype=np.float32)[None, ...]
    return tensor, ratio


def decode_yolox_grids(outputs: np.ndarray, input_size: tuple[int, int] = (416, 416)) -> np.ndarray:
    """Decode raw YOLOX grid offsets into [N, 5 + C] pixel-space (cx, cy, w, h, obj, cls...)."""
    grids = []
    expanded_strides = []
    in_h, in_w = input_size
    for stride in YOLOX_STRIDES:
        gh, gw = in_h // stride, in_w // stride
        xv, yv = np.meshgrid(np.arange(gw), np.arange(gh))
        grid = np.stack((xv, yv), axis=2).reshape(1, -1, 2)
        grids.append(grid)
        expanded_strides.append(np.full((1, grid.shape[1], 1), stride, dtype=np.float32))

    grids_cat = np.concatenate(grids, axis=1).astype(np.float32)
    strides_cat = np.concatenate(expanded_strides, axis=1)

    decoded = outputs.copy()
    decoded[..., :2] = (decoded[..., :2] + grids_cat) * strides_cat
    decoded[..., 2:4] = np.exp(decoded[..., 2:4]) * strides_cat
    return decoded


def postprocess_yolox(
    raw_output: np.ndarray,
    orig_shape: tuple[int, int],
    ratio: float,
    *,
    input_size: tuple[int, int] = (416, 416),
    decoded: bool = True,
    conf_threshold: float = 0.20,
    nms_threshold: float = 0.45,
) -> list[RoadDamageBox]:
    """Convert YOLOX ONNX output `[1, N, 5 + num_classes]` into normalized NMS-filtered boxes."""
    arr = raw_output
    if arr.ndim == 2:
        arr = arr[None, ...]
    if not decoded:
        arr = decode_yolox_grids(arr, input_size=input_size)

    preds = arr[0]
    num_classes = len(ROAD_DAMAGE_CLASSES)
    if preds.ndim != 2 or preds.shape[1] < 5 + num_classes:
        raise ValueError(f"unexpected YOLOX output shape {preds.shape}")

    obj = preds[:, 4:5]
    cls_scores = preds[:, 5 : 5 + num_classes]
    scores = obj * cls_scores
    class_ids = np.argmax(scores, axis=1)
    class_confs = scores[np.arange(len(preds)), class_ids]

    keep = class_confs >= conf_threshold
    if not np.any(keep):
        return []

    kept_boxes = preds[keep, :4]
    kept_confs = class_confs[keep]
    kept_cls = class_ids[keep]

    orig_h, orig_w = orig_shape
    cx, cy, bw, bh = kept_boxes[:, 0], kept_boxes[:, 1], kept_boxes[:, 2], kept_boxes[:, 3]
    x1 = np.clip((cx - bw / 2.0) / ratio, 0.0, float(orig_w))
    y1 = np.clip((cy - bh / 2.0) / ratio, 0.0, float(orig_h))
    x2 = np.clip((cx + bw / 2.0) / ratio, 0.0, float(orig_w))
    y2 = np.clip((cy + bh / 2.0) / ratio, 0.0, float(orig_h))

    results: list[RoadDamageBox] = []
    for cls_idx, cls_name in enumerate(ROAD_DAMAGE_CLASSES):
        mask = kept_cls == cls_idx
        if not np.any(mask):
            continue
        c_x1, c_y1, c_x2, c_y2 = x1[mask], y1[mask], x2[mask], y2[mask]
        c_scores = kept_confs[mask].tolist()
        xywh = [[float(a), float(b), float(max(1.0, c - a)), float(max(1.0, d - b))] for a, b, c, d in zip(c_x1, c_y1, c_x2, c_y2)]
        # The inclusive cutoff was applied above. OpenCV uses a strict > and
        # would otherwise drop residual damage scored exactly 0.20.
        indices = cv2.dnn.NMSBoxes(xywh, c_scores, 0.0, nms_threshold)
        for idx in np.array(indices).flatten().tolist():
            nx1 = max(0.0, min(1.0, float(c_x1[idx]) / orig_w))
            ny1 = max(0.0, min(1.0, float(c_y1[idx]) / orig_h))
            nx2 = max(0.0, min(1.0, float(c_x2[idx]) / orig_w))
            ny2 = max(0.0, min(1.0, float(c_y2[idx]) / orig_h))
            if nx2 > nx1 and ny2 > ny1:
                results.append(
                    RoadDamageBox(
                        class_name=cls_name,
                        bbox=(round(nx1, 4), round(ny1, 4), round(nx2, 4), round(ny2, 4)),
                        confidence=round(float(c_scores[idx]), 4),
                    )
                )

    results.sort(key=lambda b: b.confidence, reverse=True)
    return results


class YoloxRoadDamageDetector:
    def __init__(
        self,
        model_path: Path,
        *,
        conf_threshold: float | None = None,
        nms_threshold: float | None = None,
        decoded: bool | None = None,
    ) -> None:
        self.model_path = Path(model_path)
        meta_path = self.model_path.with_suffix(".meta.json")
        meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.is_file() else {}

        size = meta.get("input_size", [416, 416])
        self.input_size: tuple[int, int] = (int(size[0]), int(size[1]))
        self.model_version: str = str(meta.get("model_version", f"yolox-nano-{self.model_path.stem}"))
        self.model_sha: str = sha256_short(self.model_path)
        self.decoded: bool = bool(meta.get("decode_in_inference", True)) if decoded is None else decoded
        self.conf_threshold: float = float(meta.get("conf_threshold", 0.20)) if conf_threshold is None else conf_threshold
        self.nms_threshold: float = float(meta.get("nms_threshold", 0.45)) if nms_threshold is None else nms_threshold

        self._session = ort.InferenceSession(str(self.model_path), providers=["CPUExecutionProvider"])
        self._input_name = self._session.get_inputs()[0].name

    def detect(self, img: np.ndarray) -> list[RoadDamageBox]:
        tensor, ratio = preprocess_yolox(img, input_size=self.input_size)
        raw = self._session.run(None, {self._input_name: tensor})[0]
        return postprocess_yolox(
            raw,
            orig_shape=img.shape[:2],
            ratio=ratio,
            input_size=self.input_size,
            decoded=self.decoded,
            conf_threshold=self.conf_threshold,
            nms_threshold=self.nms_threshold,
        )
