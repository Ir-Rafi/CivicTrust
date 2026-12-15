"""Stage a minimal private Vercel bundle of a verified road-damage model release.

Usage: python scripts/package_vercel.py NEW_DIRECTORY [v2|v1]

v2 (default) is YOLOX-S, 58.40% held-out RDD2022 test mAP@0.5. v1 is YOLOX-Nano, 41.99%.
Place the ONNX export in the ignored ml-service/models/ directory first. Its SHA-256 must match the
committed evidence, and the bundle gets only that one road-damage model, so the service cannot pick another.
"""

import json
import shutil
import sys
from pathlib import Path

from download_models import MODELS, sha256_file

ROOT = Path(__file__).resolve().parents[1]
RELEASES = {
    "v2": ("yolox_s_rdd2022.onnx", ROOT / "yolox/evidence/v2-final/models/yolox_s_rdd2022.meta.json"),
    "v1": ("yolox_nano_rdd2022.onnx", ROOT.parent / "web/data/docs/yolox-v4/evidence.json"),
}


def release_meta(release: str) -> tuple[str, dict]:
    name, source = RELEASES[release]
    data = json.loads(source.read_text())
    meta = data["verified_export"] if release == "v1" else data
    return name, meta


def package(target: Path, release: str = "v2") -> None:
    # Use a new directory outside the checkout. Never stage credentials or training data.
    if target.is_relative_to(ROOT.parent):
        raise ValueError("Choose a new directory outside the repository")
    yolox, meta = release_meta(release)
    expected = {model["filename"]: model["expected_sha256"] for model in MODELS}
    expected[yolox] = meta["onnx_sha256"]
    for name, digest in expected.items():
        path = ROOT / "models" / name
        if not path.is_file():
            raise ValueError(f"Missing ml-service/models/{name}")
        if sha256_file(path) != digest:
            raise ValueError(f"Unexpected SHA-256 for {name}")
    target.mkdir(mode=0o700, parents=True, exist_ok=False)
    for name in ["app/main.py", "app/road_damage.py", "vercel.json", "requirements.txt"]:
        (target / name).parent.mkdir(exist_ok=True)
        shutil.copyfile(ROOT / name, target / name)
    (target / "models").mkdir()
    for name, digest in expected.items():
        dest = target / "models" / name
        shutil.copyfile(ROOT / "models" / name, dest)
        if sha256_file(dest) != digest:
            raise ValueError(f"Copy failed validation for {name}")
    (target / "models" / yolox).with_suffix(".meta.json").write_text(json.dumps(meta, indent=2))


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3) or (len(sys.argv) == 3 and sys.argv[2] not in RELEASES):
        raise SystemExit("Usage: python scripts/package_vercel.py NEW_DIRECTORY [v2|v1]")
    package(Path(sys.argv[1]).resolve(), sys.argv[2] if len(sys.argv) == 3 else "v2")
