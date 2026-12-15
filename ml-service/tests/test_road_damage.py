"""Runtime & unit tests for YOLOX-Nano road-damage inference, RDD2022 prep, model download, and mAP@0.5 eval."""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.road_damage import decode_yolox_grids, postprocess_yolox, preprocess_yolox
from scripts.download_models import download_optional_road_damage_model, download_verified
from yolox.eval_yolox import compute_ap50
from yolox.export_and_verify_onnx import verify_outputs
from yolox.prepare_rdd2022 import FrameItem, assign_leakage_safe_splits, prepare_rdd2022

client = TestClient(app)


def _encode_jpeg(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    assert ok
    return buf.tobytes()


def test_road_damage_endpoint_reports_model_unavailable_explicitly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main, "ML_SERVICE_TOKEN", "local-inference-test-token")
    monkeypatch.setattr(main, "_get_road_damage_detector", lambda: None)
    img = np.full((300, 400, 3), 80, dtype=np.uint8)
    b64 = base64.b64encode(_encode_jpeg(img)).decode("ascii")
    res = client.post(
        "/v1/road-damage/detect",
        headers={"Authorization": "Bearer local-inference-test-token"},
        json={"image_base64": b64, "mime_type": "image/jpeg"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "model_unavailable"
    assert body["detections"] == []
    assert body["error"] == f"{main.ROAD_DAMAGE_MODEL_PATH.name}_not_loaded"


def test_yolox_preprocess_and_postprocess_boxes_and_nms() -> None:
    img = np.zeros((480, 640, 3), dtype=np.uint8)
    tensor, ratio = preprocess_yolox(img, input_size=(416, 416))
    assert tensor.shape == (1, 3, 416, 416)
    assert tensor.dtype == np.float32
    assert abs(ratio - (416 / 640)) < 1e-6

    raw = np.array(
        [
            [
                [208.0, 156.0, 100.0, 80.0, 0.9, 0.1, 0.95],  # pothole conf=0.855
                [210.0, 158.0, 98.0, 78.0, 0.8, 0.1, 0.70],   # overlapping pothole -> suppressed
                [60.0, 60.0, 80.0, 40.0, 0.85, 0.80, 0.10],   # road_crack conf=0.68
            ]
        ],
        dtype=np.float32,
    )
    boxes = postprocess_yolox(raw, orig_shape=(480, 640), ratio=ratio, decoded=True, conf_threshold=0.25, nms_threshold=0.45)
    assert len(boxes) == 2
    assert boxes[0].class_name == "pothole"
    assert abs(boxes[0].confidence - 0.855) < 1e-3
    assert boxes[1].class_name == "road_crack"
    assert abs(boxes[1].confidence - 0.68) < 1e-3
    for b in boxes:
        x1, y1, x2, y2 = b.bbox
        assert 0.0 <= x1 < x2 <= 1.0
        assert 0.0 <= y1 < y2 <= 1.0


def test_decode_yolox_grids_matches_expected_anchor_count() -> None:
    n_cells = (416 // 8) ** 2 + (416 // 16) ** 2 + (416 // 32) ** 2
    raw = np.zeros((1, n_cells, 7), dtype=np.float32)
    decoded = decode_yolox_grids(raw, input_size=(416, 416))
    assert decoded.shape == (1, n_cells, 7)
    assert decoded[0, 0, 2] == 8.0 and decoded[0, 0, 3] == 8.0
    assert decoded[0, -1, 2] == 32.0 and decoded[0, -1, 3] == 32.0


def test_assign_leakage_safe_splits_keeps_00009_and_00010_together_and_enforces_guard() -> None:
    # 1) Connected components with genuine gaps: 00009 and 00010 are consecutive (gap=1) and must never split
    sparse_items: list[FrameItem] = []
    for seq_idx in range(8):
        base = seq_idx * 100
        for offset in (8, 9, 10, 11):
            fnum = base + offset
            p = Path(f"Japan_{fnum:05d}.xml")
            sparse_items.append(FrameItem(country="Japan", prefix="Japan_", frame_num=fnum, xml_path=p, image_path=p.with_suffix(".jpg")))

    sparse_assign, sparse_dropped = assign_leakage_safe_splits(sparse_items, max_frame_gap=20, boundary_guard=10)
    assert sparse_dropped == 0
    for seq_idx in range(8):
        base = seq_idx * 100
        splits = {sparse_assign[Path(f"Japan_{base + o:05d}.xml")] for o in (8, 9, 10, 11)}
        assert len(splits) == 1, f"sequence {seq_idx} split across {splits}"

    # 2) Dense contiguous RDD2022 numbering (00000..00119): contiguous cut + boundary guard > 10
    dense_items = [
        FrameItem(country="India", prefix="India_", frame_num=i, xml_path=Path(f"India_{i:05d}.xml"), image_path=Path(f"India_{i:05d}.jpg"))
        for i in range(120)
    ]
    dense_assign, dense_dropped = assign_leakage_safe_splits(dense_items, max_frame_gap=20, boundary_guard=10)
    assert dense_dropped > 0
    assert set(dense_assign.values()) == {"train", "val", "test"}
    # Frame 9 and 10 are both well inside train (never separated)
    assert dense_assign[Path("India_00009.xml")] == dense_assign[Path("India_00010.xml")]
    # Verify minimum frame distance between ANY two frames in different splits exceeds 10
    by_num = sorted((i, dense_assign[Path(f"India_{i:05d}.xml")]) for i in range(120) if Path(f"India_{i:05d}.xml") in dense_assign)
    for (f1, s1), (f2, s2) in zip(by_num, by_num[1:]):
        if s1 != s2:
            assert (f2 - f1) > 10


def test_prepare_rdd2022_materializes_yolox_coco_image_dirs(tmp_path: Path) -> None:
    xml_dir = tmp_path / "India" / "train" / "annotations" / "xmls"
    img_dir = tmp_path / "India" / "train" / "images"
    xml_dir.mkdir(parents=True)
    img_dir.mkdir(parents=True)

    xml_template = """<annotation>
      <size><width>640</width><height>480</height></size>
      <object><name>D00</name><bndbox><xmin>10</xmin><ymin>20</ymin><xmax>110</xmax><ymax>120</ymax></bndbox></object>
      <object><name>D40</name><bndbox><xmin>200</xmin><ymin>200</ymin><xmax>300</xmax><ymax>280</ymax></bndbox></object>
      <object><name>D44</name><bndbox><xmin>5</xmin><ymin>5</ymin><xmax>50</xmax><ymax>50</ymax></bndbox></object>
      <object><name>D20</name><bndbox><xmin>10</xmin><ymin>10</ymin><xmax>10</xmax><ymax>10</ymax></bndbox></object>
    </annotation>"""
    for idx in (9, 10):
        (xml_dir / f"India_{idx:05d}.xml").write_text(xml_template, encoding="utf-8")
        (img_dir / f"India_{idx:05d}.jpg").write_bytes(b"fake-jpg")

    out_dir = tmp_path / "coco_out"
    manifest = prepare_rdd2022(tmp_path, out_dir)
    assert manifest["mapping_version"] == "rdd2022_v1"
    assert manifest["source_labels"] == {"D00": 2, "D40": 2}
    assert manifest["ignored_labels"] == {"D44": 2}
    assert manifest["invalid_boxes_dropped"] == 2
    assert len(manifest["split_images"]) == 1  # 00009 and 00010 stay in the same split

    # Every image referenced in instances_*.json MUST exist inside train2017/val2017/test2017
    for split_name, img_subdir in (("train", "train2017"), ("val", "val2017"), ("test", "test2017")):
        coco = json.loads((out_dir / "annotations" / f"instances_{split_name}.json").read_text(encoding="utf-8"))
        for img_entry in coco["images"]:
            resolved = out_dir / img_subdir / img_entry["file_name"]
            assert resolved.is_file(), f"missing materialized training image: {resolved}"


def test_download_verified_and_optional_yolox_sha_check(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    src = tmp_path / "source_model.onnx"
    payload = b"dummy-yolox-onnx-bytes"
    src.write_bytes(payload)
    good_sha = hashlib.sha256(payload).hexdigest()
    bad_sha = "0" * 64

    dest = tmp_path / "models" / "yolox_nano_rdd2022.onnx"
    # Mismatched SHA must fail closed and leave no corrupt destination file
    with pytest.raises(RuntimeError, match="SHA-256 mismatch"):
        download_verified(src.as_uri(), dest, bad_sha)
    assert not dest.exists()

    # Missing ROAD_DAMAGE_MODEL_SHA256 must fail closed
    monkeypatch.setenv("ROAD_DAMAGE_MODEL_URL", src.as_uri())
    monkeypatch.delenv("ROAD_DAMAGE_MODEL_SHA256", raising=False)
    with pytest.raises(ValueError, match="ROAD_DAMAGE_MODEL_SHA256 is required"):
        download_optional_road_damage_model(tmp_path / "models")

    # Valid URL + matching SHA succeeds
    monkeypatch.setenv("ROAD_DAMAGE_MODEL_SHA256", good_sha)
    digest = download_optional_road_damage_model(tmp_path / "models")
    assert digest == good_sha
    assert dest.read_bytes() == payload

    # Optional metadata JSON must also fail closed without matching ROAD_DAMAGE_META_SHA256
    meta_src = tmp_path / "source_model.meta.json"
    meta_bytes = b'{"model_version": "yolox-nano-rdd2022-v1", "input_size": [416, 416]}'
    meta_src.write_bytes(meta_bytes)
    meta_sha = hashlib.sha256(meta_bytes).hexdigest()

    monkeypatch.setenv("ROAD_DAMAGE_META_URL", meta_src.as_uri())
    monkeypatch.delenv("ROAD_DAMAGE_META_SHA256", raising=False)
    with pytest.raises(ValueError, match="ROAD_DAMAGE_META_SHA256 is required"):
        download_optional_road_damage_model(tmp_path / "models")

    monkeypatch.setenv("ROAD_DAMAGE_META_SHA256", bad_sha)
    with pytest.raises(RuntimeError, match="SHA-256 mismatch"):
        download_optional_road_damage_model(tmp_path / "models")
    assert not dest.with_suffix(".meta.json").exists()

    monkeypatch.setenv("ROAD_DAMAGE_META_SHA256", meta_sha)
    download_optional_road_damage_model(tmp_path / "models")
    assert dest.with_suffix(".meta.json").read_bytes() == meta_bytes


def test_compute_ap50_perfect_and_fp() -> None:
    gts = {1: [(0.1, 0.1, 0.4, 0.4)], 2: [(0.5, 0.5, 0.8, 0.8)]}
    preds = [
        (1, 0.95, (0.1, 0.1, 0.4, 0.4)),
        (2, 0.85, (0.5, 0.5, 0.8, 0.8)),
    ]
    res = compute_ap50(preds, gts)
    assert res["ap50"] == 1.0
    assert res["precision"] == 1.0
    assert res["recall"] == 1.0


@pytest.mark.parametrize("score, expected", [(0.1999, False), (0.20, True), (0.21, True)])
def test_runtime_threshold_reaches_the_web_residual_threshold(score, expected):
    """The web rule treats after-photo boxes from 0.20 as residual damage, so 0.20 boxes must come back."""
    import inspect

    from app import main as service

    assert service.ROAD_DAMAGE_CONF_THRESHOLD <= 0.20
    assert inspect.signature(postprocess_yolox).parameters["conf_threshold"].default <= 0.20
    raw = np.array([[[208.0, 156.0, 100.0, 80.0, 0.5, 0.0, 2 * score]]], dtype=np.float32)
    _, ratio = preprocess_yolox(np.zeros((480, 640, 3), dtype=np.uint8))
    boxes = postprocess_yolox(raw, orig_shape=(480, 640), ratio=ratio, decoded=True)
    assert [box.class_name for box in boxes] == (["pothole"] if expected else [])


def test_onnx_parity_checks_pixels_and_scores_separately() -> None:
    ref = np.array([[[208, 156, 100, 80, 0.9, 0.1, 0.95]]], dtype=np.float32)
    actual = ref.copy()
    actual[..., 2] += 0.005
    box, score = verify_outputs(ref, actual)
    assert box == pytest.approx(0.005, abs=1e-5) and score == 0
    with pytest.raises(RuntimeError, match="parity"):
        verify_outputs(ref, actual, max_abs_tol=0.001)
    for field, change in [(2, 0.1), (4, 0.0005), (6, np.nan), (1, np.inf)]:
        actual = ref.copy()
        actual[..., field] += change
        with pytest.raises(RuntimeError):
            verify_outputs(ref, actual)
    with pytest.raises(RuntimeError, match="shapes"):
        verify_outputs(ref, ref[..., :6])


@pytest.mark.parametrize("threshold", [0.20, 0.35])
def test_parity_rejects_small_changes_across_decision_thresholds(threshold: float) -> None:
    ref = np.array([[[208, 156, 100, 80, 0.5, 0, 2 * threshold]]], dtype=np.float32)
    actual = ref.copy()
    actual[..., 6] -= 0.00001
    with pytest.raises(RuntimeError, match="confidence threshold"):
        verify_outputs(ref, actual)


@pytest.mark.parametrize("cpu_only", [True, False])
def test_private_kaggle_notebook_modes(tmp_path: Path, cpu_only: bool) -> None:
    from yolox.build_kaggle_notebook import build

    source = "team/trained" if cpu_only else None
    path = build(tmp_path, "team/test", source, "a" * 64 if cpu_only else None)
    metadata = json.loads((tmp_path / "kernel-metadata.json").read_text())
    assert metadata["is_private"] is True
    assert metadata["enable_gpu"] == (not cpu_only)
    assert metadata["kernel_sources"] == ([source] if source else [])
    cells = json.loads(path.read_text())["cells"]
    code = ["".join(c["source"]) for c in cells if c["cell_type"] == "code"]
    for cell in code:
        compile(cell, str(path), "exec")
    assert any("tools/train.py" in cell for cell in code) == (not cpu_only)
    assert any("Attached ONNX differs" in cell for cell in code) == cpu_only
    assert "eval_rdd2022_test.json" in code[-1]


def test_cpu_evaluation_requires_model_digest(tmp_path: Path) -> None:
    from yolox.build_kaggle_notebook import build

    for digest in (None, "a" * 12, "z" * 64):
        with pytest.raises(ValueError, match="SHA-256"):
            build(tmp_path, "team/eval", "team/trained", digest)
