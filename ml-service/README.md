# CivicTrust ML Inference Service

Standalone FastAPI + ONNX Runtime inference service (kept separate from Vercel serverless functions).

- **Phase 1 (`POST /v1/privacy/blur`)**: Face and licence-plate detection + Gaussian blur.
- **Phase 2 (`POST /v1/road-damage/detect`)**: YOLOX-Nano ONNX road-damage detector (`road_crack`, `pothole`) — see [yolox/README.md](yolox/README.md) for RDD2022 preparation, training, ONNX export/parity check, and held-out Dhaka evaluation.

## Pinned Models & Licences

| Task | Model | Licence | Runtime Contract | SHA-256 |
| --- | --- | --- | --- | --- |
| Faces | OpenCV Zoo `face_detection_yunet_2023mar.onnx` (227 KB) | MIT | `cv2.FaceDetectorYN` | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` |
| Licence plates | `open-image-models` `yolo-v9-t-640-license-plates-end2end.onnx` (7.65 MB) | MIT | `open_image_models.create_detector(..., backend="yolo_v9")` | `c3c1026ca7d0585dd88084d68182dd897113712fa734ae1557ca70174440c076` |
| Road damage | Fine-tuned YOLOX-Nano `yolox_nano_rdd2022.onnx` (416×416, 2 classes) | Apache-2.0 (model) / licence to be confirmed (RDD2022) | `app.road_damage.YoloxRoadDamageDetector` | Written to `models/yolox_nano_rdd2022.meta.json` on export |

> If either model file is absent, the service sets `uncertain: true` so the Next.js backend holds the photo in `privacy_status = 'needs_review'` instead of silently marking it safe.

## Setup & Run

```bash
cd ml-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python scripts/download_models.py
pytest -v
export ML_SERVICE_TOKEN="$(openssl rand -hex 32)"
uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Then set in `web/.env.local`:
```env
PRIVACY_SERVICE_URL=http://127.0.0.1:8001
PRIVACY_SERVICE_TOKEN=<same value as ML_SERVICE_TOKEN>
```

## Manual QA (20–30 Dhaka photos)

```bash
python scripts/inspect_blur.py /path/to/dhaka-photos /tmp/blur-qa
```
Inspect every generated `*_blurred.jpg` and `inspection_report.json` (Bangladeshi plates, side faces, shadows, rain, low light) before approving photos for the public gallery.
