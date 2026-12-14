# YOLOX-S v2 Kaggle evidence

Verified on 14 December 2026. Both private GPU continuations resumed the same epoch-20 checkpoint and completed epoch 40. Their epoch counts are independent.

- [swarlok training](https://www.kaggle.com/code/swarlok/civictrust-yolox-s-v2-from-20), version 1
- [abdullah790 training](https://www.kaggle.com/code/abdullah790/civictrust-yolox-s-v2-from-20), version 1
- [swarlok CPU evaluation](https://www.kaggle.com/code/swarlok/civictrust-yolox-s-v2-evaluation), version 1

The evaluation reports here belong to swarlok's best validation checkpoint. Abdullah's checkpoint has not been exported or evaluated in this evidence set. Training logs report best validation AP at IoU 0.50–0.95 of 27.06% for swarlok and 27.11% for Abdullah. These differ from the ONNX reports' AP@0.5 metric.

## Results

| Split | Images | Missing | mAP@0.5 | Crack AP@0.5 | Pothole AP@0.5 |
|---|---|---|---|---|---|
| Validation | 5,680 | 0 | 59.02% | 63.16% | 54.88% |
| Test | 5,716 | 0 | 58.40% | 62.73% | 54.07% |

The test mAP@0.5 is 16.41 percentage points above v1's 41.99%. All benchmark images are from outside Bangladesh. Dhaka validation remains pending. Test operating-point sweeps are diagnostic only. Select deployment thresholds using validation results, never the test sweep. The validation F1 sweep preferred 0.35 for both classes among the tested thresholds. The exported artifact retains confidence 0.20. Deployment thresholds and the repair agreement gate require separate review.

The ONNX parity check used three samples. Maximum box error was 0.004303 pixels and maximum score error was 0.000006125. The full ONNX and checkpoint digests are in the metadata. Verify each downloaded result against SHA256SUMS. The manifest also lists private model files, which are intentionally absent from Git.

The deployed app still uses YOLOX-Nano v1 in shadow mode. These results do not establish Dhaka accuracy or deployment readiness. Weights and image datasets remain private. Kaggle owners must grant access to private notebook outputs.
