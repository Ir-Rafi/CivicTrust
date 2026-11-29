"""Download and SHA-256 verify the pinned MIT-licensed ONNX privacy models into ml-service/models/."""

from __future__ import annotations

import hashlib
import urllib.request
from pathlib import Path

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"

MODELS = [
    {
        "filename": "face_detection_yunet_2023mar.onnx",
        "url": "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "license": "MIT",
        "expected_sha256": "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    },
    {
        "filename": "yolo-v9-t-640-license-plates-end2end.onnx",
        "url": "https://github.com/ankandrew/open-image-models/releases/download/assets/yolo-v9-t-640-license-plates-end2end.onnx",
        "license": "MIT",
        "expected_sha256": "c3c1026ca7d0585dd88084d68182dd897113712fa734ae1557ca70174440c076",
    },
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    for spec in MODELS:
        dest = MODELS_DIR / spec["filename"]
        if not dest.is_file():
            print(f"Downloading {spec['filename']} ({spec['license']})...")
            urllib.request.urlretrieve(spec["url"], dest)
        digest = sha256_file(dest)
        size_kb = dest.stat().st_size / 1024
        if spec["expected_sha256"] and digest != spec["expected_sha256"]:
            raise RuntimeError(f"SHA-256 mismatch for {dest.name}: got {digest}, expected {spec['expected_sha256']}")
        print(f"OK {dest.name}  size={size_kb:.1f}KB  sha256={digest}")


if __name__ == "__main__":
    main()
