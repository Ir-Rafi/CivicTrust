"""Export fine-tuned YOLOX-Nano checkpoint to static ONNX and verify PyTorch vs ONNX parity."""

from __future__ import annotations

import argparse
import hashlib
import inspect
import json
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import onnxruntime as ort

# The web app's residual-damage threshold; the service must return boxes down to it.
RUNTIME_CONF_THRESHOLD = 0.20
BEFORE_MIN_CONF = 0.35


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# Decoded coordinates are in input pixels. Probabilities are unitless.
BOX_TOL_PX = 0.02
SCORE_TOL = 1e-4


def verify_outputs(reference: np.ndarray, actual: np.ndarray, max_abs_tol: float = BOX_TOL_PX) -> tuple[float, float]:
    if (reference.shape != actual.shape or reference.ndim != 3 or reference.shape[0] != 1
            or reference.shape[1] == 0 or reference.shape[2] != 7):
        raise RuntimeError(f"Unexpected YOLOX output shapes: {reference.shape}, {actual.shape}")
    if not np.isfinite(reference).all() or not np.isfinite(actual).all():
        raise RuntimeError("Non-finite YOLOX output")
    delta = np.abs(reference - actual)
    boxes = delta[..., :4]
    scores = delta[..., 4:]
    if boxes.max() > min(BOX_TOL_PX, max_abs_tol) or scores.max() > min(SCORE_TOL, max_abs_tol):
        raise RuntimeError(f"ONNX parity failed: boxes={boxes.max():.7f}px, scores={scores.max():.7f}")
    # Even tiny differences matter if they change which road damage qualifies.
    def qualifying_classes(predictions: np.ndarray, threshold: float) -> np.ndarray:
        confidence = predictions[..., 4:5] * predictions[..., 5:]
        return np.where(confidence.max(axis=-1) >= threshold, confidence.argmax(axis=-1), -1)

    for threshold in (RUNTIME_CONF_THRESHOLD, BEFORE_MIN_CONF):
        if not np.array_equal(qualifying_classes(reference, threshold), qualifying_classes(actual, threshold)):
            raise RuntimeError(f"ONNX parity failed at confidence threshold {threshold}")
    return float(boxes.max()), float(scores.max())


def architecture_label(depth: float, width: float) -> str:
    if abs(depth - 0.33) < 1e-3 and abs(width - 0.25) < 1e-3:
        return "YOLOX-Nano (Apache-2.0)"
    if abs(depth - 0.33) < 1e-3 and abs(width - 0.50) < 1e-3:
        return "YOLOX-S (Apache-2.0)"
    if abs(depth - 0.67) < 1e-3 and abs(width - 0.75) < 1e-3:
        return "YOLOX-M (Apache-2.0)"
    return "YOLOX (Apache-2.0)"


def main() -> None:
    parser = argparse.ArgumentParser(description="Export YOLOX-Nano RDD2022 checkpoint to ONNX and verify parity.")
    parser.add_argument("--exp", type=Path, required=True)
    parser.add_argument("--ckpt", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--version", type=str, default="yolox-nano-rdd2022-v1")
    parser.add_argument("--opset", type=int, default=13)
    parser.add_argument("--max-abs-tol", type=float, default=BOX_TOL_PX, help="Optional stricter absolute cap for all fields.")
    parser.add_argument("--verify-existing", action="store_true", help="Verify the ONNX file at --out without rewriting it.")
    parser.add_argument("--sample", type=Path, action="append", default=[], help="Optional road image for parity checks.")
    args = parser.parse_args()
    if not np.isfinite(args.max_abs_tol) or args.max_abs_tol <= 0:
        parser.error("Tolerance must be finite and positive")

    import torch

    from yolox.exp import get_exp

    exp = get_exp(str(args.exp), None)
    model = exp.get_model()
    ckpt = torch.load(str(args.ckpt), map_location="cpu", weights_only=True)
    model.load_state_dict(ckpt["model"])
    model.eval()
    model.head.decode_in_inference = True

    h, w = exp.test_size
    generator = torch.Generator().manual_seed(42)
    shape = (1, 3, h, w)
    samples = [torch.randn(shape, generator=generator), torch.full(shape, 114.0),
               torch.rand(shape, generator=generator) * 255]
    if args.sample:
        import sys
        import cv2
        sys.path.append(str(Path(__file__).resolve().parents[1]))
        from app.road_damage import preprocess_yolox

        for path in args.sample:
            image = cv2.imread(str(path))
            if image is None:
                raise ValueError(f"Unreadable parity sample: {path}")
            samples.append(torch.from_numpy(preprocess_yolox(image, (h, w))[0]))

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.out.parent) as tmp:
        candidate = args.out if args.verify_existing else Path(tmp) / args.out.name
        if not args.verify_existing:
            # Keep the static, single-file export on both older and newer PyTorch.
            options = {"dynamo": False} if "dynamo" in inspect.signature(torch.onnx.export).parameters else {}
            torch.onnx.export(
                model, samples[0], str(candidate), input_names=["images"], output_names=["output"],
                opset_version=args.opset, **options,
            )
        session = ort.InferenceSession(str(candidate), providers=["CPUExecutionProvider"])
        box_diff = score_diff = 0.0
        with torch.no_grad():
            for sample in samples:
                reference = model(sample).cpu().numpy()
                actual = session.run(None, {"images": sample.numpy()})[0]
                box, score = verify_outputs(reference, actual, args.max_abs_tol)
                box_diff, score_diff = max(box_diff, box), max(score_diff, score)
        if not args.verify_existing:
            candidate.replace(args.out)

    digest = sha256_file(args.out)
    meta = {
        "model_version": args.version,
        "architecture": architecture_label(float(exp.depth), float(exp.width)),
        "dataset": "RDD2022 (licence to be confirmed from the official release before sharing weights; outside Bangladesh; Dhaka sample strictly held out)",
        "mapping_version": "rdd2022_v1",
        "classes": ["road_crack", "pothole"],
        "input_size": [h, w],
        "decode_in_inference": True,
        "preprocessing": {"color": "BGR", "letterbox_pad": 114.0, "scale_0_255": True},
        # Runtime cut-off = YOLOX_AFTER_RESIDUAL_CONF (web/src/lib/road-damage-rules.ts).
        "conf_threshold": RUNTIME_CONF_THRESHOLD,
        "nms_threshold": exp.nmsthre,
        "onnx_sha256": digest,
        "checkpoint_sha256": sha256_file(args.ckpt),
        "export_parity_max_abs_diff": round(max(box_diff, score_diff), 8),
        "parity": {"samples": len(samples), "max_box_error_px": box_diff, "max_score_error": score_diff},
        ("verified_at" if args.verify_existing else "exported_at"): datetime.now(timezone.utc).isoformat(),
    }
    meta_path = args.out.with_suffix(".meta.json")
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
