"""Package the saved YOLOX-S experiment for another private Kaggle session."""

import argparse
import ast
import hashlib
import json
import re
import textwrap
from pathlib import Path

from build_kaggle_notebook import build, code, SERVICE, TRAINING_FILES

HERE = Path(__file__).resolve().parent
ORIGINAL = "swarlok/civictrust-yolox-s-v2"
PIN = "6ddff4824372906469a7fae2dc3206c7aa4bbaee"
HASHES = dict(line.split()[::-1] for line in (HERE / "evidence/v2-epoch20/SHA256SUMS").read_text().splitlines())


def package(out, owner, source, epoch, digest, dataset=False, hours=9.1, validation_only=False, best_digest=None):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", owner) or not re.fullmatch(r"[\w-]+/[\w-]+", source):
        raise ValueError("Expected a Kaggle username and owner/slug source")
    if not 20 <= epoch <= 40 or not re.fullmatch("[a-f0-9]{64}", digest):
        raise ValueError("Expected completed epoch 20–40 and checkpoint SHA-256")
    if epoch == 20 and digest != HASHES["yolox_s_rdd2022_exp/resume_ckpt.pth"]:
        raise ValueError("Wrong epoch 20 checkpoint")
    if not 1 <= hours <= 11.5:
        raise ValueError("Choose a training budget of 1–11.5 hours")
    for name in TRAINING_FILES:
        if hashlib.sha256((SERVICE / name).read_bytes()).hexdigest() != HASHES["sources/" + name]:
            raise ValueError("Training source changed: " + name)
    runner = (HERE / "train_session.py").read_bytes()
    if hashlib.sha256(runner).hexdigest() != HASHES["train_session.py"]:
        raise ValueError("Training runner changed")
    cpu = epoch == 40
    if best_digest is not None and not re.fullmatch("[a-f0-9]{64}", best_digest):
        raise ValueError("Expected best checkpoint SHA-256")
    if validation_only and (not cpu or best_digest is None):
        raise ValueError("Validation requires epoch 40 and the best checkpoint SHA-256")
    title = f"CivicTrust YOLOX S v2 {'evaluation' if cpu else 'from ' + str(epoch)}"
    if validation_only:
        title = "CivicTrust YOLOX S v2 validation"
    target = owner + "/" + title.lower().replace(" ", "-")
    if source == target:
        raise ValueError("Keep the source notebook intact")
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        raise ValueError("Choose an empty notebook output directory")
    path = build(out, target, variant="s", input_size=640, epochs=40, no_aug_epochs=8,
                 pothole_oversample=3, mixup=True, title=title)
    nb = json.loads(path.read_text())
    cells = nb["cells"]
    cells[0]["source"] = ["# " + title + "\n", "Private RDD2022 run. Keep all checkpoint files private."]
    cells[1]["source"].insert(0, "import time\nstarted = time.monotonic()\n")
    cells[1]["source"].append("\n")
    cells[1]["source"].extend(code(f"""
        import shutil
        import torch
        expected_epoch = {epoch}
        expected_sha = {digest!r}
        best_sha = {best_digest or HASHES['yolox_s_rdd2022_exp/best_ckpt.pth']!r}
        verify_best = {best_digest is not None or epoch == 20!r}
        manifest_sha = {HASHES['split_manifest.json']!r}
        training_hours = {hours!r}
        runner_source = {runner.decode()!r}
    """)["source"])
    cells[1]["source"].append("\n" + textwrap.dedent("""
        matches = list(Path("/kaggle/input").rglob("resume_ckpt.pth"))
        if len(matches) != 1:
            raise ValueError("Attach exactly one saved CivicTrust checkpoint")
        src = matches[0]
        # Kaggle notebook outputs nest the weights. Private datasets may be flat.
        manifest_path = src.parent / "split_manifest.json"
        if not manifest_path.is_file():
            manifest_path = src.parent.parent / "split_manifest.json"
        if expected_epoch == 20 and hashlib.sha256(manifest_path.read_bytes()).hexdigest() != manifest_sha:
            raise ValueError("Unexpected split manifest digest")
        prior = json.loads(manifest_path.read_text())
        folder = OUT / "yolox_s_rdd2022_exp"
        folder.mkdir(exist_ok=True)
        resume = folder / src.name
        for name in ("resume_ckpt.pth", "best_ckpt.pth"):
            sha = hashlib.sha256((src.parent / name).read_bytes()).hexdigest()
            if name == "resume_ckpt.pth" and sha != expected_sha:
                raise ValueError("Unexpected resume digest")
            if name == "best_ckpt.pth" and verify_best and sha != best_sha:
                raise ValueError("Unexpected best checkpoint digest")
            shutil.copyfile(src.parent / name, folder / name)
        def completed():
            checkpoint = torch.load(resume, map_location="cpu", weights_only=True)
            for key in ("model", "ema", "ema_updates", "scaler", "optimizer", "best_ap"):
                if key not in checkpoint:
                    raise ValueError("Missing " + key)
            return checkpoint["start_epoch"]
        if completed() != expected_epoch:
            raise ValueError("Wrong start epoch")
        print("Verified checkpoint", expected_epoch, expected_sha, flush=True)
    """))
    install = "".join(cells[2]["source"]).replace('"--depth", "1", ', "")
    install = install.replace('run(sys.executable, "-m", "pip", "install", "-e"',
                              f'run("git", "-C", YOLOX, "checkout", "{PIN}")\nrun(sys.executable, "-m", "pip", "install", "-e"')
    if cpu:
        install = install.replace('run("nvidia-smi")', '').replace('; assert torch.cuda.is_available()', '')
    cells[2] = code(install)
    setup = textwrap.dedent("""
        current = json.loads(manifest.read_text())
        for key in ("mapping_version", "split_images", "split_boxes", "countries", "split_rule", "train_sampling", "source_labels"):
            if current[key] != prior[key]:
                raise ValueError("Split mismatch: " + key)
        os.environ.update(RDD2022_COCO_DIR=str(COCO), YOLOX_OUTPUT_DIR=str(OUT),
                          YOLOX_VARIANT="s", YOLOX_INPUT_SIZE="640", YOLOX_MAX_EPOCH="40",
                          YOLOX_NO_AUG_EPOCHS="8", YOLOX_MIXUP="1", OMP_NUM_THREADS="1", MKL_NUM_THREADS="1")
        runner = YOLOX / "tools/train_session.py"
        runner.write_text(runner_source)
        shutil.copyfile(runner, OUT / runner.name)
    """)
    if cpu:
        cells[5] = code(setup)
        cells[7]["source"].append('\nif val_results["images_missing"] or val_results["images_evaluated"] != current["split_images"]["val"] or val_results["map50"] is None:\n    raise ValueError("Incomplete validation")\n')
    else:
        cells = cells[:5] + [code(setup + textwrap.dedent("""
            import signal
            os.environ["TRAIN_UNTIL"] = str(started + training_hours * 3600)
            for workers in ("2", "0"):
                if completed() >= 40 or time.monotonic() > started + (training_hours - 0.4) * 3600:
                    break
                cmd = [sys.executable, "-u", str(runner), "-f", "yolox/yolox_rdd2022_exp.py",
                       "-d", "1", "-b", "16", "--fp16", "--resume", "-c", str(resume)]
                with (OUT / "training.log").open("a") as log:
                    proc = subprocess.Popen(cmd, cwd=SERVICE, env=dict(os.environ, CT_WORKERS=workers),
                                            stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
                    while proc.poll() is None:
                        try:
                            proc.wait(timeout=60)
                        except subprocess.TimeoutExpired:
                            print((OUT / "training.log").read_text(errors="replace")[-1400:], flush=True)
                            if time.monotonic() > started + (training_hours + 0.1) * 3600 or time.time() - os.fstat(log.fileno()).st_mtime > 1500:
                                os.killpg(proc.pid, signal.SIGKILL)
                                proc.wait()
                    if proc.returncode == 0:
                        break
            print((OUT / "training.log").read_text(errors="replace")[-2000:], flush=True)
        """))]
    if validation_only:
        cells = cells[:8]  # Export and validation only. Never evaluate the test split here.
        cells[7]["source"].append("\n" + textwrap.dedent("""
            thresholds = {}
            for label in ("road_crack", "pothole"):
                points = val_results["operating_points"][label]["points"]
                best = max(points, key=lambda point: (point["f1"], point["conf_threshold"]))
                thresholds[label] = best
            recommendation = dict(dataset="rdd2022-val", model_sha=val_results["model_sha"],
                                  thresholds=thresholds, test_used_for_selection=False,
                                  deployment_changed=False)
            (OUT / "validation_thresholds.json").write_text(json.dumps(recommendation, indent=2))
            print("VALIDATION MAP50", val_results["map50"], flush=True)
            print("VALIDATION THRESHOLDS", json.dumps(recommendation), flush=True)
        """))
    cells.append(code("""
        count = completed()
        state = ("evaluated" if expected_epoch == 40 else "trained") if count == 40 else "partial"
        status = dict(state=state, completed_epochs=count, target_epochs=40, resumed_from=expected_epoch)
        (OUT / "status.json").write_text(json.dumps(status, indent=2))
        print("SESSION STATUS", status, flush=True)
        with (OUT / "SHA256SUMS").open("w") as f:
            for item in sorted(OUT.rglob("*")):
                if item.is_file() and item.name != "SHA256SUMS":
                    line = hashlib.sha256(item.read_bytes()).hexdigest() + "  " + str(item.relative_to(OUT))
                    print(line, file=f)
                    print(line)
        if expected_epoch < 40 and count <= expected_epoch:
            raise RuntimeError("No progress. Keep using the original checkpoint.")
    """))
    if validation_only:
        cells[-1]["source"] = [line.replace('"evaluated"', '"validated"') for line in cells[-1]["source"]]
    for cell in cells[1:]:
        ast.parse("".join(cell["source"]))
    nb["cells"] = cells
    path.write_text(json.dumps(nb, indent=2) + "\n")
    meta = out / "kernel-metadata.json"
    config = json.loads(meta.read_text())
    config["dataset_sources" if dataset else "kernel_sources"] = [source]
    config["enable_gpu"] = not cpu
    if not cpu:
        config["machine_shape"] = "NvidiaTeslaT4"
    meta.write_text(json.dumps(config, indent=2) + "\n")
    return path


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--owner", required=True)
    cli.add_argument("--out", required=True, type=Path)
    cli.add_argument("--source", default=ORIGINAL, help="Kaggle notebook or private dataset owner/slug")
    cli.add_argument("--dataset", action="store_true", help="Attach a private dataset instead of notebook output")
    cli.add_argument("--epoch", type=int, default=20, help="Completed epochs. At 40 build CPU evaluation.")
    cli.add_argument("--sha", default=HASHES["yolox_s_rdd2022_exp/resume_ckpt.pth"])
    cli.add_argument("--hours", type=float, default=9.1, help="GPU budget in hours, excluding shutdown margin")
    cli.add_argument("--validation-only", action="store_true", help="Export and calibrate on validation only, without test evaluation")
    cli.add_argument("--best-sha", help="SHA-256 of the attached best validation checkpoint")
    args = cli.parse_args()
    print(package(args.out, args.owner, args.source, args.epoch, args.sha, args.dataset, args.hours, args.validation_only, args.best_sha))
