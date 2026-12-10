"""Megvii YOLOX-Nano experiment definition for CivicTrust RDD2022 (2 classes: road_crack, pothole).

Trained exclusively on RDD2022 train split; tuned on RDD2022 val split.
Held-out Dhaka photos are NEVER included here.
"""

from __future__ import annotations

import os
from yolox.exp import Exp as BaseExp


class Exp(BaseExp):
    def __init__(self) -> None:
        super().__init__()
        # YOLOX-Nano scaling (Apache-2.0 Megvii-BaseDetection/YOLOX)
        self.depth = 0.33
        self.width = 0.25
        self.input_size = (416, 416)
        self.test_size = (416, 416)
        self.random_size = (10, 20)
        self.mosaic_scale = (0.5, 1.5)
        self.enable_mixup = False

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
        self.warmup_epochs = 5
        self.no_aug_epochs = 10
        self.eval_interval = 5
        # Low cut-off for mAP during training evaluation; the runtime cut-off is set at export (0.20).
        self.test_conf = 0.01
        self.nmsthre = 0.45
        self.exp_name = "yolox_rdd2022_exp"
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
            backbone = YOLOPAFPN(self.depth, self.width, in_channels=in_channels, act=self.act, depthwise=True)
            head = YOLOXHead(self.num_classes, self.width, in_channels=in_channels, act=self.act, depthwise=True)
            self.model = YOLOX(backbone, head)

        self.model.apply(init_yolo)
        self.model.head.initialize_biases(1e-2)
        return self.model
