#!/usr/bin/env python3
"""Step 4: column pictures that are NOT a properly cut abacus, all from drawn or made-up pictures.

The abacus-column head (add_abacus_head.py) learns from these what to call
"unsure". Three kinds, each turned into four column pictures by the same
steps as the phone path (300x400, JPEG 80, margins, four columns, grey,
64x128) after a phone-like softening:

  0  a big rectangle (60 to 100 % of each side) of a whole-desk drawing, cut as
     if it were the abacus: what the phone path does when it hands over most
     of the frame instead of the abacus. Three per drawing.
  1  a smaller rectangle of a whole-desk drawing that covers almost none of
     the abacus (desk, edge of the frame). Three per drawing.
  2  made-up textures: gradients, smooth noise, stripes, blobs and boxes,
     grids of dark marks (keyboards, print), fine noise. 220 of them.

Strict on purpose: nothing here is a real abacus cut merely shifted or
cropped. A kind-0 rectangle in which the abacus spans more than 78 % of the
width is replaced by the whole picture, and a kind-1 rectangle may overlap
the abacus by at most 8 % of its own area. A negative that is really an
abacus cut a little off looks like the slightly sloppy cuts people make every
day, and the head would learn to call those "unsure" too. (The scratch run
also had a looser rule; it is not carried over. Strict is what the published
reader was trained with.)

The whole-desk drawings come from render.py --scene desk.

Writes OUT.npz (X uint8 (n, 128, 64), pic = source picture, kind 0/1/2) and
OUT-sheet.png (24 of them side by side, to look at).

usage (from apps/web):
  python scripts/train-column-classifier/drawn/make_negatives.py data/vision-training/drawn/renders/desk \
      data/vision-training/drawn/not-abacus-cols.npz [--seed 0]
"""

import argparse
import json
from pathlib import Path

import numpy as np

import common

TEXTURES = 220
PER_DRAWING = 3
STRICT_SPAN = 0.78  # kind 0: abacus wider than this share of the rectangle -> use the whole picture
STRICT_OVERLAP = 0.08  # kind 1: largest share of the rectangle that may be abacus


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("desk", help="folder of whole-desk drawings (render.py --scene desk: NNNNN.jpg + NNNNN.json)")
    ap.add_argument("out", help="output .npz")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--threads", type=int, default=3, help="OpenCV threads (default 3)")
    return ap.parse_args()


def degrade(im, rng):
    """Phone-like softening: blur, gamma and gain, noise, JPEG 50-92."""
    import cv2

    sigma = rng.uniform(0, 1.3)
    if sigma > 0.15:
        im = cv2.GaussianBlur(im, (0, 0), sigma)
    f = im.astype(np.float32) / 255.0
    f = np.clip(f ** rng.uniform(0.8, 1.25) * rng.uniform(0.85, 1.15), 0, 1) * 255.0
    f = np.clip(f + rng.normal(0, rng.uniform(0, 4), f.shape), 0, 255).astype(np.uint8)
    ok, buf = cv2.imencode(".jpg", f, [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(50, 93))])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)


def columns(rect):
    """A BGR picture treated as the cut abacus -> its four column pictures."""
    import cv2

    return common.columns_from_cut(cv2.resize(rect, (common.CUT_W, common.CUT_H), interpolation=cv2.INTER_AREA))


