"""CivicTrust ML Inference Service.

Phase 1: POST /v1/privacy/blur — server-side face + licence-plate detection and blurring.
  - Faces: OpenCV Zoo `face_detection_yunet_2023mar.onnx` (MIT)
  - Licence plates: `open-image-models` `yolo-v9-t-640-license-plates-end2end.onnx` (MIT)
Phase 2: POST /v1/road-damage/detect — YOLOX-Nano ONNX road-damage detector (added after RDD2022 training).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from pathlib import Path
from typing import Literal

os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", "16000000")

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send
from open_image_models import create_detector
from open_image_models.detection.core.base import ObjectDetector
from pydantic import BaseModel, Field

from app.road_damage import YoloxRoadDamageDetector

BASE_DIR = Path(__file__).resolve().parent.parent
FACE_MODEL_PATH = Path(os.getenv("FACE_MODEL_PATH", str(BASE_DIR / "models" / "face_detection_yunet_2023mar.onnx")))
PLATE_MODEL_PATH = Path(
    os.getenv("PLATE_MODEL_PATH", str(BASE_DIR / "models" / "yolo-v9-t-640-license-plates-end2end.onnx"))
)
# YOLOX-S v2 (58.40% test mAP@0.5) when its verified export is present, else YOLOX-Nano v1 (41.99%).
ROAD_DAMAGE_MODEL_CANDIDATES = ("yolox_s_rdd2022.onnx", "yolox_nano_rdd2022.onnx")


def _default_road_damage_model(models_dir: Path) -> Path:
    for name in ROAD_DAMAGE_MODEL_CANDIDATES:
        if (models_dir / name).is_file():
            return models_dir / name
    return models_dir / ROAD_DAMAGE_MODEL_CANDIDATES[-1]


ROAD_DAMAGE_MODEL_PATH = Path(
    os.getenv("ROAD_DAMAGE_MODEL_PATH", "").strip() or str(_default_road_damage_model(BASE_DIR / "models"))
)
FACE_SCORE_THRESHOLD = float(os.getenv("FACE_SCORE_THRESHOLD", "0.45"))
PLATE_SCORE_THRESHOLD = float(os.getenv("PLATE_SCORE_THRESHOLD", "0.35"))
# Must not exceed YOLOX_AFTER_RESIDUAL_CONF in web/src/lib/road-damage-rules.ts: the web app decides
# "residual damage" from 0.20, so the service has to return boxes down to 0.20 (a web test checks this).
ROAD_DAMAGE_CONF_THRESHOLD = float(os.getenv("ROAD_DAMAGE_CONF_THRESHOLD", "0.20"))
ROAD_DAMAGE_NMS_THRESHOLD = float(os.getenv("ROAD_DAMAGE_NMS_THRESHOLD", "0.45"))
BOX_PADDING_RATIO = float(os.getenv("BOX_PADDING_RATIO", "0.14"))
ML_SERVICE_TOKEN = os.getenv("ML_SERVICE_TOKEN", "").strip()
MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_IMAGE_BASE64 = 4 * ((MAX_IMAGE_BYTES + 2) // 3)
MAX_INFERENCE_BODY = MAX_IMAGE_BASE64 + 1024


class InferenceRequestGuard:
    """Authenticate before parsing JSON and bound the actual body size."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return

        if not ML_SERVICE_TOKEN:
            await JSONResponse({"detail": "Inference authorization is not configured"}, status_code=503)(scope, receive, send)
            return
        authorization = Headers(scope=scope).get("authorization", "")
        if not hmac.compare_digest(authorization.encode("utf-8"), f"Bearer {ML_SERVICE_TOKEN}".encode("utf-8")):
            await JSONResponse(
                {"detail": "Unauthorized"}, status_code=401, headers={"WWW-Authenticate": "Bearer"}
            )(scope, receive, send)
            return

        received_bytes = 0

        async def bounded_receive():
            nonlocal received_bytes
            message = await receive()
            if message["type"] == "http.request":
                received_bytes += len(message.get("body", b""))
                if received_bytes > MAX_INFERENCE_BODY:
                    raise HTTPException(status_code=413, detail="Inference request is too large")
            return message

        await self.app(scope, bounded_receive, send)

app = FastAPI(title="CivicTrust ML Service", version="0.3.0")
app.add_middleware(InferenceRequestGuard)

_plate_detector: ObjectDetector | None = None
_road_damage_detector: YoloxRoadDamageDetector | None = None


def _file_short_sha(path: Path) -> str | None:
    if not path.is_file():
        return None
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:12]


def _get_plate_detector() -> ObjectDetector | None:
    global _plate_detector
    if _plate_detector is None and PLATE_MODEL_PATH.is_file():
        _plate_detector = create_detector(
            PLATE_MODEL_PATH,
            backend="yolo_v9",
            class_labels=("License Plate",),
            conf_thresh=PLATE_SCORE_THRESHOLD,
            providers=["CPUExecutionProvider"],
        )
    return _plate_detector


_road_damage_load_error: str | None = None


