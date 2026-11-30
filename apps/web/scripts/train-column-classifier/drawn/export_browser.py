#!/usr/bin/env python3
"""Step 8: export a reader for the browser, and write the file check-browser-path.ts compares against.

Exports with the repo trainer's export_to_tfjs into OUT (model.json and its
weights, plus a copy of the .keras), the same layout a training run leaves in
data/vision-training/models/column-classifier/<id>/, which
scripts/publish-vision-model.sh publishes. An existing folder is refused
unless --force: a published id must never change, and training is not
repeatable, so a second export under the same id would be a different reader.

The comparison file OUT/heldout/keras-compare.json holds the Keras digit and
confidence for every real column picture. With --not-abacus it also holds a
sample of not-abacus pictures (written as PNGs under OUT/heldout/not-abacus/),
because the abacus-column head never changes a digit: only the confidence on
pictures that are not an abacus shows whether the browser export kept it.
heldout/ names real pictures and is never served or published (only plain
.json/.bin files directly in a model folder are).

usage (from apps/web):
  python scripts/train-column-classifier/drawn/export_browser.py \
      data/vision-training/drawn/models/gated-s42/column-classifier.keras --id drawn-gate-cnn-YYYYMMDD \
      --not-abacus data/vision-training/drawn/not-abacus-cols.npz
  M=data/vision-training/models/column-classifier/drawn-gate-cnn-YYYYMMDD
  npx tsx scripts/train-column-classifier/check-browser-path.ts --model-dir $M \
      --data-dir data/vision-training/collected --compare $M/heldout/keras-compare.json
"""

import argparse
import contextlib
import io
import json
import re
import shutil
from pathlib import Path

import numpy as np

import common

# The id rule scripts/publish-vision-model.sh enforces.
ID_RULE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("model", help=".keras file")
    where = ap.add_mutually_exclusive_group(required=True)
    where.add_argument("--id", help="model id: exports to data/vision-training/models/column-classifier/<id>")
    where.add_argument("--out", help="export folder")
    ap.add_argument("--force", action="store_true", help="replace an existing export folder")
    ap.add_argument("--data-dir", default=str(common.REAL_COLUMNS_DIR),
                    help="real column pictures for the comparison file (default: data/vision-training/collected)")
    ap.add_argument("--not-abacus", default=None,
                    help="not-abacus column pictures (.npz from make_negatives.py) to sample into the comparison")
    ap.add_argument("--not-abacus-count", type=int, default=400, help="how many to sample (default 400)")
    ap.add_argument("--seed", type=int, default=0, help="seed for that sample (default 0)")
    ap.add_argument("--threads", type=int, default=3, help="TensorFlow intra-op threads (default 3)")
    return ap.parse_args()


def main():
    args = parse_args()
    if args.id is not None and not ID_RULE.match(args.id):
        raise SystemExit(f"--id {args.id!r} is not a publishable id (letters, digits, _ and -, up to 128, "
                         "starting with a letter or digit)")
    out = Path(args.out) if args.out else common.MODELS_DIR / args.id
    if out.exists() and any(out.iterdir()):
        if not args.force:
            raise SystemExit(f"{out} already exists. A published id must never change; choose a new id "
                             "(or --force to replace a folder that was never published)")
        shutil.rmtree(out)
    tf = common.setup_tensorflow(args.threads)
    T = common.trainer()

    model = tf.keras.models.load_model(args.model, compile=False)
    out.mkdir(parents=True, exist_ok=True)
    keras_copy = out / "column-classifier.keras"
    shutil.copyfile(args.model, keras_copy)
    with contextlib.redirect_stdout(io.StringIO()):
        T.export_to_tfjs(model, str(keras_copy), str(out), use_json=False)
    if not (out / "model.json").exists():
        raise SystemExit(f"export failed: no model.json in {out}")
    print(f"exported to {out}: {sorted(p.name for p in out.iterdir() if p.is_file())}")

    X, y, names = common.load_real_columns(args.data_dir)
    heaven, earth = model.predict(X, batch_size=256, verbose=0)
    digit, conf = common.read_heads(heaven, earth)
    compare = {
        "names": [f"{int(d)}/{n}" for d, n in zip(y, names)],
        "labels": [int(v) for v in y],
        "keras_predictions": [int(v) for v in digit],
        "keras_confidence": [float(v) for v in conf],
    }
    heldout = out / "heldout"
    heldout.mkdir(exist_ok=True)

    if args.not_abacus:
        import cv2

        neg = np.load(args.not_abacus)["X"]
        pick = np.sort(np.random.default_rng(args.seed).choice(len(neg), min(args.not_abacus_count, len(neg)),
                                                               replace=False))
        folder = heldout / "not-abacus"
        folder.mkdir(exist_ok=True)
        files = []
        for i in pick:
            name = f"not-abacus/{int(i):05d}.png"
            cv2.imwrite(str(heldout / name), neg[i])  # grey 64x128, the same pixels Keras reads below
            files.append(name)
        nh, ne = model.predict(neg[pick].astype(np.float32)[..., None] / 255.0, batch_size=256, verbose=0)
        ndigit, nconf = common.read_heads(nh, ne)
        compare["extra"] = {
            "description": "not-abacus pictures",
            "names": files,
            "keras_predictions": [int(v) for v in ndigit],
            "keras_confidence": [float(v) for v in nconf],
        }
        print(f"not-abacus sample: {len(files)} pictures, Keras accepts {int((nconf >= 0.5).sum())} at 0.5")

    path = heldout / "keras-compare.json"
    path.write_text(json.dumps(compare))
    print(f"comparison file {path}: {len(y)} real column pictures, Keras digit accuracy "
          f"{100 * float((digit == y).mean()):.2f} %")


if __name__ == "__main__":
    main()
