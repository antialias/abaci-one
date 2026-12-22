#!/usr/bin/env python3
"""
Train a CNN classifier for abacus column digit recognition.

This script:
1. Loads training images from collected real-world data
2. Trains a lightweight CNN (target: <2MB when quantized)
3. Exports to TensorFlow.js format

Usage:
    python scripts/train-column-classifier/train_model.py [options]

Options:
    --data-dir DIR      Training data directory (default: ./data/vision-training/collected)
    --output-dir DIR    Output directory for model (default: ./data/vision-training/models/column-classifier/local-<date>-<time>,
                        a fresh id per run: a published id never changes)
    --epochs N          Number of training epochs (default: 50)
    --batch-size N      Batch size (default: 32)
    --validation-split  Validation split ratio (default: 0.2)
    --no-augmentation   Disable runtime augmentation
    --json-progress     Output JSON progress for streaming to web UI
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

import numpy as np


def emit_progress(event_type: str, data: dict, use_json: bool = False):
    """Emit a progress event, either as text or JSON."""
    if use_json:
        print(json.dumps({"event": event_type, **data}), flush=True)
    else:
        if event_type == "status":
            print(data.get("message", ""))
        elif event_type == "epoch":
            print(
                f"Epoch {data['epoch']}/{data['total_epochs']} - "
                f"loss: {data['loss']:.4f} - accuracy: {data['accuracy']:.4f} - "
                f"val_loss: {data['val_loss']:.4f} - val_accuracy: {data['val_accuracy']:.4f}"
            )
        elif event_type == "complete":
            print(f"\nTraining complete! Final accuracy: {data['final_accuracy']*100:.2f}%")
        elif event_type == "error":
            print(f"Error: {data.get('message', 'Unknown error')}")


def parse_args():
    parser = argparse.ArgumentParser(description="Train abacus column classifier")
    parser.add_argument(
        "--data-dir",
        type=str,
        default="./data/vision-training/collected",
        help="Training data directory",
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default=time.strftime("./data/vision-training/models/column-classifier/local-%Y%m%d-%H%M%S"),
        help="Output directory for model",
    )
    parser.add_argument(
        "--epochs", type=int, default=50, help="Number of training epochs"
    )
    parser.add_argument("--batch-size", type=int, default=32, help="Batch size")
    parser.add_argument(
        "--validation-split",
        type=float,
        default=0.2,
        help="Validation share: steers early stopping and learning rate, not reported",
    )
    parser.add_argument(
        "--no-augmentation",
        action="store_true",
        help="Disable runtime augmentation",
    )
    parser.add_argument(
        "--json-progress",
        action="store_true",
        help="Output JSON progress for streaming to web UI",
    )
    parser.add_argument(
        "--session-id",
        type=str,
        default=None,
        help="Session ID for tracking this training run (for session management)",
    )
    parser.add_argument(
        "--stop-file",
        type=str,
        default=None,
        help="Path to stop signal file. Training will stop gracefully if this file exists.",
    )
    parser.add_argument(
        "--manifest-file",
        type=str,
        default=None,
        help="Path to manifest JSON listing specific items to train on (for filtered training).",
    )
    parser.add_argument(
        "--test-split",
        type=float,
        default=0.2,
        help="Share held out as the test part, which the reported accuracy comes from "
        "(--validation-split is the part that steers early stopping)",
    )
    parser.add_argument(
        "--arch",
        choices=MODEL_ARCHS,
        default=DEFAULT_ARCH,
        help=f"Model architecture (default: {DEFAULT_ARCH})",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Seed for the split, weight init and augmentation",
    )
    parser.add_argument(
        "--color-augmentation",
        action="store_true",
        help="Accepted for the app's Train form; pictures are grayscale, so "
        "brightness and contrast augmentation is always on and this adds nothing.",
    )
    return parser.parse_args()


def load_dataset(data_dir: str, use_json: bool = False, manifest_file: str = None):
    """
    Load images and labels from the collected data directory.

    Args:
        data_dir: Path to the training data directory
        use_json: Whether to output JSON progress events
        manifest_file: Optional path to manifest JSON for filtered training

    Returns:
        Tuple of (images array, labels array, file names array). The file names
        carry the capture time, source and column index that capture_groups()
        and evaluate_predictions() read.
    """
    from PIL import Image

    images = []
    labels = []
    names = []
    digit_counts = {}

    data_path = Path(data_dir)
    if not data_path.exists():
        emit_progress("error", {
            "message": f"Data directory not found: {data_dir}",
            "hint": "Sync training data from production first: ./scripts/sync-training-data.sh"
        }, use_json)
        sys.exit(1)

    # Check if using manifest for filtered training
    if manifest_file:
        emit_progress("status", {
            "message": f"Loading filtered dataset from manifest: {manifest_file}",
            "phase": "loading"
        }, use_json)

        try:
            with open(manifest_file, 'r') as f:
                manifest = json.load(f)
        except Exception as e:
            emit_progress("error", {
                "message": f"Failed to load manifest file: {e}",
            }, use_json)
            sys.exit(1)

        manifest_items = manifest.get('items', [])
        if not manifest_items:
            emit_progress("error", {
                "message": "Manifest contains no items",
            }, use_json)
            sys.exit(1)

        emit_progress("status", {
            "message": f"Loading {len(manifest_items)} items from manifest...",
            "phase": "loading"
        }, use_json)

        # Initialize digit counts
        for digit in range(10):
            digit_counts[digit] = 0

        # Load images from manifest
        for idx, item in enumerate(manifest_items):
            if item.get('type') != 'column':
                continue

            digit = item.get('digit')
            filename = item.get('filename')

            if digit is None or filename is None:
                continue

            img_path = data_path / str(digit) / filename
            if not img_path.exists():
                emit_progress("status", {
                    "message": f"Warning: Missing file from manifest: {img_path}",
                    "phase": "loading"
                }, use_json)
                continue

            try:
                img = Image.open(img_path).convert("L")  # Grayscale
                img_array = np.array(img, dtype=np.float32) / 255.0
                images.append(img_array)
                labels.append(digit)
                names.append(filename)
                digit_counts[digit] = digit_counts.get(digit, 0) + 1
            except Exception as e:
                emit_progress("status", {
                    "message": f"Error loading {img_path}: {e}",
                    "phase": "loading"
                }, use_json)

            # Progress update every 100 items
            if (idx + 1) % 100 == 0:
                emit_progress("loading_progress", {
                    "step": "loading_manifest",
                    "current": idx + 1,
                    "total": len(manifest_items),
                    "message": f"Loading from manifest... {idx + 1}/{len(manifest_items)}",
                    "phase": "loading"
                }, use_json)

    else:
        # Full directory scan (original behavior)
        emit_progress("status", {"message": f"Loading dataset from {data_dir}...", "phase": "loading"}, use_json)

        # Load images from each digit directory (0-9)
        for digit in range(10):
            digit_dir = data_path / str(digit)
            if not digit_dir.exists():
                digit_counts[digit] = 0
                continue

            digit_images = sorted(digit_dir.glob("*.png"))
            digit_counts[digit] = len(digit_images)

            for img_path in digit_images:
                try:
                    img = Image.open(img_path).convert("L")  # Grayscale
                    img_array = np.array(img, dtype=np.float32) / 255.0
                    images.append(img_array)
                    labels.append(digit)
                    names.append(img_path.name)
                except Exception as e:
                    emit_progress("status", {"message": f"Error loading {img_path}: {e}", "phase": "loading"}, use_json)

    if not images:
        emit_progress("error", {
            "message": "No images loaded",
            "hint": "Ensure training data exists in data/vision-training/collected/{0-9}/"
        }, use_json)
        sys.exit(1)

    # Convert to numpy arrays
    X = np.array(images)
    y = np.array(labels)

    # Add channel dimension (for grayscale: H, W, 1)
    X = X[..., np.newaxis]

    emit_progress("dataset_loaded", {
        "total_images": len(X),
        "input_shape": list(X.shape),
        "digit_counts": digit_counts,
        "using_manifest": manifest_file is not None,
        "phase": "loading"
    }, use_json)

    return X, y, np.array(names)


# Model architectures create_model() can build. "cnn" is the default: it keeps
# where in the crop each bead sits (no global pooling), which is what tells a
# raised heaven bead from a lowered one.
MODEL_ARCHS = ("cnn", "cnn-large", "transfer")
DEFAULT_ARCH = "cnn"


def create_model(input_shape=(128, 64, 1), arch=DEFAULT_ARCH, use_transfer_learning=None):
    """
    Create a two-head model for bead position detection.

    Instead of directly classifying digits 0-9, we detect:
    - Heaven bead: active (1) or inactive (0)
    - Earth beads: count of active beads (0-4)

    Digit = heaven * 5 + earth

    Architectures (see README "Model architecture" for the measurements):
    - "cnn" (default): four small conv blocks, then Flatten so bead position
      survives into the heads. About 0.2M parameters (under 1 MB of weights).
    - "cnn-large": the earlier three-block CNN (32/64/128 filters, Dense 128
      on a 16x8x128 flatten). About 2.2M parameters.
    - "transfer": frozen ImageNet MobileNetV2-0.35 + global average pooling.
      Pooling throws away where the beads are; kept for comparison.

    use_transfer_learning is the old switch; when given it overrides arch.
    """
    import tensorflow as tf
    from tensorflow import keras
    from tensorflow.keras import layers

    if use_transfer_learning is not None:
        arch = "transfer" if use_transfer_learning else "cnn-large"
    if arch not in MODEL_ARCHS:
        raise ValueError(f"Unknown arch {arch!r}; expected one of {MODEL_ARCHS}")

    # Input (grayscale)
    inputs = keras.Input(shape=input_shape)

    if arch == "transfer":
        # Convert grayscale to RGB by stacking 3x
        # This allows us to use pretrained ImageNet weights
        x = layers.Concatenate()([inputs, inputs, inputs])

        # MobileNetV2 expects input in [-1, 1] range
        # Our input is already [0, 1], so rescale to [-1, 1]
        x = layers.Rescaling(scale=2.0, offset=-1.0)(x)

        # Use MobileNetV2 as feature extractor
        # Using smaller alpha (0.35) for efficiency - still powerful for our task
        base_model = keras.applications.MobileNetV2(
            input_shape=(input_shape[0], input_shape[1], 3),
            include_top=False,
            weights="imagenet",
            alpha=0.35,  # Smaller model, faster training
        )

        # Freeze the base model initially
        base_model.trainable = False

        # Pass through base model
        x = base_model(x, training=False)

        # Global pooling to flatten spatial dimensions
        shared = layers.GlobalAveragePooling2D()(x)
        shared = layers.Dropout(0.3)(shared)

    elif arch == "cnn-large":
        # The earlier custom CNN (three blocks, large dense layer)
        x = layers.Conv2D(32, (3, 3), activation="relu", padding="same")(inputs)
        x = layers.BatchNormalization()(x)
        x = layers.MaxPooling2D((2, 2))(x)
        x = layers.Dropout(0.25)(x)

        x = layers.Conv2D(64, (3, 3), activation="relu", padding="same")(x)
        x = layers.BatchNormalization()(x)
        x = layers.MaxPooling2D((2, 2))(x)
        x = layers.Dropout(0.25)(x)

        x = layers.Conv2D(128, (3, 3), activation="relu", padding="same")(x)
        x = layers.BatchNormalization()(x)
        x = layers.MaxPooling2D((2, 2))(x)
        x = layers.Dropout(0.25)(x)

        shared = layers.Flatten()(x)
        shared = layers.Dense(128, activation="relu")(shared)
        shared = layers.BatchNormalization()(shared)
        shared = layers.Dropout(0.5)(shared)

    else:  # "cnn"
        # 128x64 -> 64x32 -> 32x16 -> 16x8 -> 8x4, then Flatten (position kept)
        x = inputs
        for filters in (16, 32, 64, 64):
            x = layers.Conv2D(filters, (3, 3), padding="same", use_bias=False)(x)
            x = layers.BatchNormalization()(x)
            x = layers.Activation("relu")(x)
            x = layers.MaxPooling2D((2, 2))(x)
        x = layers.Dropout(0.25)(x)
        shared = layers.Flatten()(x)
        shared = layers.Dense(64, activation="relu")(shared)
        shared = layers.Dropout(0.4)(shared)

    # Head 1: Heaven bead (binary: 0 or 1)
    heaven_branch = layers.Dense(64, activation="relu")(shared)
    heaven_branch = layers.Dropout(0.3)(heaven_branch)
    heaven_output = layers.Dense(1, activation="sigmoid", name="heaven")(heaven_branch)

    # Head 2: Earth beads (5-class: 0, 1, 2, 3, or 4 active)
    earth_branch = layers.Dense(64, activation="relu")(shared)
    earth_branch = layers.Dropout(0.3)(earth_branch)
    earth_output = layers.Dense(5, activation="softmax", name="earth")(earth_branch)

    model = keras.Model(inputs=inputs, outputs=[heaven_output, earth_output])

    # Compile with appropriate loss weights
    model.compile(
        optimizer=keras.optimizers.Adam(learning_rate=0.001),
        loss={
            "heaven": "binary_crossentropy",
            "earth": "sparse_categorical_crossentropy",
        },
        loss_weights={"heaven": 1.5, "earth": 1.0},
        metrics={
            "heaven": ["accuracy"],
            "earth": ["accuracy"],
        },
    )

    return model


def digit_to_beads(digit):
    """Convert a digit (0-9) to bead positions (heaven, earth)."""
    heaven = 1 if digit >= 5 else 0
    earth = digit % 5
    return heaven, earth


def beads_to_digit(heaven, earth):
    """Convert bead positions to digit."""
    return int(heaven) * 5 + int(earth)


# Augmentation for a 0-to-1 grayscale bead column. Every Keras layer that
# touches pixel values defaults to value_range=(0, 255); passing (0, 1) here is
# what keeps a picture a picture (see test_augmentation.py). Geometry is kept
# small: a real crop is a few pixels off and a degree or two from square, and
# the rod is only ~64 px wide, so +-18 degrees (the old 0.05 rotation) turns
# beads into a different column.
AUGMENTATION = {
    "rotation_deg": 3.0,  # +-3 degrees
    "shift": 0.05,  # +-5 % of height and width (6 px vertical, 3 px horizontal)
    "zoom": 0.08,  # +-8 %
    "brightness": 0.15,  # +-0.15 on a 0-1 picture
    "contrast": 0.25,  # x0.75 .. x1.25 around the picture's mean
}
VALUE_RANGE = (0.0, 1.0)


def create_augmentation_layer(params=None):
    """Create data augmentation layer for runtime augmentation.

    Input and output are 0-1 grayscale pictures, batched or not.
    """
    import tensorflow as tf
    from tensorflow.keras import layers

    p = dict(AUGMENTATION, **(params or {}))
    return tf.keras.Sequential([
        layers.RandomRotation(p["rotation_deg"] / 360.0, fill_mode="nearest"),
        layers.RandomTranslation(p["shift"], p["shift"], fill_mode="nearest"),
        layers.RandomZoom(p["zoom"], fill_mode="nearest"),
        layers.RandomBrightness(p["brightness"], value_range=VALUE_RANGE),
        layers.RandomContrast(p["contrast"], value_range=VALUE_RANGE),
    ])


# ---------------------------------------------------------------------------
# Bursts, sources and the held-out split
# ---------------------------------------------------------------------------

# Split groups: a group is a capture sitting. Wizard frames come ~1.4 s apart
# while a number is held up, and the same number is often still showing after
# a pause of 5-20 s, so a short gap would put near-copies on both sides of the
# split. A pause of more than GROUP_GAP_MS starts a new sitting.
GROUP_GAP_MS = 60_000
# Consecutive-frame runs (for the three-frames-in-a-row figure only): frames
# of one column no more than this apart.
FRAME_RUN_GAP_MS = 5_000


def parse_crop_name(name):
    """Split a crop file name into its parts.

    Format: {timestamp}_{playerId8}_{sessionId8}_col{index}_{uuid8}.png
    The capture wizard saves playerId "training". Returns a dict with
    timestamp (int ms or None), key (player_session), column (int or None)
    and source ("wizard" or "practice").
    """
    stem = str(name).rsplit("/", 1)[-1]
    if stem.endswith(".png"):
        stem = stem[:-4]
    parts = stem.split("_")
    try:
        ts = int(parts[0])
    except (ValueError, IndexError):
        ts = None
    col = None
    col_at = None
    for i in range(len(parts) - 1, 0, -1):
        if parts[i].startswith("col") and parts[i][3:].isdigit():
            col = int(parts[i][3:])
            col_at = i
            break
    key = "_".join(parts[1:col_at]) if col_at else stem
    source = "wizard" if len(parts) > 1 and parts[1] == "training" else "practice"
    return {"timestamp": ts, "key": key, "column": col, "source": source}


def _chain_by_gap(info, idx, gap_ms):
    """Number the runs in idx (indices into info) split wherever the gap exceeds gap_ms."""
    idx = sorted(idx, key=lambda i: (info[i]["timestamp"] or 0))
    out = {}
    run = 0
    prev = None
    for i in idx:
        ts = info[i]["timestamp"] or 0
        if prev is not None and ts - prev > gap_ms:
            run += 1
        prev = ts
        out[i] = run
    return out


def capture_groups(names):
    """Assign every crop to a capture group (a sitting) for splitting.

    - Practice crops: one group per practice session (shared light and
      framing, and the same leading-zero columns over and over).
    - Wizard crops (all saved under one "session"): one group per sitting,
      cut wherever frames are more than GROUP_GAP_MS apart.

    Returns an array of group ids (strings), one per name.
    """
    info = [parse_crop_name(n) for n in names]
    groups = np.empty(len(info), dtype=object)
    by_key = {}
    for i, inf in enumerate(info):
        by_key.setdefault(inf["key"], []).append(i)
    for key, idx in by_key.items():
        if info[idx[0]]["source"] == "practice":
            for i in idx:
                groups[i] = f"practice:{key}"
            continue
        for i, run in _chain_by_gap(info, idx, GROUP_GAP_MS).items():
            groups[i] = f"wizard:{key}:{run}"
    return groups.astype(str)


def crop_sources(names):
    return np.array([parse_crop_name(n)["source"] for n in names])


def grouped_folds(y, groups, n_splits, seed=42):
    """Deterministic stratified k-fold over groups. Returns [(rest_idx, fold_idx)]."""
    from sklearn.model_selection import StratifiedGroupKFold

    n_groups = len(set(groups))
    n_splits = max(2, min(n_splits, n_groups))
    sgkf = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    return list(sgkf.split(np.zeros(len(y)), y, groups))


def _missing_digits(y, idx):
    present = set(int(d) for d in np.asarray(y)[idx])
    return [d for d in range(10) if d not in present]


def split_parts(y, groups, validation_split=0.2, test_split=0.2, seed=42, test_fold=0):
    """Three-way split by capture group: train, validation, test.

    - test: fold `test_fold` of a stratified group k-fold with
      k = round(1 / test_split). Nothing in training sees it; the reported
      accuracy comes from here. (With few, mixed sittings sklearn's
      StratifiedGroupKFold uses the seed only to break ties, so different
      seeds may give the same folds.)
    - validation: one fold of the same kind over the remaining groups (the
      one nearest validation_split of the whole, preferring folds with every
      digit). It only steers training (early stopping, learning-rate drops).
    - train: the rest.

    train_model.py uses test_fold=0; evaluate.py's cross-validation walks
    test_fold over 0..k-1, so both get their split from here.

    If there are too few groups for whole groups on every side, the split
    falls back to per picture and says so (mode "picture"); numbers from such
    a split are not held out from near-copies.

    Returns a dict: train, val, test (index arrays), mode ("group" or
    "picture"), n_groups, missing_digits {"val": [...], "test": [...]}.
    """
    y = np.asarray(y)
    groups = np.asarray(groups)
    n_groups = len(set(groups))
    k_test = max(2, int(round(1.0 / max(test_split, 1e-6))))
    inner_frac = validation_split / max(1e-6, 1.0 - test_split)
    k_val = max(2, int(round(1.0 / max(inner_frac, 1e-6))))

    mode = "group"
    if n_groups >= k_test + k_val:
        folds = grouped_folds(y, groups, k_test, seed)
        rest, test = folds[test_fold % len(folds)]
        if len(set(groups[rest])) >= k_val:
            # Sittings differ a lot in size, so the inner folds do too. Take
            # the one nearest the intended validation size, preferring folds
            # that contain every digit.
            target = validation_split * len(y)
            inner = grouped_folds(y[rest], groups[rest], k_val, seed)
            inner_rest, inner_val = min(
                inner,
                key=lambda f: (len(_missing_digits(y[rest], f[1])) > 0, abs(len(f[1]) - target)),
            )
            train, val = rest[inner_rest], rest[inner_val]
        else:
            mode = "picture"
    else:
        mode = "picture"

    if mode == "picture":
        from sklearn.model_selection import StratifiedKFold, train_test_split

        idx = np.arange(len(y))
        try:
            skf = StratifiedKFold(n_splits=k_test, shuffle=True, random_state=seed)
            rest, test = list(skf.split(idx, y))[test_fold % k_test]
        except ValueError:
            perm = np.random.default_rng(seed).permutation(len(y))
            chunks = np.array_split(perm, k_test)
            test = np.sort(chunks[test_fold % k_test])
            rest = np.setdiff1d(idx, test)
        try:
            train, val = train_test_split(rest, test_size=inner_frac, stratify=y[rest], random_state=seed)
        except ValueError:
            train, val = train_test_split(rest, test_size=inner_frac, random_state=seed)

    return {
        "train": np.sort(train),
        "val": np.sort(val),
        "test": np.sort(test),
        "mode": mode,
        "n_groups": n_groups,
        "missing_digits": {"val": _missing_digits(y, val), "test": _missing_digits(y, test)},
    }


SPLIT_RECORD = Path("heldout") / "split.json"


def write_split_record(output_dir, record):
    path = Path(output_dir) / SPLIT_RECORD
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(record))
    return path


# ---------------------------------------------------------------------------
# Held-out report
# ---------------------------------------------------------------------------

def predict_digits(model, X, batch_size=256):
    """Run the two-head model; returns (digit, heaven, earth) predictions."""
    heaven_p, earth_p = model.predict(X, batch_size=batch_size, verbose=0)
    heaven = (np.asarray(heaven_p).reshape(-1) > 0.5).astype(int)
    earth = np.argmax(np.asarray(earth_p), axis=1)
    return heaven * 5 + earth, heaven, earth


def evaluate_predictions(y_true, y_pred, names=None, min_consecutive=3):
    """Held-out report for column predictions.

    Always: digit, heaven and earth accuracy, the 10x10 confusion table
    (rows = true digit) and its worst off-diagonal pairs. With file names:
    accuracy per source, per whole number (a frame whose every column was
    held out), and how often a wrong reading lasts min_consecutive frames in a
    row inside one run of frames (the live stability rule, DEFAULT_STABILITY_CONFIG
    .minConsecutiveFrames in src/types/vision.ts).
    """
    y_true = np.asarray(y_true).astype(int)
    y_pred = np.asarray(y_pred).astype(int)
    ok = y_pred == y_true
    cm = np.zeros((10, 10), dtype=int)
    for t, p in zip(y_true, y_pred):
        cm[t, p] += 1
    pairs = [
        {"true": int(t), "pred": int(p), "count": int(cm[t, p])}
        for t in range(10) for p in range(10) if t != p and cm[t, p] > 0
    ]
    pairs.sort(key=lambda d: -d["count"])
    report = {
        "n": int(len(y_true)),
        "digit_accuracy": float(ok.mean()) if len(ok) else 0.0,
        "heaven_accuracy": float(((y_pred >= 5) == (y_true >= 5)).mean()) if len(ok) else 0.0,
        "earth_accuracy": float(((y_pred % 5) == (y_true % 5)).mean()) if len(ok) else 0.0,
        "per_digit_accuracy": {
            str(d): float(ok[y_true == d].mean()) for d in range(10) if (y_true == d).any()
        },
        "confusion_matrix": cm.tolist(),
        "worst_pairs": pairs[:8],
    }
    if names is None:
        return report

    info = [parse_crop_name(n) for n in names]
    sources = np.array([i["source"] for i in info])
    report["per_source"] = {
        s: {
            "n": int((sources == s).sum()),
            "digit_accuracy": float(ok[sources == s].mean()),
            "heaven_accuracy": float(((y_pred >= 5) == (y_true >= 5))[sources == s].mean()),
            "earth_accuracy": float(((y_pred % 5) == (y_true % 5))[sources == s].mean()),
        }
        for s in ("wizard", "practice") if (sources == s).any()
    }

    # Whole numbers: crops that share a capture key and timestamp are one frame.
    frames = {}
    for i, inf in enumerate(info):
        if inf["timestamp"] is None or inf["column"] is None:
            continue
        frames.setdefault((inf["key"], inf["timestamp"]), []).append(i)
    per_src_frames = {}
    for (key, ts), idx in frames.items():
        src = info[idx[0]]["source"]
        cols = sorted(info[i]["column"] for i in idx)
        if len(idx) < 2 or cols != list(range(len(idx))):
            continue  # incomplete frame (some columns not in this set)
        per_src_frames.setdefault(src, []).append(bool(ok[idx].all()))
    report["per_number"] = {
        s: {"frames": len(v), "number_accuracy": float(np.mean(v))}
        for s, v in per_src_frames.items()
    }

    # Consecutive frames: the same column in successive frames of one run
    # (frames no more than FRAME_RUN_GAP_MS apart).
    streams = {}
    by_key = {}
    for i, inf in enumerate(info):
        if inf["timestamp"] is None or inf["column"] is None:
            continue
        by_key.setdefault((inf["key"], inf["column"]), []).append(i)
    for (key, col), idx in by_key.items():
        for i, run in _chain_by_gap(info, idx, FRAME_RUN_GAP_MS).items():
            streams.setdefault((key, col, run), []).append(i)
    windows = 0
    wrong_frames_in_windows = 0
    surviving = 0
    for idx in streams.values():
        if len(idx) < min_consecutive:
            continue
        idx = sorted(idx, key=lambda i: info[i]["timestamp"])
        for s in range(len(idx) - min_consecutive + 1):
            w = idx[s:s + min_consecutive]
            if len(set(y_true[w])) != 1:
                continue  # label changed inside the window
            windows += 1
            wrong_frames_in_windows += int((~ok[w]).sum())
            preds = set(y_pred[w])
            if len(preds) == 1 and not ok[w[0]]:
                surviving += 1
    report["consecutive_frames"] = {
        "window": min_consecutive,
        "windows": windows,
        "single_frame_error_rate": (
            float(wrong_frames_in_windows / (windows * min_consecutive)) if windows else None
        ),
        "surviving_misread_rate": float(surviving / windows) if windows else None,
        "surviving_misreads": surviving,
    }
    return report


class JSONProgressCallback:
    """Custom callback to emit JSON progress for each epoch."""

    def __init__(self, total_epochs: int, use_json: bool = False):
        self.total_epochs = total_epochs
        self.use_json = use_json
        self.history = {
            "loss": [], "val_loss": [],
            "heaven_accuracy": [], "val_heaven_accuracy": [],
            "earth_accuracy": [], "val_earth_accuracy": [],
        }

    def on_epoch_end(self, epoch, logs):
        # Multi-output model has separate metrics per head
        self.history["loss"].append(logs.get("loss", 0))
        self.history["val_loss"].append(logs.get("val_loss", 0))
        self.history["heaven_accuracy"].append(logs.get("heaven_accuracy", 0))
        self.history["val_heaven_accuracy"].append(logs.get("val_heaven_accuracy", 0))
        self.history["earth_accuracy"].append(logs.get("earth_accuracy", 0))
        self.history["val_earth_accuracy"].append(logs.get("val_earth_accuracy", 0))

        # Compute combined digit accuracy (both heads must be correct)
        heaven_acc = logs.get("val_heaven_accuracy", 0)
        earth_acc = logs.get("val_earth_accuracy", 0)
        # Approximate: if heads are independent, P(both correct) ≈ P(heaven) * P(earth)
        approx_digit_acc = heaven_acc * earth_acc

        # Training accuracy: use product of both heads as approximation
        train_heaven_acc = logs.get("heaven_accuracy", 0)
        train_earth_acc = logs.get("earth_accuracy", 0)
        train_digit_acc = train_heaven_acc * train_earth_acc

        emit_progress("epoch", {
            "epoch": epoch + 1,
            "total_epochs": self.total_epochs,
            "loss": float(logs.get("loss", 0)),
            "val_loss": float(logs.get("val_loss", 0)),
            # Main accuracy fields (used by UI) - approximate digit accuracy
            "accuracy": float(train_digit_acc),
            "val_accuracy": float(approx_digit_acc),
            # Detailed per-head metrics
            "heaven_accuracy": float(train_heaven_acc),
            "val_heaven_accuracy": float(heaven_acc),
            "earth_accuracy": float(train_earth_acc),
            "val_earth_accuracy": float(earth_acc),
            "phase": "training"
        }, self.use_json)


def picture_batches(X, heaven, earth, batch_size, shuffle_seed=None):
    """Batches of (0-1 pictures, {"heaven", "earth"}) from arrays that stay where they are.

    Only positions are shuffled; a batch's pictures are taken from X when it is drawn. X can be
    0-1 floats or 0-255 bytes: bytes are a quarter of the size, and a large training set in
    floats, copied into the dataset and again into its shuffle, does not fit in memory. The
    batches are the same either way, in the same order.
    """
    import tensorflow as tf

    def take(at):
        x = X[at]
        x = x.astype(np.float32) / 255.0 if x.dtype == np.uint8 else x.astype(np.float32)
        return x, heaven[at], earth[at]

    def tensors(at):
        x, h, e = tf.numpy_function(take, [at], (tf.float32, heaven.dtype, earth.dtype))
        x.set_shape((None, *X.shape[1:]))
        h.set_shape((None,))
        e.set_shape((None,))
        return x, {"heaven": h, "earth": e}

    at = tf.data.Dataset.range(len(X))
    if shuffle_seed is not None:
        at = at.shuffle(len(X), seed=shuffle_seed)
    return at.batch(batch_size).map(tensors, num_parallel_calls=tf.data.AUTOTUNE)


def train_model(
    X_train,
    y_train,
    X_val,
    y_val,
    epochs=50,
    batch_size=32,
    use_augmentation=True,
    use_json=False,
    arch=DEFAULT_ARCH,
    seed=42,
    quiet=False,
    augmentation_params=None,
):
    """Train the two-head model for bead position detection.

    Pictures (N, H, W, 1): 0-1 floats or 0-255 bytes (see picture_batches).
    quiet=True prints nothing (used by evaluate.py's cross-validation).
    """
    import tensorflow as tf
    from tensorflow import keras

    keras.utils.set_random_seed(seed)

    # Convert digit labels to bead positions
    y_train_heaven = np.array([digit_to_beads(d)[0] for d in y_train], dtype=np.float32)
    y_train_earth = np.array([digit_to_beads(d)[1] for d in y_train], dtype=np.int32)
    y_val_heaven = np.array([digit_to_beads(d)[0] for d in y_val], dtype=np.float32)
    y_val_earth = np.array([digit_to_beads(d)[1] for d in y_val], dtype=np.int32)

    # Create model
    input_shape = X_train.shape[1:]
    model = create_model(input_shape=input_shape, arch=arch)

    if not use_json and not quiet:
        model.summary()

    # NOTE: We previously used sample weights for earth class imbalance, but this
    # was disrupting heaven head training (causing constant predictions).
    # The model should learn to handle the natural class distribution without weighting.
    # If earth accuracy suffers, consider class_weight in compile() instead of sample_weight.

    if not quiet:
        emit_progress("status", {
            "message": "Starting training (bead position detection)...",
            "phase": "training",
            "total_epochs": epochs,
            "batch_size": batch_size,
            "use_augmentation": use_augmentation,
            "arch": arch,
            "parameters": int(model.count_params()),
            "heaven_distribution": {
                "active": int(np.sum(y_train_heaven)),
                "inactive": int(len(y_train_heaven) - np.sum(y_train_heaven))
            },
            "earth_distribution": {int(k): int(v) for k, v in zip(*np.unique(y_train_earth, return_counts=True))}
        }, use_json)

    train_ds = picture_batches(
        X_train, y_train_heaven, y_train_earth, batch_size, shuffle_seed=seed
    )
    if use_augmentation:
        augmentation = create_augmentation_layer(augmentation_params)
        # Augment whole batches: each picture still gets its own random transform.
        train_ds = train_ds.map(
            lambda x, y: (augmentation(x, training=True), y),
            num_parallel_calls=tf.data.AUTOTUNE,
        )
    train_ds = train_ds.prefetch(tf.data.AUTOTUNE)
    val_ds = picture_batches(X_val, y_val_heaven, y_val_earth, batch_size)
    val_ds = val_ds.prefetch(tf.data.AUTOTUNE)

    # JSON progress callback
    json_callback = JSONProgressCallback(epochs, use_json)

    # Create a custom callback class that wraps our progress emitter
    class ProgressCallback(keras.callbacks.Callback):
        def on_epoch_end(self, epoch, logs=None):
            if not quiet:
                json_callback.on_epoch_end(epoch, logs or {})

    # Callbacks
    callbacks = [
        ProgressCallback(),
        keras.callbacks.EarlyStopping(
            # Monitor total validation loss (combines both heads)
            monitor="val_loss",
            patience=10,
            restore_best_weights=True,
        ),
        keras.callbacks.ReduceLROnPlateau(
            monitor="val_loss",
            factor=0.5,
            patience=5,
            min_lr=1e-6,
        ),
    ]

    # Train (verbose=0 when using JSON to avoid mixed output)
    history = model.fit(
        train_ds,
        validation_data=val_ds,
        epochs=epochs,
        callbacks=callbacks,
        verbose=0 if (use_json or quiet) else 1,
    )

    return model, history


def run_subprocess_with_streaming(cmd: list, use_json: bool, timeout_seconds: int = 300) -> tuple[int, str, str]:
    """
    Run a subprocess with streaming output and timeout.

    Returns (returncode, stdout, stderr).
    Emits progress messages as output is received.
    """
    import subprocess
    import select
    import time

    emit_progress("status", {"message": f"Running: {' '.join(cmd)}", "phase": "exporting"}, use_json)

    process = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,  # Line buffered
    )

    stdout_lines = []
    stderr_lines = []
    start_time = time.time()

    try:
        while process.poll() is None:
            # Check timeout
            elapsed = time.time() - start_time
            if elapsed > timeout_seconds:
                process.kill()
                emit_progress("status", {
                    "message": f"Process timed out after {timeout_seconds}s",
                    "phase": "exporting"
                }, use_json)
                return -1, '\n'.join(stdout_lines), f"Timeout after {timeout_seconds}s"

            # Use select to check for available output (non-blocking)
            import sys
            if sys.platform != 'win32':
                readable, _, _ = select.select([process.stdout, process.stderr], [], [], 1.0)
                for stream in readable:
                    line = stream.readline()
                    if line:
                        line = line.rstrip()
                        if stream == process.stdout:
                            stdout_lines.append(line)
                            emit_progress("status", {
                                "message": f"[converter] {line[:200]}",
                                "phase": "exporting"
                            }, use_json)
                        else:
                            stderr_lines.append(line)
                            if line.strip():  # Only emit non-empty stderr
                                emit_progress("status", {
                                    "message": f"[converter stderr] {line[:200]}",
                                    "phase": "exporting"
                                }, use_json)
            else:
                # Windows fallback - just wait a bit
                time.sleep(1.0)
                emit_progress("status", {
                    "message": f"Converting... ({int(elapsed)}s elapsed)",
                    "phase": "exporting"
                }, use_json)

        # Read any remaining output
        remaining_stdout, remaining_stderr = process.communicate(timeout=10)
        if remaining_stdout:
            stdout_lines.extend(remaining_stdout.split('\n'))
        if remaining_stderr:
            stderr_lines.extend(remaining_stderr.split('\n'))

    except subprocess.TimeoutExpired:
        process.kill()
        return -1, '\n'.join(stdout_lines), "Process killed due to timeout"

    return process.returncode, '\n'.join(stdout_lines), '\n'.join(stderr_lines)


def export_to_tfjs(model, keras_path: str, output_dir: str, use_json: bool = False):
    """
    Export model to TensorFlow.js format with quantization.

    Uses SavedModel format as intermediate to avoid nested Functional model issues.
    The SavedModel format flattens the model graph, avoiding TensorFlow.js
    deserialization problems with nested models like MobileNetV2.
    """
    import subprocess
    import tempfile
    import shutil

    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    emit_progress("status", {"message": "Exporting to TensorFlow.js format...", "phase": "exporting"}, use_json)

    # Clear output directory first (converter doesn't overwrite cleanly)
    for f in output_path.glob("*.bin"):
        f.unlink()
    model_json = output_path / "model.json"
    if model_json.exists():
        model_json.unlink()

    # First, save as SavedModel format (flattens the graph)
    with tempfile.TemporaryDirectory() as tmpdir:
        saved_model_path = Path(tmpdir) / "saved_model"
        model.export(str(saved_model_path), format="tf_saved_model")

        emit_progress("status", {
            "message": "Saved as TF SavedModel format, converting to TensorFlow.js...",
            "phase": "exporting"
        }, use_json)

        # Run tensorflowjs_converter on the SavedModel
        # Using tf_saved_model input format which handles nested models properly
        # IMPORTANT: Do NOT use --quantize_uint8 - it corrupts model weights!
        # See apps/web/.claude/CLAUDE.md "Quantization Corruption" section.
        # Model size increases (556KB → 2.2MB) but predictions are correct.
        cmd = [
            sys.executable, "-m", "tensorflowjs.converters.converter",
            "--input_format=tf_saved_model",
            "--output_format=tfjs_graph_model",
            str(saved_model_path),
            str(output_path),
        ]

        # Use streaming subprocess with 5 minute timeout
        returncode, stdout, stderr = run_subprocess_with_streaming(cmd, use_json, timeout_seconds=300)

        if returncode != 0:
            emit_progress("status", {
                "message": f"SavedModel conversion failed: {stderr[:500]}. Trying keras format...",
                "phase": "exporting"
            }, use_json)

            # Fall back to Keras format conversion (no quantization!)
            cmd = [
                sys.executable, "-m", "tensorflowjs.converters.converter",
                "--input_format=keras",
                "--output_format=tfjs_layers_model",
                keras_path,
                str(output_path),
            ]

            returncode, stdout, stderr = run_subprocess_with_streaming(cmd, use_json, timeout_seconds=300)

            if returncode != 0:
                emit_progress("status", {
                    "message": f"tensorflowjs_converter failed: {stderr[:500]}",
                    "phase": "exporting"
                }, use_json)

                # Fall back to direct Python API save (no quantization!)
                emit_progress("status", {"message": "Falling back to direct Python API save...", "phase": "exporting"}, use_json)
                import tensorflowjs as tfjs
                tfjs.converters.save_keras_model(
                    model,
                    str(output_path),
                )

    # Patch for Keras 3.x compatibility (if we used layers_model format)
    model_json_path = output_path / "model.json"
    if model_json_path.exists():
        patch_model_json_for_tfjs(model_json_path, use_json)

    # Check model size
    model_json_path = output_path / "model.json"
    if model_json_path.exists():
        weights_bin = list(output_path.glob("*.bin"))
        total_size = model_json_path.stat().st_size
        for w in weights_bin:
            total_size += w.stat().st_size

        size_mb = total_size / 1024 / 1024

        emit_progress("exported", {
            "output_dir": str(output_path),
            "model_size_mb": round(size_mb, 2),
            "model_size_bytes": total_size,
            "exceeds_target": size_mb > 2.0,
            "phase": "exporting"
        }, use_json)
    else:
        emit_progress("status", {
            "message": "Warning: model.json not found after export",
            "phase": "exporting"
        }, use_json)


def _patch_layers_recursive(layers, patches_applied, depth=0):
    """
    Recursively patch layers for TensorFlow.js compatibility.
    Handles nested Functional models (like MobileNetV2).
    Returns the number of layers patched.
    """
    layers_patched = 0

    for layer in layers:
        # Fix 1: batch_shape -> batchInputShape in InputLayer
        if layer.get("class_name") == "InputLayer":
            config = layer.get("config", {})
            if "batch_shape" in config and "batchInputShape" not in config:
                config["batchInputShape"] = config.pop("batch_shape")
                if depth == 0:
                    patches_applied.append("batch_shape -> batchInputShape")

        # Fix 2: Convert inbound_nodes from dict format to array format
        inbound_nodes = layer.get("inbound_nodes", [])
        if inbound_nodes and isinstance(inbound_nodes[0], dict):
            # Keras 3.x format: list of dicts with "args" and "kwargs"
            new_inbound_nodes = []

            for node in inbound_nodes:
                node_connections = []
                args = node.get("args", [])

                # Handle list arguments (for layers like Concatenate, Add)
                if args and isinstance(args[0], list):
                    # Args is a list of keras tensors wrapped in a list
                    for tensor_list in args:
                        if isinstance(tensor_list, list):
                            for arg in tensor_list:
                                if isinstance(arg, dict) and arg.get("class_name") == "__keras_tensor__":
                                    history = arg.get("config", {}).get("keras_history", [])
                                    if len(history) >= 3:
                                        node_connections.append([history[0], history[1], history[2], {}])
                else:
                    # Single tensor argument
                    for arg in args:
                        if isinstance(arg, dict) and arg.get("class_name") == "__keras_tensor__":
                            history = arg.get("config", {}).get("keras_history", [])
                            if len(history) >= 3:
                                node_connections.append([history[0], history[1], history[2], {}])

                if node_connections:
                    new_inbound_nodes.append(node_connections)

            if new_inbound_nodes:
                layer["inbound_nodes"] = new_inbound_nodes
                layers_patched += 1

        # Recursively process nested Functional models (like MobileNetV2)
        if layer.get("class_name") == "Functional":
            nested_config = layer.get("config", {})
            nested_layers = nested_config.get("layers", [])

            # Fix input_layers/output_layers in nested model
            if "input_layers" in nested_config:
                input_layers = nested_config.pop("input_layers")
                if input_layers and not isinstance(input_layers[0], list):
                    input_layers = [input_layers]
                nested_config["inputLayers"] = input_layers
                if depth == 0:
                    patches_applied.append("nested input_layers -> inputLayers")

            if "output_layers" in nested_config:
                output_layers = nested_config.pop("output_layers")
                if output_layers and not isinstance(output_layers[0], list):
                    output_layers = [output_layers]
                nested_config["outputLayers"] = output_layers
                if depth == 0:
                    patches_applied.append("nested output_layers -> outputLayers")

            # Recursively patch nested layers
            layers_patched += _patch_layers_recursive(nested_layers, patches_applied, depth + 1)

    return layers_patched


def patch_model_json_for_tfjs(model_json_path: Path, use_json: bool = False):
    """
    Patch model.json for TensorFlow.js compatibility.

    Keras 3.x exports models with several incompatibilities that TensorFlow.js cannot load:

    1. InputLayer uses "batch_shape" but TensorFlow.js expects "batchInputShape"

    2. inbound_nodes use a dict format:
       {"args": [{"class_name": "__keras_tensor__", "config": {"keras_history": ["layer_name", 0, 0]}}], "kwargs": {...}}
       But TensorFlow.js expects an array format:
       [[["layer_name", 0, 0, {}]]]

    3. Model config uses snake_case: "input_layers", "output_layers"
       But TensorFlow.js expects camelCase: "inputLayers", "outputLayers"

    4. input_layers may be a flat array [name, 0, 0] instead of nested [[name, 0, 0]]

    5. Nested Functional models (like MobileNetV2) need the same patches recursively applied.

    This function patches all issues to make the model loadable in TensorFlow.js.
    """
    emit_progress("status", {
        "message": f"Patching model.json at {model_json_path}...",
        "phase": "exporting"
    }, use_json)

    if not model_json_path.exists():
        emit_progress("status", {
            "message": f"Warning: model.json not found at {model_json_path}",
            "phase": "exporting"
        }, use_json)
        return

    with open(model_json_path, "r") as f:
        model_data = json.load(f)

    patches_applied = []
    layers_patched = 0

    try:
        model_config = model_data["modelTopology"]["model_config"]["config"]
        layers = model_config["layers"]

        emit_progress("status", {
            "message": f"Found {len(layers)} top-level layers to check",
            "phase": "exporting"
        }, use_json)

        # Fix 3 & 4: Convert input_layers/output_layers to inputLayers/outputLayers
        if "input_layers" in model_config:
            input_layers = model_config.pop("input_layers")
            # Ensure it's a nested array [[name, idx, tensor_idx], ...]
            if input_layers and not isinstance(input_layers[0], list):
                # It's a flat array [name, idx, tensor_idx], wrap it
                input_layers = [input_layers]
            model_config["inputLayers"] = input_layers
            patches_applied.append("input_layers -> inputLayers")

        if "output_layers" in model_config:
            output_layers = model_config.pop("output_layers")
            # Ensure it's a nested array
            if output_layers and not isinstance(output_layers[0], list):
                output_layers = [output_layers]
            model_config["outputLayers"] = output_layers
            patches_applied.append("output_layers -> outputLayers")

        # Recursively patch all layers including nested Functional models
        layers_patched = _patch_layers_recursive(layers, patches_applied)

        if layers_patched > 0:
            patches_applied.append(f"inbound_nodes dict->array ({layers_patched} layers)")

    except (KeyError, TypeError) as e:
        emit_progress("status", {
            "message": f"Warning: Could not patch model.json: {e}",
            "phase": "exporting"
        }, use_json)
        return

    if patches_applied:
        with open(model_json_path, "w") as f:
            json.dump(model_data, f)
        emit_progress("status", {
            "message": f"Patched model.json for TensorFlow.js compatibility: {', '.join(patches_applied)}",
            "phase": "exporting"
        }, use_json)
    else:
        emit_progress("status", {
            "message": "No patches needed - model.json already compatible",
            "phase": "exporting"
        }, use_json)


def save_keras_model(model, output_dir: str, use_json: bool = False) -> tuple[str, str]:
    """
    Save Keras model in both .keras (native) and .h5 (legacy) formats.
    Returns (keras_path, h5_path).

    We need .h5 for tensorflowjs converter compatibility (it doesn't support .keras format).
    """
    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    # Save in new .keras format
    keras_path = output_path / "column-classifier.keras"
    model.save(keras_path)
    emit_progress("status", {"message": f"Keras model saved to: {keras_path}", "phase": "saving"}, use_json)

    # Also save in legacy .h5 format for tensorflowjs converter
    h5_path = output_path / "column-classifier.h5"
    model.save(h5_path)
    emit_progress("status", {"message": f"H5 model saved to: {h5_path}", "phase": "saving"}, use_json)

    return str(keras_path), str(h5_path)


def main():
    args = parse_args()
    use_json = args.json_progress

    if not use_json:
        print("=" * 60)
        print("Abacus Column Classifier Training")
        print("=" * 60)

    # Check TensorFlow is available
    try:
        import tensorflow as tf

        # Check for GPU
        gpus = tf.config.list_physical_devices("GPU")
        mps_devices = tf.config.list_physical_devices("MPS")  # Apple Silicon

        gpu_info = {
            "tensorflow_version": tf.__version__,
            "gpu_count": len(gpus),
            "mps_available": len(mps_devices) > 0,
            "device": "MPS (Apple Silicon)" if mps_devices else ("GPU" if gpus else "CPU")
        }

        emit_progress("status", {
            "message": f"TensorFlow {tf.__version__} - Using {gpu_info['device']}",
            "phase": "setup",
            **gpu_info
        }, use_json)

    except ImportError:
        emit_progress("error", {
            "message": "TensorFlow not installed",
            "hint": "Install with: pip install tensorflow"
        }, use_json)
        sys.exit(1)

    # Check tensorflowjs is available
    tfjs_available = False
    tfjs_error = None
    try:
        import tensorflowjs
        tfjs_available = True
        emit_progress("status", {
            "message": f"TensorFlow.js converter available (v{tensorflowjs.__version__})",
            "phase": "setup"
        }, use_json)
    except ImportError as e:
        tfjs_error = f"ImportError: {str(e)}"
        emit_progress("status", {
            "message": f"TensorFlow.js converter not available - {tfjs_error}",
            "phase": "setup"
        }, use_json)
    except Exception as e:
        tfjs_error = f"{type(e).__name__}: {str(e)}"
        emit_progress("status", {
            "message": f"TensorFlow.js check failed - {tfjs_error}",
            "phase": "setup"
        }, use_json)

    # Load dataset (pass manifest file if provided for filtered training)
    X, y, names = load_dataset(args.data_dir, use_json, manifest_file=args.manifest_file)

    # Check minimum data requirements
    if len(X) < 50:
        emit_progress("error", {
            "message": f"Insufficient training data: {len(X)} images (need at least 50)",
            "hint": "Collect more training data using vision mode"
        }, use_json)
        sys.exit(1)

    # Three-way split by capture group (a sitting): train; validation, which
    # only steers training (early stopping, learning rate); and test, which
    # nothing in training sees. The accuracies in the complete event come
    # from the test part. Pictures of one sitting are near copies, so a
    # per-picture split would put copies of test pictures in training.
    groups = capture_groups(names)
    parts = split_parts(y, groups, args.validation_split, args.test_split, seed=args.seed)
    train_idx, val_idx, test_idx = parts["train"], parts["val"], parts["test"]
    X_train, X_val, X_test = X[train_idx], X[val_idx], X[test_idx]
    y_train, y_val, y_test = y[train_idx], y[val_idx], y[test_idx]
    names_test = names[test_idx]
    split_mode = parts["mode"]
    split_label = "by sitting" if split_mode == "group" else "PER PICTURE (too few sittings to split by sitting)"

    emit_progress("status", {
        "message": f"Split {split_label}: {len(X_train)} training, {len(X_val)} validation, "
                   f"{len(X_test)} test ({len(set(groups[train_idx]))}/{len(set(groups[val_idx]))}/"
                   f"{len(set(groups[test_idx]))} of {parts['n_groups']} sittings)"
                   + (f"; digits missing from validation {parts['missing_digits']['val']}"
                      if parts["missing_digits"]["val"] else "")
                   + (f"; digits missing from test {parts['missing_digits']['test']}"
                      if parts["missing_digits"]["test"] else ""),
        "phase": "loading",
        "train_count": len(X_train),
        "val_count": len(X_val),
        "test_count": len(X_test),
        "split": split_mode,
        "groups": parts["n_groups"],
        "group_gap_s": GROUP_GAP_MS / 1000,
        "train_groups": len(set(groups[train_idx])),
        "val_groups": len(set(groups[val_idx])),
        "test_groups": len(set(groups[test_idx])),
        "missing_digits": parts["missing_digits"],
    }, use_json)

    # Record what was held out, so evaluate.py --model-dir can score exactly
    # the test part later. It lives in a subfolder: the app copies only the
    # regular files of a model folder into public/, and the file names carry
    # player and session id prefixes.
    write_split_record(args.output_dir, {
        "seed": args.seed,
        "split": split_mode,
        "group_rule": {"practice": "one group per session", "wizard_gap_s": GROUP_GAP_MS / 1000},
        "validation_split": args.validation_split,
        "test_split": args.test_split,
        "groups": parts["n_groups"],
        "train_count": int(len(train_idx)),
        "missing_digits": parts["missing_digits"],
        "validation_files": [f"{int(y[i])}/{names[i]}" for i in val_idx],
        "test_files": [f"{int(y[i])}/{names[i]}" for i in test_idx],
    })

    # Train model
    model, history = train_model(
        X_train,
        y_train,
        X_val,
        y_val,
        epochs=args.epochs,
        batch_size=args.batch_size,
        use_augmentation=not args.no_augmentation,
        use_json=use_json,
        arch=args.arch,
        seed=args.seed,
    )

    # Evaluate final accuracy (multi-output model) on the test part
    # Convert test labels to bead positions
    y_test_heaven = np.array([digit_to_beads(d)[0] for d in y_test], dtype=np.float32)
    y_test_earth = np.array([digit_to_beads(d)[1] for d in y_test], dtype=np.int32)

    # Debug: Log model output names and metric names
    emit_progress("debug_model", {
        "output_names": model.output_names,
        "metrics_names": model.metrics_names,
        "y_val_heaven_shape": list(y_test_heaven.shape),
        "y_val_heaven_dtype": str(y_test_heaven.dtype),
        "y_val_heaven_distribution": {
            "zeros": int(np.sum(y_test_heaven == 0)),
            "ones": int(np.sum(y_test_heaven == 1)),
        },
    }, use_json)

    # Use return_dict=True for Keras 3.x compatibility (metric names are different)
    eval_results = model.evaluate(
        X_test,
        {"heaven": y_test_heaven, "earth": y_test_earth},
        verbose=0,
        return_dict=True
    )

    # Debug: Log all eval results
    emit_progress("debug_eval", {
        "eval_results": {k: float(v) for k, v in eval_results.items()},
    }, use_json)

    # Extract metrics from dict
    val_loss = eval_results.get("loss", 0)
    heaven_acc = eval_results.get("heaven_accuracy", 0)
    earth_acc = eval_results.get("earth_accuracy", 0)

    # Compute actual digit accuracy by checking both heads
    predictions = model.predict(X_test, verbose=0)
    heaven_preds = (predictions[0] > 0.5).astype(int).flatten()
    earth_preds = np.argmax(predictions[1], axis=1)
    digit_preds = heaven_preds * 5 + earth_preds
    digit_accuracy = np.mean(digit_preds == y_test)
    held_out = evaluate_predictions(y_test, digit_preds, names_test)

    # Debug: Check if heaven predictions are inverted
    heaven_raw = predictions[0].flatten()
    heaven_true = y_test_heaven

    # Compute accuracy both ways
    normal_acc = np.mean((heaven_raw > 0.5) == heaven_true)
    inverted_acc = np.mean((heaven_raw <= 0.5) == heaven_true)

    emit_progress("debug_heaven", {
        "normal_accuracy": float(normal_acc),
        "inverted_accuracy": float(inverted_acc),
        "mean_prediction": float(np.mean(heaven_raw)),
        "std_prediction": float(np.std(heaven_raw)),
        "prediction_samples": [float(x) for x in heaven_raw[:10]],
        "true_labels_samples": [int(x) for x in heaven_true[:10]],
        "digits_samples": [int(x) for x in y_test[:10]],
        "heaven_distribution": {
            "true_0": int(np.sum(heaven_true == 0)),
            "true_1": int(np.sum(heaven_true == 1)),
        },
        "prediction_distribution": {
            "pred_0": int(np.sum(heaven_raw <= 0.5)),
            "pred_1": int(np.sum(heaven_raw > 0.5)),
        }
    }, use_json)

    # Save Keras model (both .keras and .h5 formats)
    keras_path, h5_path = save_keras_model(model, args.output_dir, use_json)

    # Export to TensorFlow.js (if available)
    # Use .h5 format because tensorflowjs converter doesn't support .keras format
    if tfjs_available:
        try:
            export_to_tfjs(model, h5_path, args.output_dir, use_json)
        except Exception as e:
            emit_progress("status", {
                "message": f"TensorFlow.js export failed: {str(e)}",
                "phase": "exporting"
            }, use_json)
            tfjs_available = False  # Mark as failed for completion event

    # Debug: Log tfjs export status
    emit_progress("debug_tfjs", {
        "tfjs_available": tfjs_available,
        "tfjs_error": tfjs_error,
    }, use_json)

    # Emit completion event
    emit_progress("complete", {
        "final_accuracy": float(digit_accuracy),
        # All from the test part. Heads from the thresholded predictions
        # (Keras's metric names for multi-output models change between versions).
        "heaven_accuracy": float(held_out["heaven_accuracy"]),
        "earth_accuracy": float(held_out["earth_accuracy"]),
        "final_loss": float(val_loss),
        "epochs_trained": len(history.history.get("loss", [])),
        "output_dir": args.output_dir,
        "tfjs_exported": tfjs_available,
        "session_id": args.session_id,  # Session ID for database tracking
        # Additive fields: where the numbers above come from, and their detail
        "arch": args.arch,
        "split": split_mode,
        "groups": parts["n_groups"],
        "group_gap_s": GROUP_GAP_MS / 1000,
        "seed": args.seed,
        "val_count": int(len(y_val)),
        "test_count": int(len(y_test)),
        "missing_digits": parts["missing_digits"],
        "parameters": int(model.count_params()),
        "per_digit_accuracy": held_out["per_digit_accuracy"],
        "confusion_matrix": held_out["confusion_matrix"],
        "worst_pairs": held_out["worst_pairs"],
        "per_source_accuracy": held_out.get("per_source", {}),
        "per_number_accuracy": held_out.get("per_number", {}),
        "consecutive_frames": held_out.get("consecutive_frames"),
        "phase": "complete"
    }, use_json)


if __name__ == "__main__":
    main()
