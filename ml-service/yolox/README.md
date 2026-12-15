# YOLOX-Nano Road-Damage Training & Evaluation Pipeline

## Kaggle evidence

Open the [private CivicTrust notebook](https://www.kaggle.com/code/abdullah790/civictrust-yolox-nano-rdd2022) with an authorised account. Under **Version 4 → Output → civictrust-yolox**, the original training log and the new evaluation are separate files. The links below also work from this repository without Kaggle access.

| Run | What happened | Evidence |
| --- | --- | --- |
| Version 3 · Tesla T4 | Trained for 30 epochs on 26,835 images. The best checkpoint scored **16.89% validation AP** across IoU thresholds 0.50–0.95 on 5,680 images. The original export check failed after training. | [Epoch history](../../web/public/evidence/yolox-v4/training_history.csv) · [Training split](evidence/kaggle-v4/original_split_manifest.json) |
| Version 4 · CPU | Read version 3’s training history and verified its file hashes. Checked the saved ONNX and a fresh export against the same checkpoint, then tested the original ONNX. No retraining. | [Verification log](evidence/kaggle-v4/evidence.log) · [Hashes and results](../../web/data/docs/yolox-v4/evidence.json) · [Test report](eval_rdd2022_test.json) |

The [reconstructed evaluation split](evidence/kaggle-v4/split_manifest.json) matches the training manifest except for its creation time. The public CSV uses LF line endings. We selected the better of two 30-epoch GPU runs by validation AP (16.89% versus 16.59%) before testing. The validation score averages several overlap thresholds. The test score below uses one overlap threshold of 0.50.

![The last logged loss per epoch, validation AP and held-out AP for road cracks and potholes](../../web/public/evidence/yolox-v4/training_and_evaluation.png)

### Export verification

Version 3 used a single tolerance for coordinates and probabilities. Version 4 checked those separately on three synthetic inputs and two training images. Both exports agreed with PyTorch on which classes met the 20% and 35% confidence cutoffs. The test used the saved model with SHA-256 prefix `6553b869a5cb`.

| Maximum absolute difference | Original ONNX | Fresh ONNX | Limit |
| --- | ---: | ---: | ---: |
| Box coordinates (pixels) | 0.004975 | 0.005341 | 0.02 |
| Probability | 0.00001082 | 0.00001047 | 0.0001 |

### Held-out RDD2022 results

The [Kaggle CPU evaluation](eval_rdd2022_test.json) covered all 5,716 test images with none missing. The model achieved **41.99% mAP@0.5** across two classes. On the Kaggle CPU worker, median detection time was 22.38 ms per image and the 95th percentile was 30.95 ms. These timings exclude network and page loading time.

| Class | Labelled boxes | AP@0.5 |
| --- | ---: | ---: |
| Road crack | 7,208 | 47.83% |
| Pothole | 988 | 36.15% |

The evaluation used the original exported model with a 0.001 confidence cutoff and 0.45 NMS threshold. AP integrates the precision–recall curve. The JSON precision and recall values describe the 0.001 cutoff only.

The web client detected the example road crack at 68.73% confidence with local inference and 69.02% with Vercel inference. Both missed the example pothole at the 20% cutoff. These two examples are a smoke test. The separate Dhaka evaluation and shadow review remain open. Keep YOLOX out of live approval decisions until both are complete.

## Dataset Attribution & Licence
[Arya et al., RDD2022](https://doi.org/10.6084/m9.figshare.21431547.v1) covers Japan, India, the Czech Republic, Norway, the United States and China. CivicTrust grouped the original labels into two classes and created a separate split of the labelled images.

The [DOI metadata](https://api.datacite.org/dois/10.6084/m9.figshare.21431547.v1) lists [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [authors’ repository](https://github.com/sekilab/RoadDamageDetector#license) specifies [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) for images. Neither source explicitly states terms for trained weights. Keep the notebook, weights and source images private pending clarification. The archived logs preserve the licence information available at training time.

- **Model Architecture**: **YOLOX-Nano** (`Megvii-BaseDetection/YOLOX`, **Apache-2.0** licence).
- **Held-out Local Evaluation**: 30–60 consented Dhaka photos (Stream B). **Never** used for training, early stopping, or threshold tuning.

## Class Mapping (`rdd2022_v1`)
| Source RDD2022 Label | Mapped Class | Class ID |
| --- | --- | --- |
| `D00` (Longitudinal crack) | `road_crack` | `0` |
| `D10` (Transverse crack) | `road_crack` | `0` |
| `D20` (Alligator crack) | `road_crack` | `0` |
| `D40` (Pothole) | `pothole` | `1` |

## Step-by-Step Workflow

### 1. Prepare & Validate RDD2022 Splits
Download the official RDD2022 archive from Figshare (`21431547`) and extract it to `/path/to/RDD2022`.
```bash
python yolox/prepare_rdd2022.py \
  --rdd-root /path/to/RDD2022 \
  --out-dir /path/to/rdd2022_coco
```
This validates every XML annotation and bounding box, preserves source labels, splits by gap-based connected sequence components (or contiguous chronological blocks with a `±10`-frame boundary guard buffer for dense country numbering) so near-consecutive frames never leak across splits, materializes `train2017/`, `val2017/`, `test2017/` symlinks (pass `--copy-images` if symlinks are unsupported), and writes `annotations/instances_{train,val,test}.json` plus `split_manifest.json`.

### 2. Fine-Tune YOLOX-Nano (GPU / Colab / Cloud VM)
Easiest: open `train_rdd2022_colab.ipynb` in Colab (T4 GPU). It runs steps 1–4 with checkpoints on Google Drive. The commands below are the same steps by hand.

For a private Kaggle run, generate the notebook from the repository root. The generated notebook includes the five CivicTrust training and evaluation modules it needs, so Kaggle can run it without a GitHub token. GPU and internet access are enabled in the notebook metadata.

```bash
python3 ml-service/yolox/build_kaggle_notebook.py \
  --out /tmp/civictrust-kaggle \
  --id abdullah790/civictrust-yolox-nano-rdd2022
```

For a manual run:

```bash
pip install -r yolox/requirements-train.txt
git clone https://github.com/Megvii-BaseDetection/YOLOX.git /tmp/YOLOX
pip install -e /tmp/YOLOX --no-build-isolation

# Download official COCO-pretrained YOLOX-Nano weights (Apache-2.0)
curl -L -o /tmp/yolox_nano.pth \
  https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.pth

YOLOX_MAX_EPOCH=30 RDD2022_COCO_DIR=/path/to/rdd2022_coco python /tmp/YOLOX/tools/train.py \
  -f yolox/yolox_rdd2022_exp.py \
  -d 1 -b 32 --fp16 -o \
  -c /tmp/yolox_nano.pth
```
Tune confidence/NMS thresholds on `val` **only**.

### 3. Export ONNX & Verify Parity
```bash
RDD2022_COCO_DIR=/path/to/rdd2022_coco python yolox/export_and_verify_onnx.py \
  --exp yolox/yolox_rdd2022_exp.py \
  --ckpt YOLOX_outputs/yolox_rdd2022_exp/best_ckpt.pth \
  --out models/yolox_nano_rdd2022.onnx \
  --version yolox-nano-rdd2022-v1
```
The exporter tests three deterministic inputs before replacing the model. It rejects non-finite outputs, unexpected shapes, coordinate differences above 0.02 input pixels, probability differences above 0.0001 and changes in qualifying classes at the app's two thresholds. The metadata records both file hashes, preprocessing, classes and measured differences.

To recover a saved export after an interrupted check, run the same command with the following additional arguments from `ml-service/`. This verifies the existing file against its checkpoint without retraining or rewriting the ONNX file.

```bash
--verify-existing --sample ../web/public/examples/road_crack.jpg --sample ../web/public/examples/pothole.jpg
```

### 4. Evaluate on RDD2022 Test Split, Then Locked Dhaka Set
To evaluate a verified training output on Kaggle CPU, run this from the repository root using a new private notebook ID and a training output accessible to your account. The notebook checks the model hash and compares the split rules, class mapping and counts with the training manifest. It fails if any test images are missing.

```bash
python3 ml-service/yolox/build_kaggle_notebook.py \
  --out /tmp/civictrust-kaggle-eval --id YOUR_ACCOUNT/civictrust-yolox-rdd2022-eval \
  --evaluate-from TRAINING_ACCOUNT/civictrust-yolox-nano-rdd2022 \
  --model-sha "$(shasum -a 256 ml-service/models/yolox_nano_rdd2022.onnx | cut -d ' ' -f 1)"
kaggle kernels push -p /tmp/civictrust-kaggle-eval
```

For local evaluation, run from `ml-service/`.

```bash
# RDD2022 held-out test split (never val)
python yolox/eval_yolox.py \
  --onnx models/yolox_nano_rdd2022.onnx \
  --coco-json /path/to/rdd2022_coco/annotations/instances_test.json \
  --images-root /path/to/rdd2022_coco/test2017 \
  --dataset-name rdd2022-test \
  --out eval_rdd2022_test.json

# Locked held-out Dhaka evaluation set (never used for training or tuning)
python yolox/eval_yolox.py \
  --onnx models/yolox_nano_rdd2022.onnx \
  --coco-json /path/to/dhaka_eval/instances_dhaka.json \
  --images-root /path/to/dhaka_eval/images \
  --dataset-name dhaka-heldout-v1 \
  --out eval_dhaka_heldout.json
```

### 5. Rollout Policy (Vercel)
1. Follow the [Vercel deployment instructions](../README.md#vercel-deployment) to bundle the verified model in the private function filesystem. Keep model files out of Git and public directories.
2. Verify `GET https://<ml-service>/health` returns `"road_damage_model_loaded": true` with the expected SHA.
3. Run `YOLOX_MODE=shadow` in `web` first (Gemini still controls workflow decisions; no boxes shown in UI).
4. Review shadow-mode logs + `eval_dhaka_heldout.json`, then switch `YOLOX_MODE=active` to enable the road-repair agreement gate and live boxes on officer report photos.

### 6. v2 Training & Evaluation Upgrades
The pipeline supports higher-capacity models and pothole-balanced training without changing the `v1` artifact or split integrity:
- **Dataset balancing & Dhaka train-only augmentation (`prepare_rdd2022.py`)**: `--pothole-oversample <N>` repeats pothole-containing images in `train2017` only (`val2017` and `test2017` remain untouched); `--extra-train-coco` and `--extra-train-images` append additional labelled road-damage photos to `train2017` only (never include held-out Dhaka evaluation images).
- **Variant & resolution scaling (`yolox_rdd2022_exp.py`)**: `YOLOX_VARIANT` (`nano`, `s`, `m`; default `nano`), `YOLOX_INPUT_SIZE` (`416`, `640`, etc., multiple of `32`), `YOLOX_MIXUP` (`0`/`1`), `YOLOX_NO_AUG_EPOCHS`, and `YOLOX_MAX_EPOCH`. Larger variants (`s`/`m`) use standard convolutions (`depthwise=False`).
- **Threshold calibration (`eval_yolox.py`)**: Evaluation reports now include `operating_points` (per-class precision, recall, F1 across confidence thresholds `0.10`–`0.45` plus `best_f1_threshold`) so confidence thresholds can be tuned on `val2017` before running final `test2017` and held-out Dhaka evaluation.
- **Kaggle `v2` notebook builder (`build_kaggle_notebook.py`)**: Build a private `v2` Kaggle GPU notebook with `--variant s --input-size 640 --epochs 40 --pothole-oversample 3 --mixup` (and optionally `--resume-from <owner/slug>` to continue across Kaggle sessions).

## YOLOX-S v2 final results

Both private Kaggle continuations completed 40 epochs. The reference run's checkpoint passed CPU ONNX parity and evaluation on 5,680 validation and 5,716 test images. Test mAP@0.5 was **58.40%**, with **62.73%** crack AP and **54.07%** pothole AP. See [verified results, provenance and hashes](evidence/v2-final/README.md). The reference run's model has been deployed in shadow mode since 15 December 2026, replacing v1. Dhaka validation remains pending.

## Continue YOLOX-S v2

**Completed on 14 December 2026.** The instructions below preserve the epoch-20 recovery procedure. Do not start another epoch-20 run for this completed experiment. Use the final Kaggle outputs above for further evaluation or deployment preparation.

**14 December 2026** · [Session 1](https://www.kaggle.com/code/swarlok/civictrust-yolox-s-v2) version 1 saved [20 of 40 epochs](evidence/v2-epoch20/status.json). At epoch 20, best validation AP at IoU 0.50–0.95 was 19.40%. Final results are documented above. Check both private continuations, the [reference run](https://www.kaggle.com/code/swarlok/civictrust-yolox-s-v2-from-20) and the [second run](https://www.kaggle.com/code/abdullah790/civictrust-yolox-s-v2-from-20), before scheduling more GPU time. They resume independently from epoch 20. Never add their epoch counts together. Use validation AP to choose a finished checkpoint before held-out testing. Keep v1 in shadow mode.

From the repository root on branch `main`, use Python 3.10+ and an authenticated Kaggle CLI. The command below uses the original private notebook output if your account can read it.

```bash
git switch main
git pull --ff-only origin main
python3 ml-service/yolox/resume_v2.py --owner YOUR_USERNAME --out /tmp/ct-from20
kaggle kernels push -p /tmp/ct-from20 --timeout 33600 --accelerator NvidiaTeslaT4
kaggle kernels status YOUR_USERNAME/civictrust-yolox-s-v2-from-20
```

**Access** · The notebook owner must grant each teammate access to the private Kaggle output. Git access alone cannot read it. Use your own Kaggle credentials. Check your access before scheduling a GPU session with `kaggle kernels files swarlok/civictrust-yolox-s-v2/1 --page-size 100`. Look for both `yolox_s_rdd2022_exp/resume_ckpt.pth` and `yolox_s_rdd2022_exp/best_ckpt.pth` under `civictrust-yolox/`. Keep the source notebook unchanged. Never put tokens, datasets or model weights into Git.

The [private epoch-20 dataset](https://www.kaggle.com/datasets/abdullah790/civictrust-yolox-s-epoch20) keeps `resume_ckpt.pth`, `best_ckpt.pth` and `split_manifest.json` in one folder. With access to this dataset, generate the alternative notebook as follows. Leave at least 15 minutes between the training budget and the Kaggle timeout to save output.

```bash
python3 ml-service/yolox/resume_v2.py --owner YOUR_USERNAME --out /tmp/ct-dataset20 \
  --dataset --source abdullah790/civictrust-yolox-s-epoch20 --hours 11
kaggle kernels push -p /tmp/ct-dataset20 --timeout 41400 --accelerator NvidiaTeslaT4
```

The generator pins upstream YOLOX and verifies the five training modules and original runner against [session hashes](evidence/v2-epoch20/SHA256SUMS). It checks the attached checkpoint before downloading RDD2022, then compares split and sampling details. The full `resume_ckpt.pth` restores model, optimizer, EMA, scaler and best AP for epoch 21. Keep `best_ckpt.pth` alongside it for export. The generic builder's `latest_ckpt.pth` path does not restore all this state. The run uses YOLOX-S 640, FP16, batch 16, 3× pothole sampling, mixup and 8 final epochs without augmentation.

**Next session** · Inspect `civictrust-yolox/status.json` and `SHA256SUMS` in saved output. A completed Kaggle session may still be partial. Use its actual completed epoch and the SHA-256 of **resume_ckpt.pth**. Below 40 use GPU again. At 40 the generator switches to CPU for ONNX parity, validation calibration and evaluation of all 5,716 test images. Use an empty output directory for every run.

```bash
python3 ml-service/yolox/resume_v2.py --owner YOUR_USERNAME --out /tmp/ct-next \
  --source OWNER/PREVIOUS_NOTEBOOK --epoch 40 --sha RESUME_SHA256
kaggle kernels push -p /tmp/ct-next
```

Check the ONNX metadata, both evaluation JSON files and output hashes before comparing with v1. The separate held-out Dhaka review is still required before activation.

## Validate an alternative finished checkpoint

Use validation data to compare checkpoints and calibrate thresholds before any additional test evaluation. The validation notebook exports ONNX with parity checks, verifies both attached weight hashes, evaluates all 5,680 validation images and saves `validation_thresholds.json`. It runs on Kaggle CPU and leaves deployment settings unchanged.

The second run's completed checkpoint is stored in its private continuation notebook, and its hashes are recorded in [the final training manifest](evidence/v2-final/second-run/SHA256SUMS). With the owning Kaggle account authenticated, prepare its validation notebook from the repository root.

```bash
python3 ml-service/yolox/resume_v2.py --owner abdullah790 \
  --out /tmp/ct-validation --epoch 40 --validation-only \
  --source abdullah790/civictrust-yolox-s-v2-from-20 \
  --sha 874ed0eb0167db1f40e07726c193a11793a0ff9bdd106a631bb082d6871dd310 \
  --best-sha 7f646dfabfb46cfdf1a5fcbdda2bc66bb6ef94aeb03b002beb96d3723fc65b66
kaggle kernels push -p /tmp/ct-validation --timeout 21600
kaggle kernels status abdullah790/civictrust-yolox-s-v2-validation
```

Compare validation mAP@0.5 with the verified reference-run ONNX baseline of 59.02%. Compare pothole AP and the precision/recall tradeoff as well. Extra GPU training is justified only if the validation results or learning curve identify a useful next experiment. A better training log score alone does not establish better ONNX performance. Never tune repair safety thresholds using the held-out test sweep.

Second-run validation completed on 15 December 2026. Its validation mAP@0.5 was 58.98%, against 59.02% for the reference run. ONNX parity passed and all 5,680 validation images were evaluated. See the [comparison, thresholds and verified evidence](evidence/v2-second-run-validation/README.md). The reference run remains the preferred candidate.
