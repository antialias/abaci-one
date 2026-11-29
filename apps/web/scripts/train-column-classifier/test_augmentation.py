#!/usr/bin/env python3
"""
Guard: the training augmentation keeps a 0-to-1 picture a picture.

The recipe once ran RandomBrightness with Keras's default value_range of
0-255 on pictures scaled to 0-1, so every training batch was shifted by up
to +-25 and clipped: nearly all black or all white. Training accuracy sat
below validation for forty epochs. This check fails if that comes back for
brightness, contrast or anything else in create_augmentation_layer().

Usage (from apps/web):
    python scripts/train-column-classifier/test_augmentation.py [--data-dir DIR]

With --data-dir it uses up to 256 real crops; without, a synthetic bead
column. Exits 1 on failure.
"""

import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))


def synthetic_columns(n=64, seed=0):
    """Grey background, dark rod, light beads at random heights."""
    rng = np.random.default_rng(seed)
    out = np.full((n, 128, 64, 1), 0.55, dtype=np.float32)
    out[:, :, 30:34] = 0.2
    out[:, 40:43] = 0.1  # reckoning bar
    for i in range(n):
        for _ in range(5):
            y0 = int(rng.integers(0, 118))
            out[i, y0:y0 + 10, 12:52] = 0.85
    return out + rng.normal(0, 0.02, out.shape).astype(np.float32).clip(-0.05, 0.05)


def real_columns(data_dir, n=256, seed=0):
    import contextlib
    import io

    import train_model

    with contextlib.redirect_stdout(io.StringIO()):
        X, _, _ = train_model.load_dataset(data_dir, use_json=False)
    idx = np.random.default_rng(seed).permutation(len(X))[:n]
    return X[idx]


def check(X):
    import tensorflow as tf

    import train_model

    failures = []
    if X.min() < 0 or X.max() > 1:
        failures.append(f"input is not 0-1 (min {X.min():.3f}, max {X.max():.3f})")

    tf.keras.utils.set_random_seed(0)
    aug = train_model.create_augmentation_layer()
    out = np.concatenate([aug(tf.constant(X[i:i + 32]), training=True).numpy()
                          for i in range(0, len(X), 32)])
    # Unbatched use, on a fresh instance (a Sequential is built by its first call)
    single = train_model.create_augmentation_layer()(tf.constant(X[0]), training=True).numpy()

    lo, hi = float(out.min()), float(out.max())
    if lo < -1e-4 or hi > 1 + 1e-4:
        failures.append(f"augmented values leave 0-1: min {lo:.3f}, max {hi:.3f}")
    if single.shape != X[0].shape:
        failures.append(f"unbatched shape changed: {single.shape} vs {X[0].shape}")

    in_mean = X.reshape(len(X), -1).mean(1)
    out_mean = out.reshape(len(out), -1).mean(1)
    shift = np.abs(out_mean - in_mean)
    if shift.max() > 0.3:
        failures.append(f"mean brightness moved by up to {shift.max():.3f} (limit 0.3)")

    flat = out.reshape(len(out), -1)
    black = (flat <= 0.02).mean(1)
    white = (flat >= 0.98).mean(1)
    std = flat.std(1)
    n_black = int((black > 0.5).sum())
    n_white = int((white > 0.5).sum())
    n_flat = int((std < 0.25 * X.reshape(len(X), -1).std(1)).sum())
    if n_black:
        failures.append(f"{n_black}/{len(out)} pictures more than half black")
    if n_white:
        failures.append(f"{n_white}/{len(out)} pictures more than half blown out")
    if n_flat:
        failures.append(f"{n_flat}/{len(out)} pictures lost three quarters of their contrast")
    if np.allclose(out, X, atol=1e-3):
        failures.append("augmentation changed nothing")

    print(f"{len(X)} pictures: input mean {in_mean.mean():.3f}, augmented mean {out_mean.mean():.3f}, "
          f"range {lo:.3f}..{hi:.3f}, max mean shift {shift.max():.3f}, "
          f"half-black {n_black}, half-white {n_white}")
    return failures


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=None)
    args = ap.parse_args()
    X = real_columns(args.data_dir) if args.data_dir else synthetic_columns()
    X = np.clip(X, 0, 1).astype(np.float32)
    failures = check(X)
    if failures:
        for f in failures:
            print(f"FAIL: {f}")
        sys.exit(1)
    print("PASS: augmentation keeps 0-1 pictures in range and recognisable")


if __name__ == "__main__":
    main()
