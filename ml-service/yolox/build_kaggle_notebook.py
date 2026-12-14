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


def build(
    output: Path,
    notebook_id: str,
    evaluate_from: str | None = None,
    model_sha: str | None = None,
    *,
    variant: str = "nano",
    input_size: int = 416,
    epochs: int = 30,
    pothole_oversample: int = 1,
    mixup: bool = False,
    no_aug_epochs: int | None = None,
    version: str | None = None,
    resume_from: str | None = None,
    title: str | None = None,
) -> Path:
    if evaluate_from and resume_from:
        raise ValueError("Cannot combine --evaluate-from and --resume-from")
    if evaluate_from and (not model_sha or len(model_sha) != 64 or any(c not in "0123456789abcdef" for c in model_sha)):
        raise ValueError("CPU evaluation requires the verified ONNX SHA-256")
    variant_key = variant.strip().lower()
    if variant_key not in ("nano", "s", "m"):
        raise ValueError(f"Unsupported variant {variant!r}; expected nano, s, or m")
    if input_size < 320 or input_size % 32 != 0:
        raise ValueError(f"input_size must be >= 320 and a multiple of 32, got {input_size}")
    if epochs < 1:
        raise ValueError("epochs must be >= 1")
    if pothole_oversample < 1:
        raise ValueError("pothole_oversample must be >= 1")

    exp_name = "yolox_rdd2022_exp" if variant_key == "nano" else f"yolox_{variant_key}_rdd2022_exp"
    model_filename = f"yolox_{variant_key}_rdd2022.onnx"
    model_version = version or (f"yolox-{variant_key}-rdd2022-v1" if variant_key == "nano" and input_size == 416 and pothole_oversample == 1 else f"yolox-{variant_key}-rdd2022-v2")
    batch_size = "32" if (variant_key == "nano" and input_size == 416) else "16"
    source_kernel = evaluate_from or resume_from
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

    title_variant = {"nano": "YOLOX-Nano", "s": "YOLOX-S", "m": "YOLOX-M"}[variant_key]
    notebook_title = title or ("CivicTrust YOLOX RDD2022 Eval" if evaluate_from else f"CivicTrust {title_variant} RDD2022")
    if evaluate_from:
        description = "Evaluate a verified YOLOX export on the held-out RDD2022 split."
        install = code(f"""
            model, = Path("/kaggle/input").rglob("{model_filename}")
            if hashlib.sha256(model.read_bytes()).hexdigest() != {model_sha!r}:
                raise ValueError("Attached ONNX differs from the verified model")
            expected = json.loads((model.parent.parent / "split_manifest.json").read_text())
            run(sys.executable, "-m", "pip", "install", "onnxruntime")
            """)
        steps = [code("""
            actual = json.loads(manifest.read_text())
            for key in ("mapping_version", "split_images", "split_boxes", "countries", "split_rule", "source_labels"):
                if actual[key] != expected[key]:
                    raise ValueError(f"Training split mismatch in {key}")
            """)]
    else:
        description = f"Train {title_variant} ({input_size}x{input_size}) for {epochs} epochs, verify ONNX parity and evaluate val/test splits."
        install = code("""
            print("Installing YOLOX and training dependencies", flush=True)
            run("nvidia-smi")
            run(sys.executable, "-m", "pip", "install", "onnx", "onnxruntime",
                "pycocotools", "loguru", "tabulate", "tqdm", "thop", "opencv-python-headless")
            run("git", "clone", "--depth", "1", "https://github.com/Megvii-BaseDetection/YOLOX.git", YOLOX)
            run(sys.executable, "-m", "pip", "install", "-e", YOLOX, "--no-build-isolation", "--no-deps")
            run(sys.executable, "-c", "import torch, onnxruntime, cv2; from yolox.exp import Exp; assert torch.cuda.is_available()")
            """)
        resume_setup = (
            f"""
            latest_ckpts = list(Path("/kaggle/input").rglob("latest_ckpt.pth"))
            if not latest_ckpts:
                raise FileNotFoundError("Expected latest_ckpt.pth from attached resume kernel")
            ckpt_dir = OUT / {exp_name!r}
            ckpt_dir.mkdir(parents=True, exist_ok=True)
            for fname in ("latest_ckpt.pth", "best_ckpt.pth"):
                matches = list(Path("/kaggle/input").rglob(fname))
                if matches:
                    (ckpt_dir / fname).write_bytes(matches[0].read_bytes())
            train_args = ["--resume", "-c", ckpt_dir / "latest_ckpt.pth"]
            """
            if resume_from
            else f"""
            weights = WORK / "yolox_{variant_key}.pth"
            download("https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_{variant_key}.pth", weights)
            train_args = ["-c", weights]
            """
        )
        train_step_src = "\n".join(
            [
                textwrap.dedent(f"""
                    print("Training {title_variant} ({input_size}x{input_size}) for {epochs} epochs", flush=True)
                """).strip(),
                textwrap.dedent(resume_setup).strip(),
                textwrap.dedent(f"""
                    os.environ.update(
                        RDD2022_COCO_DIR=str(COCO),
                        YOLOX_OUTPUT_DIR=str(OUT),
                        YOLOX_VARIANT={variant_key!r},
                        YOLOX_INPUT_SIZE={str(input_size)!r},
                        YOLOX_MIXUP={"'1'" if mixup else "'0'"},
                        YOLOX_MAX_EPOCH={str(epochs)!r},
                        **{({"YOLOX_NO_AUG_EPOCHS": str(no_aug_epochs)} if no_aug_epochs is not None else {})!r},
                    )
                    run(sys.executable, YOLOX / "tools/train.py", "-f", "yolox/yolox_rdd2022_exp.py",
                        "-d", "1", "-b", {batch_size!r}, "--fp16", "-o", *train_args, cwd=SERVICE)
                """).strip(),
            ]
        )
        steps = [
            code(train_step_src),
            code(f"""
                print("Exporting ONNX and checking parity", flush=True)
                model = OUT / "models/{model_filename}"
                run(sys.executable, "yolox/export_and_verify_onnx.py", "--exp", "yolox/yolox_rdd2022_exp.py",
                    "--ckpt", OUT / "{exp_name}/best_ckpt.pth", "--out", model, "--version", {model_version!r}, cwd=SERVICE)
                for artifact in (model, model.with_suffix(".meta.json")):
                    print(artifact.name, hashlib.sha256(artifact.read_bytes()).hexdigest())
                """),
            code("""
                print("Calibrating operating thresholds on val split", flush=True)
                val_report = OUT / "eval_rdd2022_val.json"
                run(sys.executable, "yolox/eval_yolox.py", "--onnx", model,
                    "--coco-json", COCO / "annotations/instances_val.json", "--images-root", COCO / "val2017",
                    "--dataset-name", "rdd2022-val", "--out", val_report, cwd=SERVICE)
                val_results = json.loads(val_report.read_text())
                print("VAL operating_points:", json.dumps(val_results.get("operating_points", {}), indent=2)[:2000])
                """),
        ]

    cells = [
        {"cell_type": "markdown", "metadata": {}, "source": [
            f"# {notebook_title}\n", description + " Dhaka photos stay excluded. Keep trained weights private.",
        ]},
        setup,
        install,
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
        code(f"""
            print("Preparing train, validation and test splits", flush=True)
            manifest = COCO / "split_manifest.json"
            run(sys.executable, "yolox/prepare_rdd2022.py", "--rdd-root", DATA, "--out-dir", COCO,
                "--pothole-oversample", {str(pothole_oversample)!r}, cwd=SERVICE)
            (OUT / manifest.name).write_bytes(manifest.read_bytes())
            """),
        *steps,
        code("""
            print("Evaluating on the held-out RDD2022 test split", flush=True)
            report = OUT / "eval_rdd2022_test.json"
            run(sys.executable, "yolox/eval_yolox.py", "--onnx", model,
                "--coco-json", COCO / "annotations/instances_test.json", "--images-root", COCO / "test2017",
                "--dataset-name", "rdd2022-test", "--out", report, cwd=SERVICE)
            results = json.loads(report.read_text())
            print(json.dumps({key: results[key] for key in ("images_evaluated", "images_missing", "map50", "per_class")}, indent=2))
            expected_count = json.loads(manifest.read_text())["split_images"]["test"]
            if results["images_missing"] or results["images_evaluated"] != expected_count or results["map50"] is None:
                raise ValueError("Incomplete test evaluation")
            """),
    ]
    filename = notebook_id.split("/")[-1] + ".ipynb"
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
        "title": notebook_title,
        "code_file": filename,
        "language": "python",
        "kernel_type": "notebook",
        "is_private": True,
        "enable_gpu": not evaluate_from,
        "enable_tpu": False,
        "enable_internet": True,
        "dataset_sources": [],
        "competition_sources": [],
        "kernel_sources": [source_kernel] if source_kernel else [],
    }
    (output / "kernel-metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--id", required=True, help="Kaggle notebook owner/slug")
    parser.add_argument("--evaluate-from", help="Run CPU evaluation only, using owner/slug training outputs")
    parser.add_argument("--model-sha", help="SHA-256 of the ONNX file already checked against its checkpoint")
    parser.add_argument("--variant", default="nano", choices=("nano", "s", "m"))
    parser.add_argument("--input-size", type=int, default=416)
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--pothole-oversample", type=int, default=1)
    parser.add_argument("--mixup", action="store_true")
    parser.add_argument("--no-aug-epochs", type=int, default=None)
    parser.add_argument("--version", default=None)
    parser.add_argument("--resume-from", default=None, help="Resume training from owner/slug Kaggle notebook output")
    parser.add_argument("--title", default=None, help="Optional Kaggle kernel title matching an existing slug")
    args = parser.parse_args()
    print(
        build(
            args.out,
            args.id,
            args.evaluate_from,
            args.model_sha,
            variant=args.variant,
            input_size=args.input_size,
            epochs=args.epochs,
            pothole_oversample=args.pothole_oversample,
            mixup=args.mixup,
            no_aug_epochs=args.no_aug_epochs,
            version=args.version,
            resume_from=args.resume_from,
            title=args.title,
        )
    )
