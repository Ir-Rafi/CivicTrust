"""Build a private Kaggle notebook with the CivicTrust training sources embedded."""

import argparse
import json
from pathlib import Path
import subprocess
import textwrap

SERVICE = Path(__file__).resolve().parents[1]
TRAINING_FILES = (
    "yolox/prepare_rdd2022.py",
    "yolox/yolox_rdd2022_exp.py",
    "yolox/export_and_verify_onnx.py",
    "yolox/eval_yolox.py",
    "app/road_damage.py",
)


def code(source: str) -> dict:
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": textwrap.dedent(source).strip().splitlines(keepends=True),
    }


def build(output: Path, notebook_id: str) -> Path:
    output.mkdir(parents=True, exist_ok=True)
    sources = {name: (SERVICE / name).read_text(encoding="utf-8") for name in TRAINING_FILES}
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=SERVICE, text=True).strip()
    setup = code("""
        import hashlib
        import json
        import os
        from pathlib import Path
        import subprocess
        import sys
        import zipfile

        def run(*args, **kwargs):
            subprocess.run([str(arg) for arg in args], check=True, **kwargs)

        def download(url, target):
            run("curl", "--fail", "--location", "--retry", "3", "--connect-timeout", "30",
                "--output", target, url)

        WORK = Path("/tmp/civictrust-yolox")
        SERVICE = WORK / "ml-service"
        OUT = Path("/kaggle/working/civictrust-yolox")
        DATA = WORK / "RDD2022"
        COCO = WORK / "coco"
        YOLOX = WORK / "YOLOX"
        OUT.mkdir(parents=True, exist_ok=True)
        WORK.mkdir(parents=True, exist_ok=True)
        run("nvidia-smi")
        """)
    setup["source"][-1] += "\n"
    setup["source"].extend((f"sources = {sources!r}\n", f"revision = {revision!r}\n"))
    setup["source"].extend(code("""
        for name, source in sources.items():
            path = SERVICE / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(source, encoding="utf-8")
        print(f"CivicTrust training sources packaged from {revision}", flush=True)
        """)["source"])

    cells = [
        {"cell_type": "markdown", "metadata": {}, "source": [
            "# CivicTrust YOLOX-Nano on RDD2022\n",
            "Trains for 30 epochs, exports ONNX, checks export parity and evaluates on the held-out RDD2022 test split. Dhaka photos stay excluded. Keep model artifacts private until the dataset terms are confirmed.",
        ]},
        setup,
        code("""
            print("Installing YOLOX and training dependencies", flush=True)
            run(sys.executable, "-m", "pip", "install", "onnx", "onnxruntime",
                "pycocotools", "loguru", "tabulate", "tqdm", "thop", "opencv-python-headless")
            run("git", "clone", "--depth", "1", "https://github.com/Megvii-BaseDetection/YOLOX.git", YOLOX)
            run(sys.executable, "-m", "pip", "install", "-e", YOLOX, "--no-build-isolation", "--no-deps")
            run(sys.executable, "-c", "import torch, onnxruntime, cv2; from yolox.exp import Exp; assert torch.cuda.is_available()")
            """),
        code("""
            print("Downloading the official RDD2022 archive", flush=True)
            archive = WORK / "RDD2022.zip"
            download("https://ndownloader.figshare.com/files/38030910", archive)
            print("Extracting RDD2022", flush=True)
            DATA.mkdir(exist_ok=True)
            with zipfile.ZipFile(archive) as outer:
                outer.extractall(DATA)
            archive.unlink()
            while archives := sorted(DATA.rglob("*.zip")):
                for country in archives:
                    print(f"Extracting {country.name}", flush=True)
                    with zipfile.ZipFile(country) as inner:
                        inner.extractall(country.parent)
                    country.unlink()
            """),
        code("""
            print("Preparing train, validation and test splits", flush=True)
            manifest = COCO / "split_manifest.json"
            run(sys.executable, "yolox/prepare_rdd2022.py", "--rdd-root", DATA, "--out-dir", COCO, cwd=SERVICE)
            (OUT / manifest.name).write_bytes(manifest.read_bytes())
            """),
        code("""
            print("Training YOLOX-Nano for 30 epochs", flush=True)
            weights = WORK / "yolox_nano.pth"
            download("https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.pth", weights)
            os.environ.update(RDD2022_COCO_DIR=str(COCO), YOLOX_OUTPUT_DIR=str(OUT), YOLOX_MAX_EPOCH="30")
            run(sys.executable, YOLOX / "tools/train.py", "-f", "yolox/yolox_rdd2022_exp.py",
                "-d", "1", "-b", "32", "--fp16", "-o", "-c", weights, cwd=SERVICE)
            """),
        code("""
            print("Exporting ONNX and checking parity", flush=True)
            model = OUT / "models/yolox_nano_rdd2022.onnx"
            run(sys.executable, "yolox/export_and_verify_onnx.py", "--exp", "yolox/yolox_rdd2022_exp.py",
                "--ckpt", OUT / "yolox_rdd2022_exp/best_ckpt.pth", "--out", model, cwd=SERVICE)
            print("Evaluating on the held-out RDD2022 test split", flush=True)
            report = OUT / "eval_rdd2022_test.json"
            run(sys.executable, "yolox/eval_yolox.py", "--onnx", model,
                "--coco-json", COCO / "annotations/instances_test.json", "--images-root", COCO / "test2017",
                "--dataset-name", "rdd2022-test", "--out", report, cwd=SERVICE)
            results = json.loads(report.read_text())
            print(json.dumps({key: results[key] for key in ("images_evaluated", "images_missing", "map50", "per_class")}, indent=2))
            for artifact in (model, model.with_suffix(".meta.json")):
                print(artifact.name, hashlib.sha256(artifact.read_bytes()).hexdigest())
            """),
    ]
    filename = "civictrust-yolox-nano-rdd2022.ipynb"
    notebook = {
        "cells": cells,
        "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"}},
        "nbformat": 4,
        "nbformat_minor": 4,
    }
    path = output / filename
    path.write_text(json.dumps(notebook, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    metadata = {
        "id": notebook_id,
        "title": "CivicTrust YOLOX-Nano RDD2022",
        "code_file": filename,
        "language": "python",
        "kernel_type": "notebook",
        "is_private": True,
        "enable_gpu": True,
        "enable_tpu": False,
        "enable_internet": True,
        "dataset_sources": [],
        "competition_sources": [],
        "kernel_sources": [],
    }
    (output / "kernel-metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--id", required=True, help="Kaggle notebook owner/slug")
    args = parser.parse_args()
    print(build(args.out, args.id))
