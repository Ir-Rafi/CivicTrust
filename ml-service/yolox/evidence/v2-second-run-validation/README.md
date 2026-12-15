# YOLOX-S v2 second-run validation

Verified on 15 December 2026 against the saved Kaggle output hashes.

The [private validation notebook](https://www.kaggle.com/code/abdullah790/civictrust-yolox-s-v2-validation), version 1, uses the completed epoch-40 checkpoint from the [second training run](https://www.kaggle.com/code/abdullah790/civictrust-yolox-s-v2-from-20), version 1. Both checkpoint hashes were verified before export. ONNX parity passed on three samples. No test evaluation was performed for this candidate.

| Validation metric | Second run | Reference run |
|---|---|---|
| Images | 5,680, none missing | 5,680, none missing |
| mAP@0.5 | 58.98% | 59.02% |
| Road crack AP@0.5 | 63.38% | 63.16% |
| Pothole AP@0.5 | 54.58% | 54.88% |

The difference in overall mAP is 0.04 percentage points. It does not establish a statistically meaningful advantage. The reference run remains the preferred candidate because it has slightly higher overall validation mAP and pothole AP, and it has completed held-out test evaluation. The second run has slightly higher crack AP and a different precision/recall tradeoff.

The validation F1 sweep preferred confidence 0.35 for cracks and 0.45 for potholes among the tested values. These recommendations are stored in validation_thresholds.json. They are not applied to the repair safety gate, which must still receive residual damage boxes from confidence 0.20. Raising that threshold would hide evidence needed by the existing safety rule.

No trained weights, image datasets or API credentials are included. Verify report files against SHA256SUMS. The manifest also names private model files absent from Git. The [reference run results](../v2-final/README.md) retain the original test evidence. Dhaka validation remains pending.
