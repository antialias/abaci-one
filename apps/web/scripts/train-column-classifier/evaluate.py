#!/usr/bin/env python3
"""
Grouped held-out report for the column classifier recipe.

Runs k-fold cross-validation over capture bursts (never over single
pictures: one burst is many near-identical frames), trains the recipe in
train_model.py on each training side, and prints what the model reads on the
bursts it never saw:

  - digit, heaven and earth accuracy per column, per source (wizard, practice)
  - per-digit accuracy and the worst confusion pairs
  - whole-number accuracy (frames whose every column was held out)
  - how often a misread lasts three consecutive frames of a burst
  - the 3-nearest-neighbour floor on the same folds (16x32 raw pixels),
    which any trained model must clear

Early stopping inside each fold uses a burst split of that fold's training
side, so the held-out fold never steers training.

Usage (from apps/web):
    python scripts/train-column-classifier/evaluate.py --data-dir ./data/vision-training/collected
    python scripts/train-column-classifier/evaluate.py --data-dir DIR --arch cnn,transfer --augmentation fixed,none

With --model-dir it trains nothing: it loads a model folder train_model.py
wrote, rebuilds that run's held-out bursts (same --seed and
--validation-split), prints the same report for them, and with --json-out
writes the crops and Keras's readings for check-browser-path.ts.
"""

import argparse
import importlib.util
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
HERE = Path(__file__).resolve().parent

_trainer = None
_data = None


def load_trainer(path):
    global _trainer
    if _trainer is None:
        spec = importlib.util.spec_from_file_location("cc_trainer", path)
        mod = importlib.util.module_from_spec(spec)
        sys.path.insert(0, str(Path(path).parent))
        spec.loader.exec_module(mod)
        _trainer = mod
    return _trainer


def load_data(trainer, data_dir):
    global _data
    if _data is None:
        import io
        import contextlib

        with contextlib.redirect_stdout(io.StringIO()):
            X, y, names = trainer.load_dataset(data_dir, use_json=False)
        _data = (X, y, names)
    return _data


def knn_floor(X, y, folds, k=3):
    """3-NN on 16x32 per-picture standardised pixels, out-of-fold predictions."""
    from PIL import Image

    feats = []
    for img in X[..., 0]:
        im = Image.fromarray(np.round(img * 255).astype(np.uint8)).resize((16, 32), Image.BILINEAR)
        a = np.asarray(im, dtype=np.float32) / 255.0
        a = (a - a.mean()) / (a.std() + 1e-6)
        feats.append(a.ravel())
    F = np.array(feats, dtype=np.float64)
    pred = np.zeros(len(y), dtype=int)
    for tr, te in folds:
        d = (F[te] ** 2).sum(1)[:, None] + (F[tr] ** 2).sum(1)[None, :] - 2 * F[te] @ F[tr].T
        idx = np.argsort(d, axis=1)[:, :k]
        pred[te] = [np.bincount(v, minlength=10).argmax() for v in y[tr][idx]]
    return pred


def run_fold(job):
    """Train one (config, fold) in a worker process; returns held-out predictions."""
    import warnings

    import tensorflow as tf

    warnings.filterwarnings("ignore")
    tf.get_logger().setLevel("ERROR")
    tf.autograph.set_verbosity(0)
    tf.config.threading.set_intra_op_parallelism_threads(job["threads"])
    tf.config.threading.set_inter_op_parallelism_threads(2)
    trainer = load_trainer(job["trainer"])
    X, y, names = load_data(trainer, job["data_dir"])
    groups = trainer.burst_groups(names)
    tr = np.array(job["train_idx"])
    te = np.array(job["test_idx"])

    inner_tr, inner_val = trainer.grouped_split(y[tr], groups[tr], 0.2, seed=job["seed"])
    t0 = time.time()
    model, history = trainer.train_model(
        X[tr][inner_tr], y[tr][inner_tr], X[tr][inner_val], y[tr][inner_val],
        epochs=job["epochs"], batch_size=job["batch_size"],
        use_augmentation=job["augmentation"] != "none",
        use_json=False, arch=job["arch"], seed=job["seed"], quiet=True,
    )
    pred, _, _ = trainer.predict_digits(model, X[te])
    return {
        "config": job["config"],
        "fold": job["fold"],
        "test_idx": te.tolist(),
        "pred": pred.tolist(),
        "epochs_trained": len(history.history.get("loss", [])),
        "seconds": time.time() - t0,
        "parameters": int(model.count_params()),
    }


