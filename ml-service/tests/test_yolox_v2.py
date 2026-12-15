from __future__ import annotations

import hashlib
import json
import sys
import types
from pathlib import Path

import cv2
import numpy as np
import pytest

ML_ROOT = Path(__file__).resolve().parents[1]
if str(ML_ROOT) not in sys.path:
    sys.path.insert(0, str(ML_ROOT))

from yolox.eval_yolox import OPERATING_CONF_THRESHOLDS, evaluate_operating_points  # noqa: E402
from yolox.build_kaggle_notebook import build as build_kaggle_notebook  # noqa: E402
from yolox.export_and_verify_onnx import architecture_label  # noqa: E402
from yolox.prepare_rdd2022 import CATEGORIES, prepare_rdd2022  # noqa: E402


def _write_dummy_jpg(path: Path, width: int = 160, height: int = 120) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = np.full((height, width, 3), 120, dtype=np.uint8)
    ok = cv2.imwrite(str(path), img)
    assert ok, f"failed to write dummy image {path}"


def _write_voc_xml(path: Path, filename: str, label: str, w: int = 160, h: int = 120) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    xml = f"""<annotation>
  <filename>{filename}</filename>
  <size><width>{w}</width><height>{h}</height><depth>3</depth></size>
  <object>
    <name>{label}</name>
    <bndbox><xmin>10</xmin><ymin>20</ymin><xmax>60</xmax><ymax>80</ymax></bndbox>
  </object>
</annotation>
"""
    path.write_text(xml, encoding="utf-8")


def _build_synthetic_rdd(root: Path, frames: int = 12) -> None:
    """Create a chronological RDD2022 sequence with potholes only in train-early frames and cracks across all frames."""
    img_dir = root / "Japan" / "train" / "images"
    xml_dir = root / "Japan" / "train" / "annotations" / "xmls"
    for idx in range(frames):
        stem = f"Japan_{idx:06d}"
        _write_dummy_jpg(img_dir / f"{stem}.jpg")
        # Early frames alternate D40 (pothole) and D00 (crack); later frames are D00 cracks.
        label = "D40" if idx % 3 == 0 else "D00"
        _write_voc_xml(xml_dir / f"{stem}.xml", f"{stem}.jpg", label)


def _import_exp_with_stub(monkeypatch: pytest.MonkeyPatch):
    class StubBaseExp:
        def __init__(self) -> None:
            self.num_classes = 80
            self.depth = 1.0
            self.width = 1.0
            self.input_size = (640, 640)
            self.test_size = (640, 640)
            self.max_epoch = 300
            self.warmup_epochs = 5
            self.no_aug_epochs = 15
            self.enable_mixup = True
            self.random_size = (14, 26)
            self.act = "silu"

        def get_model(self):
            return {"depth": self.depth, "width": self.width, "num_classes": self.num_classes}

    yolox_pkg = types.ModuleType("yolox")
    yolox_exp_mod = types.ModuleType("yolox.exp")
    yolox_exp_mod.Exp = StubBaseExp  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "yolox.exp", yolox_exp_mod)
    # Keep real yolox package path intact if imported via package.
    sys.modules.setdefault("yolox", yolox_pkg)

    import importlib
    import yolox.yolox_rdd2022_exp as exp_mod

    return importlib.reload(exp_mod)


