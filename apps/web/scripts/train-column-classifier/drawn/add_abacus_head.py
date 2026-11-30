#!/usr/bin/env python3
"""Step 6: add the "is this an abacus column?" answer to a trained base reader.

The base reader is frozen and kept exactly as it is. A small separate head
(Dense 64, dropout, sigmoid) learns, on the base reader's Flatten features,
to tell drawn abacus columns (cut.py) from not-abacus pictures
(make_negatives.py). Its answer g is folded into the two outputs:

    heaven' = 0.5 + (heaven - 0.5) * g^2
    earth'  = earth * g^2 + (1 - g^2) / 5

so the saved model still has the same two outputs (heaven sigmoid, earth
softmax over 5) and the app needs no change: when g is near 1 the reading is
the base reader's, when g is near 0 heaven goes to 0.5 and earth spreads
evenly, so the browser's confidence goes to 0 and the reading counts as unsure.

Why a separate head on a frozen reader: teaching the reader itself to answer
"unsure" on not-abacus pictures (heaven 0.5, earth spread evenly as targets)
cost it digits: 92.6 to 94.9 % right on the real pictures against 98.5 % for
the same reader without. Freezing it keeps the digit the same on 99.9 % of
real pictures and only adds the "unsure".
Why g squared: the browser's confidence is a square root of a product of the
two pulled outputs. For a reading the base reader is sure of, an undecided
head (g = 0.5) gives confidence 0.32 with g^2, under the 0.5 floor; with g
alone it would give 0.55 and the reading would be accepted.

No real picture is used. Writes OUT/column-classifier.keras and OUT/recipe.json.

usage (from apps/web, under nice):
  nice -n 19 python scripts/train-column-classifier/drawn/add_abacus_head.py \
      data/vision-training/drawn/models/base-s42/column-classifier.keras \
      data/vision-training/drawn/abacus-cols.npz data/vision-training/drawn/not-abacus-cols.npz \
      --out data/vision-training/drawn/models/gated-s42
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np

import common


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("base", help="the base reader (.keras) from train_base.py")
    ap.add_argument("abacus", help="drawn abacus column pictures (.npz from cut.py); all are used")
    ap.add_argument("not_abacus", help="not-abacus column pictures (.npz from make_negatives.py)")
    ap.add_argument("--out", default=None, help="model folder (default: data/vision-training/drawn/models/gated-s<seed>)")
    ap.add_argument("--force", action="store_true", help="replace an existing output folder")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--threads", type=int, default=3, help="TensorFlow intra-op threads (default 3)")
    return ap.parse_args()


def build_head(base, layers):
    """The abacus-column answer on the frozen reader's Flatten output."""
    flat = [layer for layer in base.layers if isinstance(layer, layers.Flatten)][0].output
    g = layers.Dense(64, activation="relu", name="abacus_dense")(flat)
    g = layers.Dropout(0.3, name="abacus_drop")(g)
    return layers.Dense(1, activation="sigmoid", name="abacus")(g)


def fold_into_outputs(base, g, keras, layers):
    """One model with the base reader's two outputs, pulled toward unsure by g^2."""
    heaven, earth = base.outputs
    g2 = layers.Multiply(name="abacus_sq")([g, g])
    centred = layers.Rescaling(1.0, offset=-0.5, name="heaven_centre")(heaven)
    heaven_out = layers.Rescaling(1.0, offset=0.5, name="heaven_out")(
        layers.Multiply(name="heaven_gated")([centred, g2]))
    spread = layers.Rescaling(-0.2, offset=0.2, name="earth_spread")(g2)  # (1 - g^2) / 5
    earth_out = layers.Add(name="earth_out")([layers.Multiply(name="earth_gated")([earth, g2]), spread])
    return keras.Model(base.input, [heaven_out, earth_out])


