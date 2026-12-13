"""Stage a minimal private Vercel bundle of the verified v1 release."""

import json
import shutil
import sys
from pathlib import Path

from download_models import MODELS, sha256_file

ROOT = Path(__file__).resolve().parents[1]
YOLOX = "yolox_nano_rdd2022.onnx"
EVIDENCE = ROOT.parent / "web/data/docs/yolox-v4/evidence.json"


def package(target: Path) -> None:
    # Use a new directory outside the checkout. Never stage credentials or training data.
    if target.is_relative_to(ROOT.parent):
        raise ValueError("Choose a new directory outside the repository")
    evidence = json.loads(EVIDENCE.read_text())["verified_export"]
    expected = {model["filename"]: model["expected_sha256"] for model in MODELS}
    expected[YOLOX] = evidence["onnx_sha256"]
    for name, digest in expected.items():
        if sha256_file(ROOT / "models" / name) != digest:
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
    (target / "models" / YOLOX).with_suffix(".meta.json").write_text(json.dumps(evidence, indent=2))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/package_vercel.py NEW_DIRECTORY")
    package(Path(sys.argv[1]).resolve())