def texture(rng):
    """A made-up 300x400 grey picture, one of six kinds."""
    import cv2

    h, w = common.CUT_H, common.CUT_W
    kind = rng.integers(0, 6)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    if kind == 0:  # flat with a gradient
        a = rng.uniform(0, 2 * np.pi)
        g = np.cos(a) * xx + np.sin(a) * yy
        g = (g - g.min()) / (g.max() - g.min() + 1e-6)
        im = rng.uniform(20, 235) + (g - 0.5) * rng.uniform(0, 120)
    elif kind == 1:  # smooth noise at a random scale
        s = int(rng.integers(3, 40))
        n = rng.uniform(0, 255, (h // s + 2, w // s + 2)).astype(np.float32)
        im = cv2.resize(n, (w, h), interpolation=cv2.INTER_CUBIC)
    elif kind == 2:  # stripes
        a = rng.uniform(0, np.pi)
        period = rng.uniform(6, 90)
        im = 127 + rng.uniform(20, 110) * np.sin((np.cos(a) * xx + np.sin(a) * yy) * 2 * np.pi / period
                                                 + rng.uniform(0, 6))
    elif kind == 3:  # blobs and boxes
        im = np.full((h, w), rng.uniform(30, 220), np.float32)
        for _ in range(int(rng.integers(2, 14))):
            c = (int(rng.integers(0, w)), int(rng.integers(0, h)))
            v = float(rng.uniform(0, 255))
            if rng.random() < 0.5:
                axes = (int(rng.integers(5, 90)), int(rng.integers(5, 90)))
                cv2.ellipse(im, c, axes, float(rng.uniform(0, 180)), 0, 360, v, -1)
            else:
                cv2.rectangle(im, c, (c[0] + int(rng.integers(8, 160)), c[1] + int(rng.integers(8, 160))), v, -1)
    elif kind == 4:  # a grid of dark marks on light (keyboard, paper, print)
        im = np.full((h, w), rng.uniform(140, 240), np.float32)
        px, py = int(rng.integers(8, 40)), int(rng.integers(8, 40))
        for y in range(0, h, py):
            for x in range(0, w, px):
                if rng.random() < 0.7:
                    shade = float(rng.uniform(10, 120))
                    cv2.rectangle(im, (x + 2, y + 2), (x + px - 3, y + py - 3), shade, -1 if rng.random() < 0.6 else 1)
    else:  # fine noise
        im = rng.normal(rng.uniform(40, 200), rng.uniform(5, 60), (h, w))
    im = np.clip(im, 0, 255).astype(np.uint8)
    return cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)


def main():
    import cv2

    args = parse_args()
    common.cap_opencv(args.threads)
    rng = np.random.default_rng(args.seed)
    X, pic, kind = [], [], []

    def add(rect, source, k):
        for c in columns(degrade(rect, rng)):
            X.append(c)
            pic.append(source)
            kind.append(k)

    files = sorted(Path(args.desk).glob("*.jpg"), key=str)
    # skip a drawing whose .json is missing or was cut short (a render stopped mid-write)
    files = [f for f in files if f.with_suffix(".json").exists() and f.with_suffix(".json").stat().st_size > 50]
    if not files:
        raise SystemExit(f"no desk drawings (NNNNN.jpg with its .json) in {args.desk}")
    for pi, f in enumerate(files):
        im = cv2.imread(str(f))
        H, W = im.shape[:2]
        meta = json.loads(f.with_suffix(".json").read_text())
        outer = np.array(meta["outer"]) * [W, H]
        ax0, ay0 = outer[:, 0].min(), outer[:, 1].min()  # the abacus's box in the picture
        ax1, ay1 = outer[:, 0].max(), outer[:, 1].max()

        for _ in range(PER_DRAWING):  # kind 0: most or all of the picture
            w = rng.uniform(0.6, 1.0) * W
            h = rng.uniform(0.6, 1.0) * H
            x = rng.uniform(0, W - w)
            y = rng.uniform(0, H - h)
            if (ax1 - ax0) / w > STRICT_SPAN:  # this would be close to a real (loose) abacus cut
                w, h, x, y = W, H, 0, 0
            add(im[int(y):int(y + h), int(x):int(x + w)], pi, 0)

        made = 0
        while made < PER_DRAWING:  # kind 1: a rectangle that is (almost) not the abacus
            w = rng.uniform(0.12, 0.6) * W
            h = w * rng.uniform(0.9, 2.2)
            if h >= H:
                continue
            x = rng.uniform(0, W - w)
            y = rng.uniform(0, H - h)
            overlap = max(0, min(x + w, ax1) - max(x, ax0)) * max(0, min(y + h, ay1) - max(y, ay0))
            if overlap / (w * h) > STRICT_OVERLAP:
                continue
            add(im[int(y):int(y + h), int(x):int(x + w)], pi, 1)
            made += 1

    for ti in range(TEXTURES):  # kind 2
        add(texture(rng), len(files) + ti, 2)

    X = np.array(X, np.uint8)
    pic = np.array(pic)
    kind = np.array(kind)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(args.out, X=X, pic=pic, kind=kind)
    print(f"not-abacus column pictures {X.shape[0]} from {len(files)} desk drawings; by kind {np.bincount(kind).tolist()}")
    sheet = str(Path(args.out).with_suffix("")) + "-sheet.png"
    cv2.imwrite(sheet, np.hstack([X[i] for i in rng.choice(len(X), min(24, len(X)), replace=False)]))
    print(f"sheet: {sheet}")


if __name__ == "__main__":
    main()