def _check_road_damage_export(model_path: Path) -> None:
    """The .meta.json settings (input size, thresholds) belong to one verified export: refuse other weights."""
    meta_path = model_path.with_suffix(".meta.json")
    if not meta_path.is_file():
        return
    expected = str(json.loads(meta_path.read_text(encoding="utf-8")).get("onnx_sha256", "")).strip().lower()
    if not expected:
        return
    h = hashlib.sha256()
    with model_path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    if h.hexdigest() != expected:
        raise ValueError(f"{model_path.name} does not match the SHA-256 in its .meta.json")


def _get_road_damage_detector() -> YoloxRoadDamageDetector | None:
    global _road_damage_detector, _road_damage_load_error
    if _road_damage_detector is None and _road_damage_load_error is None and ROAD_DAMAGE_MODEL_PATH.is_file():
        try:
            _check_road_damage_export(ROAD_DAMAGE_MODEL_PATH)
            _road_damage_detector = YoloxRoadDamageDetector(
                ROAD_DAMAGE_MODEL_PATH,
                conf_threshold=ROAD_DAMAGE_CONF_THRESHOLD,
                nms_threshold=ROAD_DAMAGE_NMS_THRESHOLD,
            )
        except ValueError as exc:  # weights that do not match their verified .meta.json stay unloaded
            _road_damage_load_error = str(exc)
            print(f"road-damage model not loaded: {exc}")
    return _road_damage_detector


class InferenceRequest(BaseModel):
    image_base64: str = Field(..., min_length=1, max_length=MAX_IMAGE_BASE64)
    mime_type: Literal["image/jpeg", "image/png", "image/webp"] = "image/jpeg"


class PrivacyBox(BaseModel):
    kind: Literal["face", "license_plate"]
    bbox: tuple[float, float, float, float]
    confidence: float


class BlurResponse(BaseModel):
    blurred_image_base64: str
    mime_type: Literal["image/jpeg", "image/png", "image/webp"] = "image/jpeg"
    detector_version: str
    duration_ms: int
    uncertain: bool
    boxes: list[PrivacyBox]


class RoadDamageDetection(BaseModel):
    class_name: Literal["road_crack", "pothole"]
    bbox: tuple[float, float, float, float]
    confidence: float


class RoadDamageResponse(BaseModel):
    status: Literal["ok", "model_unavailable", "error"]
    model_version: str | None = None
    model_sha: str | None = None
    input_size: int = 416
    duration_ms: int
    detections: list[RoadDamageDetection] = []
    error: str | None = None


