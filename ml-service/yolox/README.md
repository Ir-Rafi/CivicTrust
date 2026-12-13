# YOLOX-Nano Road-Damage Training & Evaluation Pipeline

## Verified model

Both 30-epoch runs used 26,835 training images and 5,680 validation images. The selected checkpoint scored 16.89% validation AP over IoU thresholds 0.50–0.95, compared with 16.59% for the other run. Selection used validation scores only.

| Artifact | SHA-256 |
| --- | --- |
| Selected best checkpoint | `481207c38ef85c174d23c16520db9e5381556235bea8063e0e90ba90c3a8fc7b` |
| Verified ONNX | `6553b869a5cb9ad22326fb016bb43aec03b7b66de31ab21ccee8e12a89885bb8` |

On three synthetic inputs and the two road examples in `web/public/examples/`, the largest PyTorch vs ONNX differences were 0.00452 pixels and 0.0000185 in probability. Both runtimes agreed on which predictions qualified at 20% and 35% confidence. These checks measure export consistency.

### Held-out RDD2022 results

The [Kaggle CPU evaluation](eval_rdd2022_test.json) covered all 5,716 test images with none missing. The model achieved **41.99% mAP@0.5** across two classes. Median detection time was 20.48 ms per image on the evaluation worker.

| Class | Labelled boxes | AP@0.5 |
| --- | ---: | ---: |
| Road crack | 7,208 | 47.83% |
| Pothole | 988 | 36.15% |

The evaluation used the original exported model with a 0.001 confidence cutoff and 0.45 NMS threshold. AP integrates the precision–recall curve. The JSON precision and recall values describe the 0.001 cutoff only. The evaluation predates the fix to include detections exactly at the cutoff. The report uses a filename-derived model version because the original export lacked metadata. Its hash matches the verified ONNX above.

The local web client in shadow mode detected the example road crack at 68.73% confidence and missed the example pothole at the 20% cutoff. These two examples are a smoke test. The separate Dhaka evaluation and shadow review remain open. Keep YOLOX out of live approval decisions until both are complete.

## Dataset Attribution & Licence
- **Training/Validation/Test Dataset**: **RDD2022** (Road Damage Dataset 2022, released through IEEE BigData CRDDC 2022 — Arya et al., *sekilab/RoadDamageDetector*, Figshare `21431547`).
  - Licence: **to be confirmed.** The official figshare record (DOI 10.6084/m9.figshare.21431547) states no licence, and the authors' GitHub licence (MIT) covers their code, not the images. Confirm the terms with the dataset authors before sharing trained weights or derived data.
  - Source countries in full release: Japan, India, Czech, Norway, United States, China_MotorBike, China_Drone.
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

### 5. Rollout Policy (Render / Cloud Run)
1. Keep the model and its metadata private. Once the terms permit sharing, configure controlled storage and set `ROAD_DAMAGE_MODEL_URL`, `ROAD_DAMAGE_MODEL_SHA256`, `ROAD_DAMAGE_META_URL`, and `ROAD_DAMAGE_META_SHA256` in the ML service environment. The container verifies both SHA-256 digests on startup.
2. Verify `GET https://<ml-service>/health` returns `"road_damage_model_loaded": true` with the expected SHA.
3. Run `YOLOX_MODE=shadow` in `web` first (Gemini still controls workflow decisions; no boxes shown in UI).
4. Review shadow-mode logs + `eval_dhaka_heldout.json`, then switch `YOLOX_MODE=active` to enable the road-repair agreement gate and live boxes on officer report photos.