def fmt(x):
    return "  -  " if x is None else f"{100 * x:5.1f}"


def print_detail(name, rep):
    print(f"\n=== {name} ===")
    print(f"per column: digit {fmt(rep['digit_accuracy'])}  heaven {fmt(rep['heaven_accuracy'])}  "
          f"earth {fmt(rep['earth_accuracy'])}  (n={rep['n']})")
    for s, r in rep.get("per_source", {}).items():
        print(f"  {s:9s} digit {fmt(r['digit_accuracy'])}  heaven {fmt(r['heaven_accuracy'])}  "
              f"earth {fmt(r['earth_accuracy'])}  (n={r['n']})")
    print("per digit: " + "  ".join(f"{d}:{fmt(a).strip()}" for d, a in rep["per_digit_accuracy"].items()))
    print("worst pairs (true->read: count): " + ", ".join(
        f"{p['true']}->{p['pred']}: {p['count']}" for p in rep["worst_pairs"][:6]))
    for s, r in rep.get("per_number", {}).items():
        print(f"whole numbers, {s}: {fmt(r['number_accuracy'])} of {r['frames']} frames")
    cf = rep.get("consecutive_frames")
    if cf and cf["windows"]:
        print(f"{cf['window']} frames in a row (within a burst, {cf['windows']} windows): single-frame error "
              f"{fmt(cf['single_frame_error_rate'])}, misread surviving all {cf['window']} "
              f"{fmt(cf['surviving_misread_rate'])} ({cf['surviving_misreads']} windows)")