def _decode_image(raw_bytes: bytes) -> np.ndarray:
    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("image exceeds the 4 MiB limit")
    try:
        img = cv2.imdecode(np.frombuffer(raw_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    except cv2.error as e:
        raise ValueError("could not decode image within the supported pixel limit") from e
    if img is None:
        raise ValueError("could not decode image")
    return img


def _detect_faces_yunet(img: np.ndarray) -> tuple[list[PrivacyBox], bool]:
    if not FACE_MODEL_PATH.is_file():
        return [], True
    h, w = img.shape[:2]
    detector = cv2.FaceDetectorYN.create(
        str(FACE_MODEL_PATH),
        "",
        (w, h),
        score_threshold=FACE_SCORE_THRESHOLD,
        nms_threshold=0.3,
        top_k=500,
    )
    _, faces = detector.detect(img)
    if faces is None or len(faces) == 0:
        return [], False
    boxes: list[PrivacyBox] = []
    for row in faces:
        x, y, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
        conf = float(row[-1])
        x1 = max(0.0, min(1.0, x / w))
        y1 = max(0.0, min(1.0, y / h))
        x2 = max(0.0, min(1.0, (x + bw) / w))
        y2 = max(0.0, min(1.0, (y + bh) / h))
        if x2 > x1 and y2 > y1:
            boxes.append(PrivacyBox(kind="face", bbox=(x1, y1, x2, y2), confidence=round(conf, 4)))
    return boxes, False


def _detect_plates_yolov9(img: np.ndarray) -> tuple[list[PrivacyBox], bool]:
    detector = _get_plate_detector()
    if detector is None:
        return [], True

    h, w = img.shape[:2]
    # The plate model resizes the entire frame to 640. Also inspect overlapping
    # corners on larger uploads so small motorcycle plates retain detail.
    windows = [(0, 0, w, h)]
    if max(w, h) > 640:
        side = round(0.60 * max(w, h))
        tw, th = min(w, side), min(h, side)
        windows.extend((x, y, tw, th) for y in sorted({0, h - th}) for x in sorted({0, w - tw}))
    boxes: list[PrivacyBox] = []
    for x, y, tw, th in windows:
        crop = np.ascontiguousarray(img[y:y + th, x:x + tw])
        for det in detector.predict(crop):
            bb = det.bounding_box
            x1 = (x + max(0, bb.x1)) / w
            y1 = (y + max(0, bb.y1)) / h
            x2 = (x + min(tw, bb.x2)) / w
            y2 = (y + min(th, bb.y2)) / h
            if x2 <= x1 or y2 <= y1:
                continue
            confidence = round(float(det.confidence), 4)
            # Preserve coverage and the lower confidence for officer review.
            for other in boxes:
                a, b, c, d = other.bbox
                overlap = max(0, min(c, x2) - max(a, x1)) * max(0, min(d, y2) - max(b, y1))
                smaller = min((c - a) * (d - b), (x2 - x1) * (y2 - y1))
                if overlap >= 0.6 * smaller:
                    other.bbox = (min(a, x1), min(b, y1), max(c, x2), max(d, y2))
                    other.confidence = min(confidence, other.confidence)
                    break
            else:
                boxes.append(PrivacyBox(kind="license_plate", bbox=(x1, y1, x2, y2), confidence=confidence))
    return boxes, False


def blur_image_regions(img: np.ndarray, boxes: list[PrivacyBox]) -> np.ndarray:
    """Apply heavy Gaussian blur with padding over each sensitive region."""
    out = img.copy()
    h, w = out.shape[:2]
    for box in boxes:
        x1n, y1n, x2n, y2n = box.bbox
        bw = (x2n - x1n) * w
        bh = (y2n - y1n) * h
        pad_x = bw * BOX_PADDING_RATIO
        pad_y = bh * BOX_PADDING_RATIO
        x1 = max(0, int(round(x1n * w - pad_x)))
        y1 = max(0, int(round(y1n * h - pad_y)))
        x2 = min(w, int(round(x2n * w + pad_x)))
        y2 = min(h, int(round(y2n * h + pad_y)))
        if x2 <= x1 or y2 <= y1:
            continue
        roi = out[y1:y2, x1:x2]
        k = max(21, int(max(x2 - x1, y2 - y1) * 0.45) | 1)
        out[y1:y2, x1:x2] = cv2.GaussianBlur(roi, (k, k), 0)
    return out


def process_image_bytes(raw_bytes: bytes) -> tuple[bytes, list[PrivacyBox], bool, str]:
    img = _decode_image(raw_bytes)

    face_boxes, face_missing = _detect_faces_yunet(img)
    plate_boxes, plate_missing = _detect_plates_yolov9(img)
    all_boxes = face_boxes + plate_boxes
    uncertain = face_missing or plate_missing

    blurred = blur_image_regions(img, all_boxes)
    ok, encoded = cv2.imencode(".jpg", blurred, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    if not ok:
        raise ValueError("failed to encode blurred jpeg")

    face_tag = "yunet-2023mar" if not face_missing else "face-missing"
    plate_tag = "yolov9t-640-plate-v2" if not plate_missing else "plate-missing"
    return encoded.tobytes(), all_boxes, uncertain, f"{face_tag}+{plate_tag}"


@app.get("/health")
def health():
    rd = _get_road_damage_detector()
    return {
        "ok": True,
        "face_model_loaded": FACE_MODEL_PATH.is_file(),
        "face_model_sha": _file_short_sha(FACE_MODEL_PATH),
        "plate_model_loaded": _get_plate_detector() is not None,
        "plate_model_sha": _file_short_sha(PLATE_MODEL_PATH),
        "road_damage_model_loaded": rd is not None,
        "road_damage_model_version": rd.model_version if rd is not None else None,
        "road_damage_model_sha": rd.model_sha if rd is not None else None,
        "road_damage_model_error": _road_damage_load_error,
    }


@app.post("/v1/privacy/blur", response_model=BlurResponse)
def privacy_blur(req: InferenceRequest):
    started = time.perf_counter()
    try:
        raw_bytes = base64.b64decode(req.image_base64, validate=True)
        blurred_bytes, boxes, uncertain, version = process_image_bytes(raw_bytes)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    return BlurResponse(
        blurred_image_base64=base64.b64encode(blurred_bytes).decode("ascii"),
        mime_type="image/jpeg",
        detector_version=version,
        duration_ms=int((time.perf_counter() - started) * 1000),
        uncertain=uncertain,
        boxes=boxes,
    )


@app.post("/v1/road-damage/detect", response_model=RoadDamageResponse)
def road_damage_detect(req: InferenceRequest):
    started = time.perf_counter()
    detector = _get_road_damage_detector()
    if detector is None:
        return RoadDamageResponse(
            status="model_unavailable",
            model_version=None,
            model_sha=None,
            duration_ms=int((time.perf_counter() - started) * 1000),
            detections=[],
            error=f"{ROAD_DAMAGE_MODEL_PATH.name}_not_loaded",
        )

    try:
        raw_bytes = base64.b64decode(req.image_base64, validate=True)
        img = _decode_image(raw_bytes)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    boxes = detector.detect(img)
    return RoadDamageResponse(
        status="ok",
        model_version=detector.model_version,
        model_sha=detector.model_sha,
        input_size=detector.input_size[0],
        duration_ms=int((time.perf_counter() - started) * 1000),
        detections=[
            RoadDamageDetection(class_name=b.class_name, bbox=b.bbox, confidence=b.confidence)
            for b in boxes
        ],
        error=None,
    )