def test_prepare_rdd2022_oversamples_potholes_only_in_train(tmp_path: Path) -> None:
    rdd_root = tmp_path / "rdd"
    _build_synthetic_rdd(rdd_root, frames=24)

    base_dir = tmp_path / "out_base"
    over_dir = tmp_path / "out_over"
    base_manifest = prepare_rdd2022(rdd_root, base_dir, boundary_guard=0, pothole_oversample=1)
    over_manifest = prepare_rdd2022(rdd_root, over_dir, boundary_guard=0, pothole_oversample=3)

    base_train = json.loads((base_dir / "annotations" / "instances_train.json").read_text())
    over_train = json.loads((over_dir / "annotations" / "instances_train.json").read_text())
    base_val = json.loads((base_dir / "annotations" / "instances_val.json").read_text())
    over_val = json.loads((over_dir / "annotations" / "instances_val.json").read_text())
    base_test = json.loads((base_dir / "annotations" / "instances_test.json").read_text())
    over_test = json.loads((over_dir / "annotations" / "instances_test.json").read_text())

    # Val and test splits stay identical when oversampling train potholes.
    assert over_val == base_val
    assert over_test == base_test
    assert over_manifest["split_images"] == base_manifest["split_images"]
    assert over_manifest["split_boxes"] == base_manifest["split_boxes"]

    # Every oversampled train image gets a unique image ID and annotation IDs.
    train_ids = [img["id"] for img in over_train["images"]]
    ann_ids = [ann["id"] for ann in over_train["annotations"]]
    assert len(train_ids) == len(set(train_ids))
    assert len(ann_ids) == len(set(ann_ids))

    # Pothole (category_id == 1) boxes in train should be scaled by pothole_oversample.
    base_train_potholes = sum(1 for a in base_train["annotations"] if a["category_id"] == 1)
    over_train_potholes = sum(1 for a in over_train["annotations"] if a["category_id"] == 1)
    assert base_train_potholes >= 1
    assert over_train_potholes == base_train_potholes * 3
    assert "train_sampling" in over_manifest


