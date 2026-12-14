"""Kaggle session wrapper for the unchanged 40-epoch YOLOX-S experiment."""
import faulthandler, os, sys, time, json
from pathlib import Path
import torch
from loguru import logger
from yolox.utils import configure_module
from yolox.exp import get_exp
from yolox.core import Trainer
import yolox.core.trainer as trainer_module
from pycocotools.cocoeval import COCOeval
import yolox.layers
from train import make_parser

yolox.layers.COCOeval_opt = COCOeval
def setup_logger(directory, **kwargs):
    logger.remove()
    logger.add(sys.stderr, format="{time:HH:mm:ss} | {message}", filter=lambda r: len(r["message"]) < 1800)
    logger.add(Path(directory)/"train_log.txt", rotation="12 MB", retention=2)
trainer_module.setup_logger = setup_logger
trainer_module.get_model_info = lambda model, size: f"{sum(p.numel() for p in model.parameters())} parameters"

class SessionTrainer(Trainer):
    def before_train(self):
        super().before_train()
        if self.args.resume:
            ckpt = torch.load(self.args.ckpt, map_location="cpu", weights_only=True)
            if "ema" in ckpt:
                self.ema_model.ema.load_state_dict(ckpt["ema"])
                self.ema_model.updates = ckpt["ema_updates"]
            if "scaler" in ckpt:
                self.scaler.load_state_dict(ckpt["scaler"])
            print("Resumed", self.start_epoch, "epochs with model, optimizer, EMA and scaler", flush=True)

    def save_ckpt(self, ckpt_name, update_best_ckpt=False, ap=None):
        self.best_ap = float(self.best_ap)
        super().save_ckpt(ckpt_name, update_best_ckpt, None if ap is None else float(ap))

    def after_iter(self):
        super().after_iter()
        if self.iter % 50 == 0:
            faulthandler.dump_traceback_later(1200, exit=True)
            print(f"Progress: epoch {self.epoch+1}/{self.max_epoch}, batch {self.iter+1}/{self.max_iter}", flush=True)

    def train_in_epoch(self):
        durations = []
        for self.epoch in range(self.start_epoch, self.max_epoch):
            begin = time.monotonic()
            self.before_epoch()
            self.train_in_iter()
            self.after_epoch()
            target = Path(self.file_name)/"resume_ckpt.pth"
            tmp = target.with_suffix(".tmp")
            torch.save({
                "start_epoch": self.epoch + 1,
                "model": self.model.state_dict(),
                "optimizer": self.optimizer.state_dict(),
                "best_ap": float(self.best_ap),
                "scaler": self.scaler.state_dict(),
                "ema": self.ema_model.ema.state_dict(),
                "ema_updates": self.ema_model.updates,
            }, tmp)
            tmp.replace(target)
            elapsed = time.monotonic() - begin
            durations.append(elapsed)
            status = {"state":"training", "completed_epochs":self.epoch+1, "target_epochs":self.max_epoch,
                      "best_val_ap50_95":float(self.best_ap), "last_epoch_seconds":round(elapsed,2),
                      "estimated_remaining_hours":round((self.max_epoch-self.epoch-1)*sum(durations)/len(durations)/3600,2)}
            Path(self.exp.output_dir,"status.json").write_text(json.dumps(status,indent=2))
            print("CHECKPOINT",status,flush=True)
            if time.monotonic()+1.4*max(durations[-5:]) >= float(os.environ["TRAIN_UNTIL"]):
                print("Session limit approaching. Checkpoint retained for the next session.", flush=True)
                break

if __name__ == "__main__":
    faulthandler.dump_traceback_later(1200, exit=True)
    configure_module()
    args = make_parser().parse_args()
    exp = get_exp(args.exp_file,None)
    args.experiment_name = exp.exp_name
    exp.print_interval = 100
    exp.data_num_workers = int(os.environ.get("CT_WORKERS","2"))
    exp.save_history_ckpt = False
    exp.seed = 73
    print("Loading trainer",torch.__version__,torch.cuda.get_device_name(0),flush=True)
    SessionTrainer(exp,args).train()
    faulthandler.cancel_dump_traceback_later()
