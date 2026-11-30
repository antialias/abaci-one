"""Shared pieces of the drawn-picture recipe: where things go, the phone's column cut,
and how the browser turns the two heads into a digit and a confidence.

Not a step of its own; the step scripts import it.
"""

import os
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
TRAINER_DIR = HERE.parent  # scripts/train-column-classifier
APP_DIR = HERE.parents[2]  # apps/web
# Everything the recipe writes goes under the git-ignored vision-training folder.
DATA_DIR = APP_DIR / "data" / "vision-training"
WORK_DIR = DATA_DIR / "drawn"
REAL_COLUMNS_DIR = DATA_DIR / "collected"
MODELS_DIR = DATA_DIR / "models" / "column-classifier"

# The phone path (src/lib/vision): the abacus quad is warped to 300x400, saved
# as JPEG quality 80, trimmed by these margins, split into 4 equal columns,
# turned grey and resized to the network's 64x128.
CUT_W, CUT_H = 300, 400
CUT_JPEG_QUALITY = 80
MARGIN_LEFT, MARGIN_RIGHT, MARGIN_TOP, MARGIN_BOTTOM = 6, 294, 8, 392
COLUMNS = 4
COLUMN_W, COLUMN_H = 64, 128


def columns_from_cut(cut_bgr):
    """Four 128x64 uint8 grey column pictures from a 300x400 BGR cut of the abacus."""
    import cv2

    ok, buf = cv2.imencode(".jpg", cut_bgr, [cv2.IMWRITE_JPEG_QUALITY, CUT_JPEG_QUALITY])
    cut = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    width = MARGIN_RIGHT - MARGIN_LEFT
    cols = []
    for c in range(COLUMNS):
        x0 = MARGIN_LEFT + round(c / COLUMNS * width)
        x1 = MARGIN_LEFT + round((c + 1) / COLUMNS * width)
        col = cut[MARGIN_TOP:MARGIN_BOTTOM, x0:x1].astype(np.float32)
        grey = np.round(0.299 * col[..., 2] + 0.587 * col[..., 1] + 0.114 * col[..., 0])
        small = cv2.resize(grey, (COLUMN_W, COLUMN_H), interpolation=cv2.INTER_AREA)
        cols.append(np.clip(small, 0, 255).astype(np.uint8))
    return cols


def read_heads(heaven, earth):
    """Digit and confidence from the two outputs, as the browser computes them
    (src/lib/vision/columnClassifier.ts): digit = heaven x 5 + earth, and
    confidence = sqrt(|heaven - 0.5| * 2 * max earth)."""
    heaven = np.asarray(heaven).reshape(-1)
    earth = np.asarray(earth)
    digit = (heaven > 0.5).astype(int) * 5 + earth.argmax(-1)
    confidence = np.sqrt(np.abs(heaven - 0.5) * 2 * earth.max(-1))
    return digit, confidence


def cap_opencv(threads):
    """OpenCV uses every core by default; the laptop is shared."""
    import cv2

    cv2.setNumThreads(threads)


def setup_tensorflow(threads):
    """Import TensorFlow quietly with capped op threads (the laptop is shared).

    This caps TensorFlow's own op pools. The trainer's tf.data input pipeline
    (train_model.py maps with AUTOTUNE) keeps its own pool, which is not capped
    here; run trainings under nice."""
    import warnings

    cap_opencv(threads)

    warnings.filterwarnings("ignore")
    os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
    import tensorflow as tf

    tf.get_logger().setLevel("ERROR")
    tf.config.threading.set_intra_op_parallelism_threads(threads)
    tf.config.threading.set_inter_op_parallelism_threads(2)
    return tf


def trainer():
    """The repo trainer (train_model.py), imported so the model, the augmentation
    and the export are the same code the app's training uses."""
    if str(TRAINER_DIR) not in sys.path:
        sys.path.insert(0, str(TRAINER_DIR))
    import train_model

    return train_model


def load_real_columns(data_dir):
    """Real column pictures (digit folders of PNGs), silently. Returns X (n,128,64,1) 0-1, y, names."""
    import contextlib
    import io

    with contextlib.redirect_stdout(io.StringIO()):
        return trainer().load_dataset(str(data_dir), use_json=False)


def split_by_picture(pic, rng, fraction=8):
    """Hold out one drawing in `fraction` (all its columns and cuts together),
    so validation never sees another cut of a picture it trained on."""
    pics = np.unique(pic)
    rng.shuffle(pics)
    held = set(pics[: len(pics) // fraction].tolist())
    val = np.array([p in held for p in pic])
    return ~val, val


def refuse_existing(folder, force):
    """Training is not repeatable, so never replace a trained reader silently."""
    folder = Path(folder)
    if folder.exists() and any(folder.iterdir()) and not force:
        raise SystemExit(f"{folder} already exists; choose another --out (or --force to replace it)")
