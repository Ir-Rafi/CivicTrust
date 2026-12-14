# CivicTrust ML Inference Service

Eight runs FastAPI and ONNX Runtime in a separate Vercel project in Singapore. The Next.js server calls it with a bearer token. The service has no database credentials.

- **Phase 1 (`POST /v1/privacy/blur`)**: Face and licence-plate detection + Gaussian blur.
- **Phase 2 (`POST /v1/road-damage/detect`)**: YOLOX-Nano ONNX road-damage detector (`road_crack`, `pothole`) — see [yolox/README.md](yolox/README.md) for RDD2022 preparation, training, ONNX export/parity check, and held-out Dhaka evaluation.

YOLOX-S v2 has also completed 40 epochs and Kaggle CPU evaluation, with **58.40% test mAP@0.5** on 5,716 RDD2022 images. [Verified v2 results](yolox/evidence/v2-final/README.md). The pinned deployment below remains v1 while Dhaka validation and v2 deployment preparation are pending.

## Pinned Models & Licences

| Task | Model | Licence | Runtime Contract | SHA-256 |
| --- | --- | --- | --- | --- |
| Faces | OpenCV Zoo `face_detection_yunet_2023mar.onnx` (227 KB) | MIT | `cv2.FaceDetectorYN` | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` |
| Licence plates | `open-image-models` `yolo-v9-t-640-license-plates-end2end.onnx` (7.65 MB) | MIT | `open_image_models.create_detector(..., backend="yolo_v9")` | `c3c1026ca7d0585dd88084d68182dd897113712fa734ae1557ca70174440c076` |
| Road damage | Fine-tuned YOLOX-Nano `yolox_nano_rdd2022.onnx` (416×416, 2 classes) | Apache-2.0 architecture, [private weights](yolox/README.md#dataset-attribution--licence) | `app.road_damage.YoloxRoadDamageDetector` | `6553b869a5cb9ad22326fb016bb43aec03b7b66de31ab21ccee8e12a89885bb8` |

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

## Vercel deployment

The `civictrust-eight-ml` project serves [inference](https://civictrust-eight-ml.vercel.app/health). The [Eight app](https://civictrust-eight.vercel.app/api/health) uses `PRIVACY_SERVICE_URL=https://civictrust-eight-ml.vercel.app`, a private `PRIVACY_SERVICE_TOKEN` matching the service's `ML_SERVICE_TOKEN`, and `YOLOX_MODE=shadow`. Leave the dedicated road URL and token unset to reuse these settings. Only the ML project needs the model files. It does not need storage credentials or a signed download URL.

For a repeat deployment, place the verified v1 ONNX in the ignored `ml-service/models/` directory alongside the two privacy models. Run from the repository root with access to the existing Vercel project. The staging script checks all three hashes and packages only the runtime, models and verified metadata. Keep the temporary folder private.

```bash
work="$(mktemp -d)" &&
python3 ml-service/scripts/package_vercel.py "$work/service" &&
(
  cd "$work/service" &&
  vercel link --yes --project civictrust-eight-ml --scope jahidul-islams-projects-59e937e5 &&
  vercel deploy --prod --yes --scope jahidul-islams-projects-59e937e5
)
```

Check the three model hashes on `/health` and run both authenticated endpoints on public samples. The app's `/api/health` reports configuration and database access only. The standard upload forms scale images to a 1,024-pixel long edge. Large direct uploads may exceed the [Vercel request limit](https://vercel.com/docs/functions/limitations#request-body-size) after base64 encoding. Failed blur checks block publication.

## Manual QA (20–30 Dhaka photos)

The [23-photo review](../Docs/DHAKA_BLUR_REVIEW.md) records the missed motorcycle plates, the overlapping crop fix and its limitations.

```bash
python scripts/inspect_blur.py /path/to/dhaka-photos /tmp/blur-qa
```
Inspect every generated `*_blurred.jpg` and `inspection_report.json` (Bangladeshi plates, side faces, shadows, rain, low light) before approving photos for the public gallery.