def evaluate_model_dir(args, trainer, X, y, names, groups):
    import tensorflow as tf

    tf.get_logger().setLevel("ERROR")
    model = tf.keras.models.load_model(str(Path(args.model_dir) / "column-classifier.keras"))
    train_idx, val_idx = trainer.grouped_split(y, groups, args.validation_split, seed=args.seed)
    pred, _, _ = trainer.predict_digits(model, X[val_idx])
    rep = trainer.evaluate_predictions(y[val_idx], pred, names[val_idx])
    print(f"{args.model_dir}: {len(val_idx)} held-out crops from "
          f"{len(set(groups[val_idx]))} of {len(set(groups))} bursts (seed {args.seed})")
    print_detail("Keras on held-out bursts", rep)
    if args.json_out:
        out = {
            "model_dir": args.model_dir,
            "names": [f"{int(d)}/{n}" for d, n in zip(y[val_idx], names[val_idx])],
            "labels": [int(d) for d in y[val_idx]],
            "keras_predictions": [int(p) for p in pred],
            "report": rep,
        }
        Path(args.json_out).write_text(json.dumps(out))
        print(f"\nwrote {args.json_out}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", required=True)
    ap.add_argument("--arch", default="cnn", help="comma list of architectures (cnn, cnn-large, transfer)")
    ap.add_argument("--augmentation", default="fixed", help="comma list: fixed, none")
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--epochs", type=int, default=50)
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--jobs", type=int, default=max(1, min(5, (os.cpu_count() or 4) // 3)))
    ap.add_argument("--trainer", default=str(HERE / "train_model.py"),
                    help="trainer module to evaluate (default: the sibling train_model.py)")
    ap.add_argument("--json-out", default=None, help="write the full report and predictions here")
    ap.add_argument("--model-dir", default=None,
                    help="evaluate a trained model folder on its own held-out bursts instead of cross-validating")
    ap.add_argument("--validation-split", type=float, default=0.2,
                    help="with --model-dir: the split the model was trained with")
    args = ap.parse_args()

    trainer = load_trainer(args.trainer)
    X, y, names = load_data(trainer, args.data_dir)
    groups = trainer.burst_groups(names)
    sources = trainer.crop_sources(names)

    if args.model_dir:
        evaluate_model_dir(args, trainer, X, y, names, groups)
        return
    folds = trainer.grouped_folds(y, groups, args.folds, seed=args.seed)
    print(f"{len(y)} crops, {len(set(groups))} bursts "
          f"(wizard {int((sources == 'wizard').sum())}, practice {int((sources == 'practice').sum())}), "
          f"{len(folds)} folds by burst, seed {args.seed}")

    reports = {}
    knn = knn_floor(X, y, folds)
    reports["3-NN floor"] = trainer.evaluate_predictions(y, knn, names)

    configs = [(a, g) for a in args.arch.split(",") for g in args.augmentation.split(",")]
    threads = max(1, (os.cpu_count() or 4) // max(1, args.jobs))
    jobs = []
    for arch, aug in configs:
        for f, (tr, te) in enumerate(folds):
            jobs.append({
                "config": f"{arch} / aug {aug}", "arch": arch, "augmentation": aug, "fold": f,
                "train_idx": tr.tolist(), "test_idx": te.tolist(), "seed": args.seed,
                "epochs": args.epochs, "batch_size": args.batch_size,
                "data_dir": args.data_dir, "trainer": args.trainer, "threads": threads,
            })

    results = {}
    meta = {}
    t0 = time.time()
    if args.jobs > 1:
        import multiprocessing as mp
        from concurrent.futures import ProcessPoolExecutor

        with ProcessPoolExecutor(max_workers=args.jobs, mp_context=mp.get_context("spawn")) as ex:
            outs = list(ex.map(run_fold, jobs))
    else:
        outs = [run_fold(j) for j in jobs]
    for o in outs:
        pred = results.setdefault(o["config"], np.full(len(y), -1))
        pred[np.array(o["test_idx"])] = o["pred"]
        m = meta.setdefault(o["config"], {"epochs": [], "seconds": [], "parameters": o["parameters"]})
        m["epochs"].append(o["epochs_trained"])
        m["seconds"].append(round(o["seconds"], 1))
    for cfg, pred in results.items():
        reports[cfg] = trainer.evaluate_predictions(y, pred, names)
        reports[cfg]["training"] = meta[cfg]
    print(f"trained {len(jobs)} folds in {time.time() - t0:.0f}s")

    print(f"\n{'recipe':26s} {'digit':>6s} {'heaven':>6s} {'earth':>6s} {'wizard':>6s} {'practc':>6s} {'params':>8s} {'epochs':>7s}")
    for name, rep in reports.items():
        ps = rep.get("per_source", {})
        tr = rep.get("training")
        print(f"{name:26s} {fmt(rep['digit_accuracy']):>6s} {fmt(rep['heaven_accuracy']):>6s} "
              f"{fmt(rep['earth_accuracy']):>6s} {fmt(ps.get('wizard', {}).get('digit_accuracy')):>6s} "
              f"{fmt(ps.get('practice', {}).get('digit_accuracy')):>6s} "
              f"{(tr['parameters'] if tr else ''):>8} {(round(float(np.mean(tr['epochs'])), 1) if tr else ''):>7}")
    for name, rep in reports.items():
        print_detail(name, rep)

    if args.json_out:
        out = {"args": vars(args), "reports": reports,
               "predictions": {k: v.tolist() for k, v in results.items()},
               "knn_predictions": knn.tolist(), "labels": y.tolist(), "names": names.tolist()}
        Path(args.json_out).write_text(json.dumps(out))
        print(f"\nwrote {args.json_out}")


if __name__ == "__main__":
    main()
