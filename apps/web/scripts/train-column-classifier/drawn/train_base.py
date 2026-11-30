#!/usr/bin/env python3
"""Step 5: train the base reader on drawn column pictures only.

Uses the repo trainer's own model, augmentation and settings
(train_model.train_model: cnn, augmentation fixed, batch 32, early stopping on
validation loss). No real picture is read: validation is one drawing in eight,
held out whole (all its columns and cuts).

8,000 drawn column pictures (1,000 drawings, two cuts each) were enough; all
16,800 did not read real pictures better.

Writes OUT/column-classifier.keras and OUT/recipe.json.

usage (from apps/web, under nice):
  nice -n 19 python scripts/train-column-classifier/drawn/train_base.py \
      data/vision-training/drawn/abacus-cols.npz --out data/vision-training/drawn/models/base-s42
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np

import common


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("columns", help="drawn column pictures, the .npz cut.py wrote")
    ap.add_argument("--out", default=None, help="model folder (default: data/vision-training/drawn/models/base-s<seed>)")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--max", type=int, default=8000,
                    help="use about this many column pictures, whole drawings at a time (0 = all; default 8000)")
    ap.add_argument("--epochs", type=int, default=50)
    ap.add_argument("--threads", type=int, default=3, help="TensorFlow intra-op threads (default 3)")
    return ap.parse_args()


def main():
    args = parse_args()
    out = Path(args.out) if args.out else common.WORK_DIR / "models" / f"base-s{args.seed}"
    tf = common.setup_tensorflow(args.threads)
    T = common.trainer()

    data = np.load(args.columns)
    pic = data["pic"]
    pics = np.unique(pic)
    rng = np.random.default_rng(args.seed)
    rng.shuffle(pics)
    if args.max:
        # Whole drawings, so the count lands near --max (8 column pictures per drawing at two cuts).
        pics = pics[: max(1, int(len(pics) * args.max / len(pic)))]
    val_pics = set(pics[: len(pics) // 8].tolist())
    train_pics = set(pics[len(pics) // 8:].tolist())
    train = np.array([p in train_pics for p in pic])
    val = np.array([p in val_pics for p in pic])

    def part(mask):
        return (data["X"][mask].astype(np.float32) / 255.0)[..., None], data["y"][mask].astype(np.int64)

    (X_train, y_train), (X_val, y_val) = part(train), part(val)
    t0 = time.time()
    model, history = T.train_model(
        X_train, y_train, X_val, y_val,
        epochs=args.epochs, batch_size=32, use_augmentation=True, use_json=False,
        arch="cnn", seed=args.seed, quiet=True, augmentation_params=None,
    )
    seconds = time.time() - t0

    out.mkdir(parents=True, exist_ok=True)
    model.save(out / "column-classifier.keras")
    epochs = len(history.history["loss"])
    (out / "recipe.json").write_text(json.dumps({
        "step": "train_base",
        "columns": str(args.columns),
        "seed": args.seed,
        "max": args.max,
        "train_columns": int(train.sum()),
        "val_columns": int(val.sum()),
        "epochs_trained": epochs,
        "seconds": round(seconds),
        "tensorflow": tf.__version__,
    }, indent=2))
    print(f"base reader: drawn train {int(train.sum())}, validation {int(val.sum())}, "
          f"{epochs} epochs, {seconds:.0f} s -> {out / 'column-classifier.keras'}")


if __name__ == "__main__":
    main()