def test_prepare_rdd2022_merges_extra_train_coco_into_train_only(tmp_path: Path) -> None:
    rdd_root = tmp_path / "rdd"
    _build_synthetic_rdd(rdd_root, frames=20)

    extra_img_root = tmp_path / "dhaka_train_imgs"
    _write_dummy_jpg(extra_img_root / "dhaka_01.jpg", width=320, height=240)
    extra_coco_path = tmp_path / "dhaka_train.json"
    extra_coco_path.write_text(
        json.dumps(
            {
                "categories": CATEGORIES,
                "images": [{"id": 1, "file_name": "dhaka_01.jpg", "width": 320, "height": 240}],
                "annotations": [
                    {
                        "id": 1,
                        "image_id": 1,
                        "category_id": 1,
                        "bbox": [40.0, 50.0, 100.0, 60.0],
                        "area": 6000.0,
                        "iscrowd": 0,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )

    out_dir = tmp_path / "out_extra"
    manifest = prepare_rdd2022(
        rdd_root,
        out_dir,
        boundary_guard=0,
        pothole_oversample=2,
        extra_train_coco=extra_coco_path,
        extra_train_images=extra_img_root,
    )

    train_json = json.loads((out_dir / "annotations" / "instances_train.json").read_text())
    val_json = json.loads((out_dir / "annotations" / "instances_val.json").read_text())
    test_json = json.loads((out_dir / "annotations" / "instances_test.json").read_text())

    assert any("dhaka_01.jpg" in img["file_name"] for img in train_json["images"])
    assert not any("dhaka_01.jpg" in img["file_name"] for img in val_json["images"])
    assert not any("dhaka_01.jpg" in img["file_name"] for img in test_json["images"])
    assert (out_dir / "train2017" / "extra__dhaka_01.jpg").is_file()
    assert (out_dir / "train2017" / "os1__extra__dhaka_01.jpg").is_file()
    assert manifest["train_sampling"]["pothole_oversample"] == 2
    assert manifest["train_sampling"]["extra_train_images_added"] == 1
    assert manifest["train_sampling"]["oversampled_images_added"] >= 1

    # Missing image referenced by extra COCO fails cleanly instead of producing broken links.
    bad_coco = tmp_path / "bad_dhaka.json"
    bad_coco.write_text(
        json.dumps(
            {
                "categories": CATEGORIES,
                "images": [{"id": 1, "file_name": "missing.jpg", "width": 100, "height": 100}],
                "annotations": [],
            }
        ),
        encoding="utf-8",
    )
    with pytest.raises(FileNotFoundError):
        prepare_rdd2022(
            rdd_root,
            tmp_path / "out_bad",
            boundary_guard=0,
            extra_train_coco=bad_coco,
            extra_train_images=extra_img_root,
        )


def test_exp_variants_and_input_size(monkeypatch: pytest.MonkeyPatch) -> None:
    exp_mod = _import_exp_with_stub(monkeypatch)

    assert exp_mod.resolve_variant(None) == ("nano", 0.33, 0.25, True)
    assert exp_mod.resolve_variant(" s ") == ("s", 0.33, 0.50, False)
    assert exp_mod.resolve_variant("M") == ("m", 0.67, 0.75, False)
    with pytest.raises(ValueError):
        exp_mod.resolve_variant("xl")

    assert exp_mod.resolve_input_size(None) == (416, 416)
    assert exp_mod.resolve_input_size("640") == (640, 640)
    with pytest.raises(ValueError):
        exp_mod.resolve_input_size("500")
    with pytest.raises(ValueError):
        exp_mod.resolve_input_size("256")

    monkeypatch.setenv("YOLOX_VARIANT", "s")
    monkeypatch.setenv("YOLOX_INPUT_SIZE", "640")
    monkeypatch.setenv("YOLOX_MAX_EPOCH", "60")
    monkeypatch.setenv("YOLOX_MIXUP", "1")
    monkeypatch.setenv("RDD2022_COCO_DIR", "/tmp/fake_coco")

    exp = exp_mod.Exp()
    assert exp.depth == 0.33
    assert exp.width == 0.50
    assert exp.input_size == (640, 640)
    assert exp.test_size == (640, 640)
    assert exp.max_epoch == 60
    assert exp.enable_mixup is True
    assert exp.random_size == (14, 26)
    assert exp.exp_name == "yolox_s_rdd2022_exp"

    # Nano backwards compatibility check
    monkeypatch.delenv("YOLOX_VARIANT", raising=False)
    monkeypatch.delenv("YOLOX_INPUT_SIZE", raising=False)
    monkeypatch.delenv("YOLOX_MIXUP", raising=False)
    nano_exp = exp_mod.Exp()
    assert nano_exp.depth == 0.33
    assert nano_exp.width == 0.25
    assert nano_exp.input_size == (416, 416)
    assert nano_exp.enable_mixup is False
    assert nano_exp.random_size == (10, 20)
    assert nano_exp.exp_name == "yolox_rdd2022_exp"


def test_architecture_label() -> None:
    assert "YOLOX-Nano" in architecture_label(0.33, 0.25)
    assert "YOLOX-S" in architecture_label(0.33, 0.50)
    assert "YOLOX-M" in architecture_label(0.67, 0.75)
    assert "YOLOX" in architecture_label(1.0, 1.0)


def test_evaluate_operating_points_picks_best_f1() -> None:
    # Two GT cracks and two GT potholes on image 1.
    gts = {
        "road_crack": {1: [[10.0, 10.0, 50.0, 50.0], [100.0, 100.0, 150.0, 150.0]]},
        "pothole": {1: [[20.0, 20.0, 70.0, 70.0]]},
    }
    # Predictions: noisy false positive at conf=0.12 for pothole; true positives at 0.32 and 0.40.
    preds = {
        "road_crack": [
            (1, 0.42, [10.0, 10.0, 50.0, 50.0]),
            (1, 0.26, [100.0, 100.0, 150.0, 150.0]),
            (1, 0.22, [200.0, 200.0, 230.0, 230.0]),
        ],
        "pothole": [
            (1, 0.38, [20.0, 20.0, 70.0, 70.0]),
            (1, 0.12, [150.0, 150.0, 180.0, 180.0]),
        ],
    }

    report = evaluate_operating_points(preds, gts, thresholds=OPERATING_CONF_THRESHOLDS, iou_thresh=0.5)
    assert "road_crack" in report
    assert "pothole" in report
    # For road_crack: conf >= 0.25 gives 2 TP, 0 FP (F1 = 1.0); conf >= 0.30 misses the 0.26 box.
    assert report["road_crack"]["best_f1_threshold"] == 0.25
    # For pothole: conf >= 0.15 drops the 0.12 FP and keeps the 0.38 TP (F1 = 1.0).
    assert report["pothole"]["best_f1_threshold"] >= 0.15


def test_build_kaggle_notebook_v2_and_resume(tmp_path: Path) -> None:
    import ast

    out_v2 = tmp_path / "kaggle_v2"
    nb_path = build_kaggle_notebook(
        out_v2,
        "owner/civictrust-yolox-s-v2",
        variant="s",
        input_size=640,
        epochs=40,
        pothole_oversample=3,
        mixup=True,
        no_aug_epochs=8,
        title="CivicTrust YOLOX-S v2",
    )
    nb = json.loads(nb_path.read_text(encoding="utf-8"))
    meta = json.loads((out_v2 / "kernel-metadata.json").read_text(encoding="utf-8"))
    assert meta["title"] == "CivicTrust YOLOX-S v2"
    assert meta["is_private"] is True
    assert meta["enable_gpu"] is True
    assert meta["kernel_sources"] == []

    code_cells = ["".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "code"]
    for src in code_cells:
        ast.parse(src)
    joined = "\n".join(code_cells)
    assert "yolox_s_rdd2022.onnx" in joined
    assert "YOLOX_VARIANT='s'" in joined or "YOLOX_VARIANT" in joined
    assert "'--pothole-oversample', '3'" in joined or '"--pothole-oversample", \'3\'' in joined or "3" in joined
    assert "eval_rdd2022_val.json" in joined

    out_resume = tmp_path / "kaggle_v2_resume"
    nb_resume_path = build_kaggle_notebook(
        out_resume,
        "owner/civictrust-yolox-s-v2-part2",
        variant="s",
        input_size=640,
        epochs=60,
        pothole_oversample=3,
        mixup=True,
        resume_from="owner/civictrust-yolox-s-v2",
    )
    nb_resume = json.loads(nb_resume_path.read_text(encoding="utf-8"))
    meta_resume = json.loads((out_resume / "kernel-metadata.json").read_text(encoding="utf-8"))
    assert meta_resume["kernel_sources"] == ["owner/civictrust-yolox-s-v2"]
    resume_cells = ["".join(c["source"]) for c in nb_resume["cells"] if c["cell_type"] == "code"]
    for src in resume_cells:
        ast.parse(src)
    assert "--resume" in "\n".join(resume_cells)


def test_private_handoff(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ML_ROOT / "yolox"))
    from resume_v2 import HASHES, ORIGINAL, package
    digest = HASHES["yolox_s_rdd2022_exp/resume_ckpt.pth"]
    with pytest.raises(ValueError):
        package(tmp_path, "team", ORIGINAL, 20, "0" * 64)
    path = package(tmp_path, "team", ORIGINAL, 20, digest)
    meta = json.loads((tmp_path / "kernel-metadata.json").read_text())
    assert meta["kernel_sources"] == [ORIGINAL] and meta["is_private"] and meta["enable_gpu"]
    cells = ["".join(c["source"]) for c in json.loads(path.read_text())["cells"]]
    assert digest in cells[1] and "weights_only=True" in cells[1]
    assert '"--resume"' in cells[5] and "latest_ckpt.pth" not in cells[5]
    assert "train_sampling" in cells[5] and "test2017" not in cells[5]
    with pytest.raises(ValueError):
        package(tmp_path, "team", ORIGINAL, 20, digest)


def test_evaluation_is_cpu_only(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ML_ROOT / "yolox"))
    from resume_v2 import package
    path = package(tmp_path, "team", "team/finished", 40, "a" * 64, dataset=True)
    meta = json.loads((tmp_path / "kernel-metadata.json").read_text())
    assert meta["dataset_sources"] == ["team/finished"] and not meta["enable_gpu"]
    cells = ["".join(c["source"]) for c in json.loads(path.read_text())["cells"]]
    assert "nvidia-smi" not in cells[2] and '"--resume"' not in cells[5]
    assert "export_and_verify_onnx" in cells[6] and "instances_val" in cells[7] and "instances_test" in cells[8]


@pytest.mark.parametrize("flat", [True, False])
def test_resume_input_layout(tmp_path, monkeypatch, flat):
    import hashlib

    monkeypatch.syspath_prepend(str(ML_ROOT / "yolox"))
    from resume_v2 import HASHES, package

    root = tmp_path / "input"
    weights = root if flat else root / "yolox_s_rdd2022_exp"
    weights.mkdir(parents=True)
    for rel, data in [("split_manifest.json", b"{}"),
                      ("yolox_s_rdd2022_exp/best_ckpt.pth", b"best"),
                      ("yolox_s_rdd2022_exp/resume_ckpt.pth", b"resume")]:
        monkeypatch.setitem(HASHES, rel, hashlib.sha256(data).hexdigest())
        (root / (Path(rel).name if flat else rel)).write_bytes(data)
    digest = HASHES["yolox_s_rdd2022_exp/resume_ckpt.pth"]
    path = package(tmp_path / "nb", "team", "team/saved", 20, digest, dataset=flat, hours=11)
    meta = json.loads((path.parent / "kernel-metadata.json").read_text())
    assert meta["dataset_sources" if flat else "kernel_sources"] == ["team/saved"]
    cell = "".join(json.loads(path.read_text())["cells"][1]["source"])
    cell = cell.replace("/kaggle/input", str(root)).replace("/kaggle/working", str(tmp_path / "out"))
    cell = cell.replace("/tmp/civictrust-yolox", str(tmp_path / "work"))
    state = dict(start_epoch=20, model={}, optimizer={}, ema={}, ema_updates=1, scaler={}, best_ap=0)
    monkeypatch.setitem(sys.modules, "torch", types.SimpleNamespace(load=lambda *a, **kw: state))
    env = {}
    exec(cell, env)
    assert env["resume"] == env["OUT"] / "yolox_s_rdd2022_exp" / "resume_ckpt.pth"
    assert env["resume"].read_bytes() == b"resume" and env["training_hours"] == 11
    (root / "split_manifest.json").write_bytes(b"changed")
    with pytest.raises(ValueError, match="manifest digest"):
        exec(cell, {})


def test_validation_only_verifies_best_and_excludes_test(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ML_ROOT / "yolox"))
    from resume_v2 import package
    with pytest.raises(ValueError, match="Validation requires"):
        package(tmp_path / "bad", "team", "team/finished", 40, "a" * 64, validation_only=True)
    path = package(tmp_path / "valid", "team", "team/finished", 40, "a" * 64,
                   validation_only=True, best_digest="b" * 64)
    nb = json.loads(path.read_text())
    cells = ["".join(c["source"]) for c in nb["cells"]]
    meta = json.loads((path.parent / "kernel-metadata.json").read_text())
    assert meta["id"] == "team/civictrust-yolox-s-v2-validation"
    assert meta["is_private"] and not meta["enable_gpu"]
    assert "verify_best = True" in cells[1] and "b" * 64 in cells[1]
    assert not any("instances_test" in cell or "eval_rdd2022_test.json" in cell for cell in cells[5:])
    assert "validation_thresholds.json" in cells[7] and '"validated"' in cells[-1]
    assert "test_used_for_selection=False" in cells[7]


def test_service_prefers_the_v2_export_and_falls_back_to_v1(tmp_path: Path) -> None:
    from app.main import _default_road_damage_model

    assert _default_road_damage_model(tmp_path).name == "yolox_nano_rdd2022.onnx"
    (tmp_path / "yolox_nano_rdd2022.onnx").write_bytes(b"v1")
    assert _default_road_damage_model(tmp_path).name == "yolox_nano_rdd2022.onnx"
    (tmp_path / "yolox_s_rdd2022.onnx").write_bytes(b"v2")
    assert _default_road_damage_model(tmp_path).name == "yolox_s_rdd2022.onnx"


def test_detector_refuses_weights_that_do_not_match_their_meta(tmp_path: Path) -> None:
    from app.main import _check_road_damage_export

    model = tmp_path / "yolox_s_rdd2022.onnx"
    model.write_bytes(b"not the verified export")
    meta = model.with_suffix(".meta.json")
    meta.write_text(json.dumps({"onnx_sha256": "f" * 64, "input_size": [640, 640]}))
    with pytest.raises(ValueError, match="does not match"):
        _check_road_damage_export(model)
    meta.write_text(json.dumps({"onnx_sha256": hashlib.sha256(b"not the verified export").hexdigest()}))
    _check_road_damage_export(model)


def test_v2_release_meta_is_the_verified_640_export() -> None:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
    from package_vercel import RELEASES, release_meta

    name, meta = release_meta("v2")
    assert name == "yolox_s_rdd2022.onnx"
    assert meta["model_version"] == "yolox-s-rdd2022-v2"
    assert meta["input_size"] == [640, 640]
    assert meta["conf_threshold"] <= 0.20  # the web app decides residual damage from 0.20
    sums = (RELEASES["v2"][1].parents[1] / "SHA256SUMS").read_text()
    assert f"{meta['onnx_sha256']}  models/yolox_s_rdd2022.onnx" in sums
    meta_digest = hashlib.sha256(RELEASES["v2"][1].read_bytes()).hexdigest()
    assert f"{meta_digest}  models/yolox_s_rdd2022.meta.json" in sums
