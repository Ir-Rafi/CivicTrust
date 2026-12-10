"""Export fine-tuned YOLOX-Nano checkpoint to static ONNX and verify PyTorch vs ONNX parity."""

from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch

# The web app's residual-damage threshold; the service must return boxes down to it.
RUNTIME_CONF_THRESHOLD = 0.20


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description="Export YOLOX-Nano RDD2022 checkpoint to ONNX and verify parity.")
    parser.add_argument("--exp", type=Path, required=True)
    parser.add_argument("--ckpt", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--version", type=str, default="yolox-nano-rdd2022-v1")
    parser.add_argument("--opset", type=int, default=13)
    parser.add_argument("--max-abs-tol", type=float, default=1e-3)
    args = parser.parse_args()

    from yolox.exp import get_exp

    exp = get_exp(str(args.exp), None)
    model = exp.get_model()
    ckpt = torch.load(str(args.ckpt), map_location="cpu")
    model.load_state_dict(ckpt["model"])
    model.eval()
    model.head.decode_in_inference = True

    h, w = exp.test_size
    dummy = torch.randn(1, 3, h, w)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(
        model,
        dummy,
        str(args.out),
        input_names=["images"],
        output_names=["output"],
        opset_version=args.opset,
        do_constant_folding=True,
    )

    with torch.no_grad():
        torch_out = model(dummy).cpu().numpy()

    session = ort.InferenceSession(str(args.out), providers=["CPUExecutionProvider"])
    ort_out = session.run(None, {"images": dummy.numpy()})[0]
    max_diff = float(np.max(np.abs(torch_out - ort_out)))
    if max_diff > args.max_abs_tol:
        raise RuntimeError(f"ONNX export parity check failed: max_abs_diff={max_diff:.6f} > {args.max_abs_tol}")

    digest = sha256_file(args.out)
    meta = {
        "model_version": args.version,
        "architecture": "YOLOX-Nano (Apache-2.0)",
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
        "export_parity_max_abs_diff": round(max_diff, 6),
        "exported_at": datetime.now(timezone.utc).isoformat(),
    }
    meta_path = args.out.with_suffix(".meta.json")
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
