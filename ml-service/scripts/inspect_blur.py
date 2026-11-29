"""Batch-run face/plate blurring on a local photo folder for manual QA inspection.

Usage:
  python scripts/inspect_blur.py /path/to/dhaka-photos /path/to/output-dir
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.main import process_image_bytes  # noqa: E402

EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def main() -> None:
    if len(sys.argv) != 3:
        print("Usage: python scripts/inspect_blur.py <input_dir> <output_dir>")
        sys.exit(1)

    src_dir = Path(sys.argv[1])
    out_dir = Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)

    summary = []
    for path in sorted(src_dir.iterdir()):
        if path.suffix.lower() not in EXTS or not path.is_file():
            continue
        blurred, boxes, uncertain, version = process_image_bytes(path.read_bytes())
        out_path = out_dir / f"{path.stem}_blurred.jpg"
        out_path.write_bytes(blurred)
        summary.append(
            {
                "file": path.name,
                "output": out_path.name,
                "detector_version": version,
                "uncertain": uncertain,
                "faces": sum(1 for b in boxes if b.kind == "face"),
                "plates": sum(1 for b in boxes if b.kind == "license_plate"),
                "boxes": [b.model_dump() for b in boxes],
            }
        )
        print(f"{path.name}: faces={summary[-1]['faces']} plates={summary[-1]['plates']} uncertain={uncertain}")

    report_path = out_dir / "inspection_report.json"
    report_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"\nProcessed {len(summary)} photos -> {report_path}")


if __name__ == "__main__":
    main()
