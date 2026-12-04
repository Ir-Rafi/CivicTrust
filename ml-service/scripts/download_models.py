"""Download and SHA-256 verify pinned ONNX models into ml-service/models/.

Always fetches the pinned MIT-licensed privacy models (YuNet face + YOLOv9t-640 plate).
When `ROAD_DAMAGE_MODEL_URL` is configured (e.g. Render / Cloud Run env var), also downloads
and strictly SHA-256 verifies `yolox_nano_rdd2022.onnx` (and optional `.meta.json`).
"""

from __future__ import annotations

import hashlib
import os
import tempfile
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


def download_verified(url: str, dest: Path, expected_sha256: str, auth_header: str | None = None) -> str:
    """Download `url` to a temp file, verify SHA-256 strictly, then atomically replace `dest`."""
    expected = expected_sha256.strip().lower()
    if len(expected) != 64 or any(c not in "0123456789abcdef" for c in expected):
        raise ValueError(f"expected_sha256 must be a valid 64-character hex digest for {dest.name}")

    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file():
        existing = sha256_file(dest)
        if existing == expected:
            return existing
        dest.unlink()

    req = urllib.request.Request(url)
    if auth_header:
        req.add_header("Authorization", auth_header)

    fd, tmp_name = tempfile.mkstemp(prefix=f".{dest.name}.", dir=str(dest.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as out_f, urllib.request.urlopen(req, timeout=120) as resp:
            while True:
                chunk = resp.read(1 << 20)
                if not chunk:
                    break
                out_f.write(chunk)
        digest = sha256_file(tmp_path)
        if digest != expected:
            raise RuntimeError(f"SHA-256 mismatch for {dest.name}: got {digest}, expected {expected}")
        tmp_path.replace(dest)
        return digest
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink()
        raise


def download_optional_road_damage_model(models_dir: Path = MODELS_DIR) -> str | None:
    """Download YOLOX-Nano ONNX weights from controlled storage when env vars are configured."""
    url = os.getenv("ROAD_DAMAGE_MODEL_URL", "").strip()
    if not url:
        return None
    expected_sha = os.getenv("ROAD_DAMAGE_MODEL_SHA256", "").strip()
    if not expected_sha:
        raise ValueError("ROAD_DAMAGE_MODEL_SHA256 is required whenever ROAD_DAMAGE_MODEL_URL is set")
    auth_header = os.getenv("ROAD_DAMAGE_MODEL_AUTH_HEADER", "").strip() or None

    dest = models_dir / "yolox_nano_rdd2022.onnx"
    digest = download_verified(url, dest, expected_sha, auth_header=auth_header)
    size_kb = dest.stat().st_size / 1024
    print(f"OK {dest.name}  size={size_kb:.1f}KB  sha256={digest}")

    meta_url = os.getenv("ROAD_DAMAGE_META_URL", "").strip()
    if meta_url:
        meta_sha = os.getenv("ROAD_DAMAGE_META_SHA256", "").strip()
        if not meta_sha:
            raise ValueError("ROAD_DAMAGE_META_SHA256 is required whenever ROAD_DAMAGE_META_URL is set")
        meta_dest = dest.with_suffix(".meta.json")
        meta_digest = download_verified(meta_url, meta_dest, meta_sha, auth_header=auth_header)
        print(f"OK {meta_dest.name}  sha256={meta_digest}")

    return digest


def main() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    for spec in MODELS:
        dest = MODELS_DIR / spec["filename"]
        digest = download_verified(spec["url"], dest, spec["expected_sha256"])
        size_kb = dest.stat().st_size / 1024
        print(f"OK {dest.name}  size={size_kb:.1f}KB  sha256={digest}")

    download_optional_road_damage_model(MODELS_DIR)


if __name__ == "__main__":
    main()
