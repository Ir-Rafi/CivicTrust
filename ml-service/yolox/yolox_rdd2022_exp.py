"""Megvii YOLOX experiment definition for CivicTrust RDD2022 (2 classes: road_crack, pothole).

Defaults to YOLOX-Nano at 416x416 for backwards compatibility with v1.
Supports YOLOX_VARIANT=s|m and YOLOX_INPUT_SIZE=640 for higher small-pothole recall in v2.
Trained on RDD2022 train split (and optional separate Dhaka training split); tuned on val split.
Held-out evaluation Dhaka photos are NEVER included here.
"""

from __future__ import annotations

import os
from yolox.exp import Exp as BaseExp

YOLOX_VARIANTS: dict[str, tuple[float, float, bool]] = {
    "nano": (0.33, 0.25, True),
    "s": (0.33, 0.50, False),
    "m": (0.67, 0.75, False),
}


def resolve_variant(raw: str | None) -> tuple[str, float, float, bool]:
    key = (raw or "nano").strip().lower()
    if key not in YOLOX_VARIANTS:
        raise ValueError(f"Unsupported YOLOX_VARIANT {raw!r}; expected one of {tuple(YOLOX_VARIANTS)}")
    depth, width, depthwise = YOLOX_VARIANTS[key]
    return key, depth, width, depthwise


def resolve_input_size(raw: str | None) -> tuple[int, int]:
    size = int(raw or "416")
    if size < 320 or size % 32 != 0:
        raise ValueError(f"YOLOX_INPUT_SIZE must be >= 320 and a multiple of 32, got {size}")
    return (size, size)


class Exp(BaseExp):
    def __init__(self) -> None:
        super().__init__()
        variant, self.depth, self.width, self._depthwise = resolve_variant(os.environ.get("YOLOX_VARIANT"))
        size = resolve_input_size(os.environ.get("YOLOX_INPUT_SIZE"))
        self.input_size = size
        self.test_size = size
        self.random_size = (14, 26) if size[0] >= 640 else (10, 20)
        self.mosaic_scale = (0.5, 1.5)
        self.enable_mixup = os.environ.get("YOLOX_MIXUP", "").strip().lower() in ("1", "true", "yes")

        # Two CivicTrust road-damage classes: 0=road_crack (D00/D10/D20), 1=pothole (D40)
        self.num_classes = 2
        self.data_dir = os.environ.get("RDD2022_COCO_DIR", "data/rdd2022_coco")
        self.train_name = "train2017"
        self.val_name = "val2017"
        self.test_name = "test2017"
        self.train_ann = "instances_train.json"
        self.val_ann = "instances_val.json"
        self.test_ann = "instances_test.json"

        self.max_epoch = int(os.environ.get("YOLOX_MAX_EPOCH", "60"))
        self.warmup_epochs = min(5, max(1, self.max_epoch // 6))
        raw_no_aug = os.environ.get("YOLOX_NO_AUG_EPOCHS")
        self.no_aug_epochs = int(raw_no_aug) if raw_no_aug is not None else min(10, max(2, self.max_epoch // 5))
        self.eval_interval = 5
        # Low cut-off for mAP during training evaluation; the runtime cut-off is set at export (0.20).
        self.test_conf = 0.01
        self.nmsthre = 0.45
        self.exp_name = "yolox_rdd2022_exp" if variant == "nano" else f"yolox_{variant}_rdd2022_exp"
        self.output_dir = os.environ.get("YOLOX_OUTPUT_DIR", "./YOLOX_outputs")

    def get_model(self):
        import torch.nn as nn
        from yolox.models import YOLOX, YOLOPAFPN, YOLOXHead

        def init_yolo(M):
            for m in M.modules():
                if isinstance(m, nn.BatchNorm2d):
                    m.eps = 1e-3
                    m.momentum = 0.03

        if getattr(self, "model", None) is None:
            in_channels = [256, 512, 1024]
            backbone = YOLOPAFPN(self.depth, self.width, in_channels=in_channels, act=self.act, depthwise=self._depthwise)
            head = YOLOXHead(self.num_classes, self.width, in_channels=in_channels, act=self.act, depthwise=self._depthwise)
            self.model = YOLOX(backbone, head)

        self.model.apply(init_yolo)
        self.model.head.initialize_biases(1e-2)
        return self.model
