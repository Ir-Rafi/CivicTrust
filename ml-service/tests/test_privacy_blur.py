"""Runtime tests for the CivicTrust ML privacy-blurring service."""

from __future__ import annotations

import base64
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import PrivacyBox, app, blur_image_regions

client = TestClient(app)
INFERENCE_HEADERS = {"Authorization": "Bearer local-inference-test-token"}


@pytest.fixture(autouse=True)
def configure_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main, "ML_SERVICE_TOKEN", INFERENCE_HEADERS["Authorization"].removeprefix("Bearer "))


@pytest.mark.parametrize("path", ["/v1/privacy/blur", "/v1/road-damage/detect"])
def test_inference_authentication_precedes_json_parsing(path: str, monkeypatch: pytest.MonkeyPatch) -> None:
    assert client.post(path, content=b"").status_code == 401
    assert client.post(path, headers={"Authorization": "Bearer wrong"}, content=b"").status_code == 401
    monkeypatch.setattr(main, "ML_SERVICE_TOKEN", "")
    assert client.post(path, headers=INFERENCE_HEADERS, content=b"").status_code == 503


@pytest.mark.parametrize("path", ["/v1/privacy/blur", "/v1/road-damage/detect"])
def test_inference_bounds_streamed_request_size(path: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main, "MAX_INFERENCE_BODY", 24)
    chunks = iter([b'{"image_base64":"', b'A' * 12, b'"}'])
    res = client.post(path, headers={**INFERENCE_HEADERS, "Content-Type": "application/json"}, content=chunks)
    assert res.status_code == 413


def _encode_jpeg(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    assert ok
    return buf.tobytes()


def test_health_reports_both_pinned_models_loaded() -> None:
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["face_model_loaded"] is True
    assert body["plate_model_loaded"] is True
    assert isinstance(body["face_model_sha"], str) and len(body["face_model_sha"]) == 12
    assert isinstance(body["plate_model_sha"], str) and len(body["plate_model_sha"]) == 12


def test_blur_endpoint_processes_clean_road_scene() -> None:
    # Plain dark asphalt-like synthetic image with no faces or licence plates
    img = np.full((480, 640, 3), 70, dtype=np.uint8)
    cv2.line(img, (0, 240), (640, 240), (200, 200, 200), 4)
    b64 = base64.b64encode(_encode_jpeg(img)).decode("ascii")

    res = client.post("/v1/privacy/blur", headers=INFERENCE_HEADERS, json={"image_base64": b64, "mime_type": "image/jpeg"})
    assert res.status_code == 200
    body = res.json()
    assert body["uncertain"] is False
    assert body["detector_version"] == "yunet-2023mar+yolov9t-640-plate-v2"
    assert body["boxes"] == []
    out_bytes = base64.b64decode(body["blurred_image_base64"])
    decoded = cv2.imdecode(np.frombuffer(out_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    assert decoded is not None and decoded.shape == img.shape


@pytest.mark.parametrize("height,width,calls", [(800, 1000, 5), (1000, 500, 3), (500, 1000, 3), (480, 640, 1)])
def test_plate_crop_offsets_and_duplicate_coverage(monkeypatch, height, width, calls):
    windows = []

    def predict(crop):
        h, w = crop.shape[:2]
        windows.append((h, w))
        if len(windows) not in (1, calls):
            return []
        offset = 0 if len(windows) == 1 else 5
        return [SimpleNamespace(
            bounding_box=SimpleNamespace(x1=w - 80 - offset, y1=h - 50, x2=w - 10, y2=h - 10),
            confidence=0.8 if not offset else 0.4,
        )]

    monkeypatch.setattr(main, "_get_plate_detector", lambda: SimpleNamespace(predict=predict))
    boxes, missing = main._detect_plates_yolov9(np.zeros((height, width, 3), dtype=np.uint8))
    assert len(windows) == calls
    assert not missing and len(boxes) == 1
    assert boxes[0].confidence == (0.8 if calls == 1 else 0.4)
    left = width - (80 if calls == 1 else 85)
    assert boxes[0].bbox == pytest.approx((left / width, 1 - 50 / height, 1 - 10 / width, 1 - 10 / height))


def test_blur_image_regions_obscures_target_pixels_only() -> None:
    img = np.zeros((200, 200, 3), dtype=np.uint8)
    # High-contrast checkerboard inside the target box and outside
    img[40:100, 40:100:2] = 255
    img[140:180, 140:180] = 180

    blurred = blur_image_regions(img, [PrivacyBox(kind="license_plate", bbox=(0.2, 0.2, 0.5, 0.5), confidence=0.9)])
    # Inside box variance must drop dramatically after Gaussian blur
    assert float(blurred[50:90, 50:90].std()) < float(img[50:90, 50:90].std()) * 0.25
    # Unrelated region remains intact
    assert np.array_equal(blurred[140:180, 140:180], img[140:180, 140:180])


def test_blur_endpoint_rejects_corrupt_image() -> None:
    b64 = base64.b64encode(b"not-a-valid-image").decode("ascii")
    res = client.post("/v1/privacy/blur", headers=INFERENCE_HEADERS, json={"image_base64": b64, "mime_type": "image/jpeg"})
    assert res.status_code == 400


def test_blur_endpoint_handles_repo_sample_image() -> None:
    sample = Path(__file__).resolve().parents[2] / "Docs" / "storyboard" / "preview.png"
    if not sample.is_file():
        return
    b64 = base64.b64encode(sample.read_bytes()).decode("ascii")
    res = client.post("/v1/privacy/blur", headers=INFERENCE_HEADERS, json={"image_base64": b64, "mime_type": "image/png"})
    assert res.status_code == 200
    body = res.json()
    assert body["uncertain"] is False
    assert body["duration_ms"] >= 0
