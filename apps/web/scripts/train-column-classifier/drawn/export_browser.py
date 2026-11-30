#!/usr/bin/env python3
"""Step 8: export a reader for the browser, and write the file check-browser-path.ts compares against.

Exports with the repo trainer's export_to_tfjs into OUT (model.json and its
weights, plus a copy of the .keras), the same layout a training run leaves in
data/vision-training/models/column-classifier/<id>/, which
scripts/publish-vision-model.sh publishes. The comparison file, with the
Keras digit and confidence for every real column picture, goes in
OUT/heldout/keras-compare.json: it names real pictures, and only plain
.json/.bin files directly in a model folder are served or published.

usage (from apps/web):
  python scripts/train-column-classifier/drawn/export_browser.py \
      data/vision-training/drawn/models/gated-s42/column-classifier.keras --id drawn-gated-s42
  npx tsx scripts/train-column-classifier/check-browser-path.ts \
      --model-dir data/vision-training/models/column-classifier/drawn-gated-s42 \
      --data-dir data/vision-training/collected \
      --compare data/vision-training/models/column-classifier/drawn-gated-s42/heldout/keras-compare.json
"""

import argparse
import contextlib
import io
import json
import shutil
from pathlib import Path

import numpy as np

import common


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("model", help=".keras file")
    where = ap.add_mutually_exclusive_group(required=True)
    where.add_argument("--id", help="model id: exports to data/vision-training/models/column-classifier/<id>")
    where.add_argument("--out", help="export folder")
    ap.add_argument("--data-dir", default=str(common.REAL_COLUMNS_DIR),
                    help="real column pictures for the comparison file (default: data/vision-training/collected)")
    ap.add_argument("--threads", type=int, default=3, help="TensorFlow intra-op threads (default 3)")
    return ap.parse_args()


def main():
    args = parse_args()
    out = Path(args.out) if args.out else common.MODELS_DIR / args.id
    tf = common.setup_tensorflow(args.threads)
    T = common.trainer()

    model = tf.keras.models.load_model(args.model, compile=False)
    out.mkdir(parents=True, exist_ok=True)
    keras_copy = out / "column-classifier.keras"
    if Path(args.model).resolve() != keras_copy.resolve():
        shutil.copyfile(args.model, keras_copy)
    with contextlib.redirect_stdout(io.StringIO()):
        T.export_to_tfjs(model, str(keras_copy), str(out), use_json=False)
    if not (out / "model.json").exists():
        raise SystemExit(f"export failed: no model.json in {out}")
    print(f"exported to {out}: {sorted(p.name for p in out.iterdir() if p.is_file())}")

    X, y, names = common.load_real_columns(args.data_dir)
    heaven, earth = model.predict(X, batch_size=256, verbose=0)
    digit, conf = common.read_heads(heaven, earth)
    compare = out / "heldout" / "keras-compare.json"
    compare.parent.mkdir(exist_ok=True)
    compare.write_text(json.dumps({
        "names": [f"{int(d)}/{n}" for d, n in zip(y, names)],
        "labels": [int(v) for v in y],
        "keras_predictions": [int(v) for v in digit],
        "keras_confidence": [round(float(v), 4) for v in conf],
    }))
    print(f"comparison file {compare}: {len(y)} real column pictures, Keras digit accuracy "
          f"{100 * float((digit == y).mean()):.2f} %")


if __name__ == "__main__":
    main()
