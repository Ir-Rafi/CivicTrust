# YOLOX-Nano Road-Damage Training & Evaluation Pipeline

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

RDD2022_COCO_DIR=/path/to/rdd2022_coco python /tmp/YOLOX/tools/train.py \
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
Verifies PyTorch vs ONNX Runtime parity and writes `models/yolox_nano_rdd2022.meta.json` (SHA-256, preprocessing params, class names).

### 4. Evaluate on RDD2022 Test Split, Then Locked Dhaka Set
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
1. Upload `yolox_nano_rdd2022.onnx` and `yolox_nano_rdd2022.meta.json` to controlled storage (GitHub Release asset, Hugging Face Hub, or Supabase Storage) and set `ROAD_DAMAGE_MODEL_URL`, `ROAD_DAMAGE_MODEL_SHA256`, `ROAD_DAMAGE_META_URL`, and `ROAD_DAMAGE_META_SHA256` in Render env vars (`Dockerfile` verifies both SHA-256 digests on startup before launching `uvicorn`).
2. Verify `GET https://<ml-service>/health` returns `"road_damage_model_loaded": true` with the expected SHA.
3. Run `YOLOX_MODE=shadow` in `web` first (Gemini still controls workflow decisions; no boxes shown in UI).
4. Review shadow-mode logs + `eval_dhaka_heldout.json`, then switch `YOLOX_MODE=active` to enable the road-repair agreement gate and live boxes on officer report photos.