def main():
    args = parse_args()
    out = Path(args.out) if args.out else common.WORK_DIR / "models" / f"gated-s{args.seed}"
    common.refuse_existing(out, args.force)
    tf = common.setup_tensorflow(args.threads)
    from tensorflow import keras
    from tensorflow.keras import layers

    T = common.trainer()
    rng = np.random.default_rng(args.seed)
    keras.utils.set_random_seed(args.seed)

    pos = np.load(args.abacus)
    neg = np.load(args.not_abacus)
    pos_train, pos_val = common.split_by_picture(pos["pic"], rng)
    neg_train, neg_val = common.split_by_picture(neg["pic"], rng)

    def part(pos_mask, neg_mask):
        X = np.concatenate([pos["X"][pos_mask], neg["X"][neg_mask]]).astype(np.float32)[..., None] / 255.0
        g = np.concatenate([np.ones(int(pos_mask.sum()), np.float32), np.zeros(int(neg_mask.sum()), np.float32)])
        return X, g

    X_train, g_train = part(pos_train, neg_train)
    X_val, g_val = part(pos_val, neg_val)

    base = keras.models.load_model(args.base, compile=False)
    base.trainable = False
    g = build_head(base, layers)
    head = keras.Model(base.input, g)
    head.compile(optimizer=keras.optimizers.Adam(1e-3), loss="binary_crossentropy", metrics=["accuracy"])

    # Same augmentation as the reader's training; classes weighted to count equally.
    augment = T.create_augmentation_layer(None)
    class_weight = len(g_train) / (2 * np.array([(g_train == 0).sum(), (g_train == 1).sum()]))
    weights = class_weight[g_train.astype(int)].astype(np.float32)
    train_ds = (tf.data.Dataset.from_tensor_slices((X_train, g_train, weights))
                .shuffle(len(X_train), seed=args.seed).batch(64)
                .map(lambda x, t, w: (augment(x, training=True), t, w), num_parallel_calls=2)
                .prefetch(2))
    val_ds = tf.data.Dataset.from_tensor_slices((X_val, g_val)).batch(128).prefetch(2)
    pool = tf.data.Options()
    pool.threading.private_threadpool_size = args.threads  # this script builds its own pipeline, so cap it too
    train_ds, val_ds = train_ds.with_options(pool), val_ds.with_options(pool)

    t0 = time.time()
    history = head.fit(train_ds, validation_data=val_ds, epochs=args.epochs, verbose=0, callbacks=[
        keras.callbacks.EarlyStopping(monitor="val_loss", patience=6, restore_best_weights=True),
        keras.callbacks.ReduceLROnPlateau(monitor="val_loss", factor=0.5, patience=3, min_lr=1e-6),
    ])
    seconds = time.time() - t0

    model = fold_into_outputs(base, g, keras, layers)
    out.mkdir(parents=True, exist_ok=True)
    model.save(out / "column-classifier.keras")

    gv = head.predict(X_val, batch_size=256, verbose=0).reshape(-1)
    abacus_called = float((gv[g_val == 1] >= 0.5).mean())
    not_abacus_called = float((gv[g_val == 0] >= 0.5).mean())
    epochs = len(history.history["loss"])
    (out / "recipe.json").write_text(json.dumps({
        "step": "add_abacus_head",
        "base": str(args.base),
        "abacus": str(args.abacus),
        "not_abacus": str(args.not_abacus),
        "seed": args.seed,
        "train_abacus": int((g_train == 1).sum()),
        "train_not_abacus": int((g_train == 0).sum()),
        "epochs_trained": epochs,
        "seconds": round(seconds),
        "drawn_validation": {"abacus_called_abacus": abacus_called, "not_abacus_called_abacus": not_abacus_called},
        "tensorflow": tf.__version__,
    }, indent=2))
    print(f"abacus-column head: {int((g_train == 1).sum())} drawn abacus columns + "
          f"{int((g_train == 0).sum())} not-abacus, {epochs} epochs, {seconds:.0f} s -> {out / 'column-classifier.keras'}")
    print(f"  drawn validation: abacus columns called abacus (>= 0.5) {100 * abacus_called:.1f} %; "
          f"not-abacus called abacus {100 * not_abacus_called:.1f} %")


if __name__ == "__main__":
    main()
