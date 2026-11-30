#!/usr/bin/env python3
"""Step 7: score readers on real column pictures, the way a reader that can say "unsure" should be scored.

For each model: raw digit accuracy over every real column picture, then, at
confidence floors 0.5 and 0.8 (confidence per column as the browser computes
it: sqrt(|heaven - 0.5| * 2 * max earth)):

  accepted              share of pictures read with at least that confidence
  wrong among accepted  share of those readings that are the wrong digit
  wrong and accepted    the same, as a share of all pictures

Raw accuracy misleads for a reader with the abacus-column head: it counts a
reading the app would throw away as unsure the same as one it would show.

--badly-cut takes a local JSON list of real picture file names that are not a
properly cut abacus (for example sittings cut from the wrong part of the
frame); those are scored as their own group and left out of "ordinary"
(without it, every picture is in one group, "all pictures"). The
list holds player and session ids, so keep it out of the repo.

--frames DIR scores whole pictures (not an abacus cut): each picture's middle
96 % (2 % margins) is split into four columns as if it were the cut abacus,
and the frame counts as accepted when all four columns reach the floor. A good
reader accepts few of these. Only the acceptance is reported: which number the
abacus in the frame showed is not known from the picture alone.

The drawn readers never saw a real picture, so every real picture is held out
for them. A reader trained on real pictures must be scored only on the
pictures it was not trained on (see evaluate.py); this script does not know
which those are.

usage (from apps/web):
  python scripts/train-column-classifier/drawn/score.py MODEL.keras [MODEL.keras ...] \
      [--data-dir data/vision-training/collected] [--badly-cut /path/to/list.json] [--frames DIR]
"""

import argparse
import json
from pathlib import Path

import numpy as np

import common

FLOORS = (0.5, 0.8)
FRAME_FLOORS = (0.5, 0.8, 0.95)


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("models", nargs="+", help=".keras files")
    ap.add_argument("--data-dir", default=str(common.REAL_COLUMNS_DIR),
                    help="real column pictures, one folder per digit (default: data/vision-training/collected)")
    ap.add_argument("--badly-cut", default=None, help="JSON list of file names scored as their own group (optional)")
    ap.add_argument("--frames", default=None, help="folder of whole pictures (.jpg/.png) to hand over as if cut (optional)")
    ap.add_argument("--frames-every", type=int, default=1, help="score every Nth picture in --frames (default 1)")
    ap.add_argument("--threads", type=int, default=3, help="TensorFlow intra-op threads (default 3)")
    return ap.parse_args()


def acceptance_lines(name, digit, conf, y, mask):
    n = int(mask.sum())
    wrong = digit != y
    lines = []
    for floor in FLOORS:
        accepted = mask & (conf >= floor)
        if not accepted.any():
            lines.append(f"  {name:18s} floor {floor}: accepted   0.0 %   (none accepted)")
            continue
        lines.append(f"  {name:18s} floor {floor}: accepted {100 * accepted.sum() / n:5.1f} %"
                     f"   wrong among accepted {100 * wrong[accepted].mean():5.2f} %"
                     f"   wrong and accepted, of all {100 * (wrong & accepted).sum() / n:5.2f} %")
    return lines


def frame_columns(path):
    """Four column pictures from a whole picture: 2 % margins, four equal columns, grey, 64x128."""
    import cv2

    im = cv2.imread(str(path))
    if im is None:
        return None
    h, w = im.shape[:2]
    left, right, top, bottom = round(0.02 * w), round(0.98 * w), round(0.02 * h), round(0.98 * h)
    width = right - left
    cols = []
    for c in range(4):
        col = im[top:bottom, left + round(c / 4 * width): left + round((c + 1) / 4 * width)].astype(np.float32)
        grey = np.round(0.299 * col[..., 2] + 0.587 * col[..., 1] + 0.114 * col[..., 0])
        cols.append(cv2.resize(grey, (common.COLUMN_W, common.COLUMN_H), interpolation=cv2.INTER_AREA))
    return cols


def load_frames(folder, every):
    every_file = sorted(p for p in Path(folder).iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png"))
    files = every_file[::every]
    cols = []
    for p in files:
        c = frame_columns(p)
        if c is not None:
            cols.extend(c)
    if not cols:
        raise SystemExit(f"--frames {folder}: no readable .jpg/.png pictures there")
    X = np.array(cols, np.float32).reshape(-1, common.COLUMN_H, common.COLUMN_W, 1) / 255.0
    return X, len(every_file)


def main():
    args = parse_args()
    tf = common.setup_tensorflow(args.threads)
    X, y, names = common.load_real_columns(args.data_dir)
    labels = [f"{int(d)}/{n}" for d, n in zip(y, names)]

    groups = [("all pictures", np.ones(len(y), bool))]
    if args.badly_cut:
        listed = set(json.loads(Path(args.badly_cut).read_text()))
        bad = np.array([n in listed or k in listed for n, k in zip(names, labels)])
        found = set(names) | set(labels)
        unmatched = len([n for n in listed if n not in found])
        if not bad.any():
            raise SystemExit(f"--badly-cut {args.badly_cut}: none of its {len(listed)} names is a picture in "
                             f"{args.data_dir}")
        groups = [("ordinary pictures", ~bad), ("badly cut list", bad)]
        print(f"real column pictures: {len(y)} ({int((~bad).sum())} ordinary, {int(bad.sum())} on the badly cut list"
              f"; {unmatched} listed names not found)")
    else:
        print(f"real column pictures: {len(y)}")

    frames_X = None
    if args.frames:
        frames_X, total = load_frames(args.frames, args.frames_every)
        print(f"whole pictures handed over as if cut: {len(frames_X) // 4} (every {args.frames_every} of {total})")

    for path in args.models:
        model = tf.keras.models.load_model(path, compile=False)
        heaven, earth = model.predict(X, batch_size=256, verbose=0)
        digit, conf = common.read_heads(heaven, earth)
        print(f"\n{path}")
        print(f"  raw digit accuracy: {100 * (digit == y).mean():.2f} % of {len(y)}")
        for name, mask in groups:
            if len(groups) > 1:
                print(f"  {name:18s} raw digit accuracy {100 * (digit == y)[mask].mean():.2f} % of {int(mask.sum())}")
        for name, mask in groups:
            if mask.any():
                print("\n".join(acceptance_lines(name, digit, conf, y, mask)))
        if frames_X is not None:
            fh, fe = model.predict(frames_X, batch_size=512, verbose=0)
            _, fconf = common.read_heads(fh, fe)
            frame_conf = fconf.reshape(-1, 4).min(1)
            parts = ", ".join(f">= {f}: {100 * (frame_conf >= f).mean():.1f} %" for f in FRAME_FLOORS)
            print(f"  whole pictures accepted as a reading: {parts}   (median confidence {np.median(frame_conf):.2f})")


if __name__ == "__main__":
    main()
