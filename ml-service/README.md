# CivicTrust ML Inference Service

A stateless FastAPI service that runs CivicTrust's on-image models with ONNX Runtime on CPU:

- **Privacy blurring:** detects faces and licence plates and blurs them before any photo can be published.
- **Road-damage detection:** finds road cracks and potholes with a fine-tuned YOLOX model.

The service holds no database credentials and stores nothing. The CivicTrust web app calls it server-to-server with a bearer token. In production it runs as a separate Vercel project in Singapore (`sin1`), next to the app's database.

## Contents

- [API](#api)
- [Models](#models)
- [Road-damage model status](#road-damage-model-status)
- [Local development](#local-development)
- [Configuration](#configuration)
- [Deployment (Vercel)](#deployment-vercel)
- [Quality assurance](#quality-assurance)

## API

Every inference request needs `Authorization: Bearer <ML_SERVICE_TOKEN>`. Requests without a valid token get `401`, and if the service has no token configured it refuses all inference with `503`. Images are sent as base64 (JPEG, PNG or WebP, up to 4 MB before encoding); larger requests get `413`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Which models are loaded, with their versions and SHA-256 prefixes. No authentication. |
| `POST` | `/v1/privacy/blur` | Returns a blurred copy of the image and the face and plate boxes found. |
| `POST` | `/v1/road-damage/detect` | Returns road-crack and pothole detections with normalised boxes and confidences. |

Request body (both `POST` endpoints):

```json
{ "image_base64": "<base64 image>", "mime_type": "image/jpeg" }
```

**`/v1/privacy/blur`** returns `blurred_image_base64`, `boxes` (`face` or `license_plate`, each with `bbox` and `confidence`), `detector_version`, `duration_ms` and `uncertain`. When a privacy model is missing or a check cannot complete, `uncertain` is `true`. The web app then holds the photo for officer review (`privacy_status = 'needs_review'`) and never treats it as safe.

**`/v1/road-damage/detect`** returns `status` (`ok`, `model_unavailable` or `error`), `model_version`, `model_sha`, `input_size`, `duration_ms` and `detections` (`road_crack` or `pothole`, each with `bbox` and `confidence`). If no verified model is loaded, the service answers `model_unavailable` instead of guessing.

## Models

All model files are pinned by SHA-256. Files are not committed to Git (`models/` is ignored).

| Task | Model | Input | Licence | SHA-256 |
| --- | --- | --- | --- | --- |
| Faces | OpenCV Zoo `face_detection_yunet_2023mar.onnx` (227 KB) | any | MIT | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` |
| Licence plates | `open-image-models` `yolo-v9-t-640-license-plates-end2end.onnx` (7.65 MB) | 640 × 640 | MIT | `c3c1026ca7d0585dd88084d68182dd897113712fa734ae1557ca70174440c076` |
| Road damage, v2 | Fine-tuned YOLOX-S `yolox_s_rdd2022.onnx` | 640 × 640 | Apache-2.0 architecture; [private weights](yolox/README.md#dataset-attribution--licence) | `f9947b1342f826e42dc67ddc6b91d1ddde8714613cf518171378138d71ca7809` |
| Road damage, v1 | Fine-tuned YOLOX-Nano `yolox_nano_rdd2022.onnx` | 416 × 416 | Apache-2.0 architecture; [private weights](yolox/README.md#dataset-attribution--licence) | `6553b869a5cb9ad22326fb016bb43aec03b7b66de31ab21ccee8e12a89885bb8` |

`scripts/download_models.py` downloads the two privacy models from their public sources and verifies them. The road-damage weights are private and are placed by hand. Each one comes with a `.meta.json` file holding its input size, thresholds and SHA-256.

**Integrity check.** At start-up the service compares the road-damage ONNX with the SHA-256 in its `.meta.json`. If they differ, the model stays unloaded and `/health` reports the reason in `road_damage_model_error`. This stops one model's settings from being applied to different weights.

**Model selection.** When `ROAD_DAMAGE_MODEL_PATH` is not set, the service loads `yolox_s_rdd2022.onnx` if it is present, and otherwise `yolox_nano_rdd2022.onnx`.

## Road-damage model status

| Version | Held-out RDD2022 test mAP@0.5 | Test images | Status |
| --- | --- | --- | --- |
| v2, YOLOX-S, 40 epochs | **58.40%** | 5,716 | Verified; the service and packaging support it. Pending deployment. |
| v1, YOLOX-Nano, 30 epochs | 41.99% | 5,716 | Deployed on Eight in shadow mode. |

Both models run in **shadow mode**: the app records their results next to the AI photo check, but they do not decide anything. RDD2022 contains no Bangladeshi images, so neither model has been validated on Dhaka roads yet. Active decisions stay off until that validation is done.

Training, export, parity checks and full evaluation evidence are in [yolox/README.md](yolox/README.md) and the [verified v2 results](yolox/evidence/v2-final/README.md).

## Local development

Tested with Python 3.12.

```bash
cd ml-service
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python scripts/download_models.py          # privacy models, SHA-256 verified
pytest -q                                  # all tests
export ML_SERVICE_TOKEN="$(openssl rand -hex 32)"
uvicorn app.main:app --host 127.0.0.1 --port 8001
```

To include road-damage detection, copy the verified ONNX and its `.meta.json` into `models/` before starting the service.

Point the web app at the local service in `web/.env.local`:

```env
PRIVACY_SERVICE_URL=http://127.0.0.1:8001
PRIVACY_SERVICE_TOKEN=<same value as ML_SERVICE_TOKEN>
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `ML_SERVICE_TOKEN` | none (required) | Bearer token the web app must send |
| `ROAD_DAMAGE_MODEL_PATH` | v2 if present, else v1 | Road-damage ONNX to load |
| `ROAD_DAMAGE_CONF_THRESHOLD` | `0.20` | Lowest detection score returned. Must not exceed the web app's residual-damage threshold (0.20). |
| `ROAD_DAMAGE_NMS_THRESHOLD` | `0.45` | Overlap threshold for removing duplicate boxes |
| `FACE_SCORE_THRESHOLD` | `0.45` | Face detection threshold |
| `PLATE_SCORE_THRESHOLD` | `0.35` | Licence-plate detection threshold |
| `BOX_PADDING_RATIO` | `0.14` | Extra margin blurred around each face and plate |
| `FACE_MODEL_PATH`, `PLATE_MODEL_PATH` | files in `models/` | Override the privacy model locations |

On the web app side, `YOLOX_MODE` (`off`, `shadow` or `active`) controls how road-damage results are used, and `ROAD_DAMAGE_TIMEOUT_MS` (default `8000`) limits each call. `ROAD_DAMAGE_SERVICE_URL` and `ROAD_DAMAGE_SERVICE_TOKEN` default to the privacy service settings.

## Deployment (Vercel)

Production runs as a separate Vercel project. Its address is kept out of the repository; ask the deployment owner for it. The web app uses:

- `PRIVACY_SERVICE_URL` set to the ML service address
- `PRIVACY_SERVICE_TOKEN` matching the service's `ML_SERVICE_TOKEN`
- `YOLOX_MODE=shadow`

The ML project needs only the model files: no storage credentials or signed download URLs.

### Release steps

1. **Place the models.** Put the verified road-damage ONNX in the ignored `ml-service/models/` folder, next to the two privacy models. For v2 this is `yolox_s_rdd2022.onnx`, whose SHA-256 is listed in the [v2 evidence](yolox/evidence/v2-final/SHA256SUMS).
2. **Stage the bundle.** Run the packaging script from the repository root. It verifies all three model hashes and stages a minimal bundle containing only the runtime code, the three models and the verified metadata. It packages v2 by default; add `v1` as a second argument to package YOLOX-Nano instead.
3. **Deploy** from the staged folder with access to the Vercel project. Replace `<ml-project>` with the ML Vercel project name and `<vercel-scope>` with the team or account that owns it. Keep the staged folder private and delete it afterwards.

```bash
work="$(mktemp -d)" &&
python3 ml-service/scripts/package_vercel.py "$work/service" &&
(
  cd "$work/service" &&
  vercel link --yes --project <ml-project> --scope <vercel-scope> &&
  vercel deploy --prod --yes --scope <vercel-scope>
)
```

### After each release

- Confirm the three model hashes and the road-damage `model_version` on `/health`.
- Call both authenticated endpoints with public sample images.
- The web app's `/api/health` covers configuration and database access only, not the models.

### Limits

- The upload forms scale photos to a 1,024-pixel long edge.
- Larger direct uploads can exceed the [Vercel request size limit](https://vercel.com/docs/functions/limitations#request-body-size) once base64-encoded.
- Each function call may run for up to 30 seconds.
- A photo whose blur check fails is never published.

## Quality assurance

Privacy blurring is reviewed by hand on real Dhaka photos before photos are approved for the public gallery. The [23-photo review](../Docs/DHAKA_BLUR_REVIEW.md) records two missed motorcycle plates, the overlapping-crop fix and the remaining limitations.

```bash
python scripts/inspect_blur.py /path/to/dhaka-photos /tmp/blur-qa
```

Check every generated `*_blurred.jpg` and `inspection_report.json`. Pay attention to Bangladeshi plates, side faces, shadows, rain and low light.
