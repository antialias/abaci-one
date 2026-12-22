#!/usr/bin/env python3
"""
Guard: picture_batches() feeds the trainer the pictures it was given.

It keeps the pictures in one array and shuffles positions, so a large set in
bytes fits in memory. This check compares it, over two epochs, with the plain
tf.data pipeline over 0-1 floats: the same pictures and labels, in the same
order, whether X is bytes or floats, shuffled or not.

Usage (from apps/web):
    python scripts/train-column-classifier/test_batches.py

Exits 1 on failure.
"""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))


def plain_batches(X, heaven, earth, batch_size, shuffle_seed):
    import tensorflow as tf

    ds = tf.data.Dataset.from_tensor_slices((X, {"heaven": heaven, "earth": earth}))
    if shuffle_seed is not None:
        ds = ds.shuffle(len(X), seed=shuffle_seed)
    return ds.batch(batch_size)


def epochs(make, n=2):
    from tensorflow import keras

    keras.utils.set_random_seed(42)
    ds = make()
    return [
        [(x.numpy(), y["heaven"].numpy(), y["earth"].numpy()) for x, y in ds] for _ in range(n)
    ]


def main():
    from train_model import picture_batches

    rng = np.random.default_rng(0)
    n = 333  # not a multiple of the batch size
    X = rng.integers(0, 256, (n, 128, 64, 1), dtype=np.uint8)
    heaven = rng.integers(0, 2, n).astype(np.float32)
    earth = rng.integers(0, 5, n).astype(np.int32)
    unit = X.astype(np.float32) / 255.0

    failures = []
    for seed in (42, None):
        want = epochs(lambda: plain_batches(unit, heaven, earth, 32, seed))
        if seed is not None and np.array_equal(want[0][0][0], want[1][0][0]):
            failures.append("the two shuffled epochs are the same: the check proves nothing")
        for name, pictures in (("bytes", X), ("floats", unit)):
            got = epochs(lambda: picture_batches(pictures, heaven, earth, 32, seed))
            same = [len(e) for e in got] == [len(e) for e in want] and all(
                np.array_equal(a, b) and a.dtype == b.dtype
                for g, w in zip(got, want)
                for gb, wb in zip(g, w)
                for a, b in zip(gb, wb)
            )
            print(f"{name}, {'shuffled' if seed else 'in order'}: {'same' if same else 'DIFFERENT'}")
            if not same:
                failures.append(f"{name} (seed {seed}) differ from the plain pipeline")
    for f in failures:
        print("FAIL:", f)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
