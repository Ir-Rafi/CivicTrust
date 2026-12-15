# YOLOX-S v2 Kaggle evidence

Verified on 14 December 2026. Both private GPU continuations resumed the same epoch-20 checkpoint and completed epoch 40. Their epoch counts are independent.

- [Reference run: training](https://www.kaggle.com/code/swarlok/civictrust-yolox-s-v2-from-20), version 1
- [Second run: training](https://www.kaggle.com/code/abdullah790/civictrust-yolox-s-v2-from-20), version 1
- [Reference run: CPU evaluation](https://www.kaggle.com/code/swarlok/civictrust-yolox-s-v2-evaluation), version 1

The evaluation reports below belong to the reference run's best validation checkpoint. The second run's ONNX export and validation completed later, with 58.98% validation mAP@0.5; its [comparison and calibration evidence](../v2-second-run-validation/README.md) is recorded separately. Training logs report best validation AP at IoU 0.50–0.95 of 27.06% for the reference run and 27.11% for the second run. These differ from the ONNX reports' AP@0.5 metric.

## Results

| Split | Images | Missing | mAP@0.5 | Crack AP@0.5 | Pothole AP@0.5 |
|---|---|---|---|---|---|
| Validation | 5,680 | 0 | 59.02% | 63.16% | 54.88% |
| Test | 5,716 | 0 | 58.40% | 62.73% | 54.07% |

The test mAP@0.5 is 16.41 percentage points above v1's 41.99%. All benchmark images are from outside Bangladesh. Dhaka validation remains pending. Test operating-point sweeps are diagnostic only. Select deployment thresholds using validation results, never the test sweep. The validation F1 sweep preferred 0.35 for both classes among the tested thresholds. The exported artifact retains confidence 0.20. Deployment thresholds and the repair agreement gate require separate review.

The ONNX parity check used three samples. Maximum box error was 0.004303 pixels and maximum score error was 0.000006125. The full ONNX and checkpoint digests are in the metadata. Verify each downloaded result against SHA256SUMS. The manifest also lists private model files, which are intentionally absent from Git. The training status and output hashes of each run are kept in [reference-run](reference-run/SHA256SUMS) and [second-run](second-run/SHA256SUMS).

The reference run's exported model was deployed in shadow mode on 15 December 2026, replacing YOLOX-Nano v1. It records results but decides nothing. These results do not establish Dhaka accuracy or readiness for active decisions. Weights and image datasets remain private. Kaggle owners must grant access to private notebook outputs.
