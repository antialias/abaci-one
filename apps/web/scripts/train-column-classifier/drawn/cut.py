#!/usr/bin/env python3
"""Step 3: cut drawn abacus pictures into column pictures the way the phone does.

For each drawing (render.py --scene abacus): first what a phone's video frame
does to a picture (a little blur, gamma, brightness, sensor noise, a JPEG at
quality 50 to 91), then CUTS cuts of it: the quad the drawing recorded is
warped to 300x400, saved as JPEG 80, trimmed by the phone's margins, split
into four columns, made grey and resized to 64x128. The first cut of every
drawing is careful (corners within 1.2 mm of where the phone marks them); each
later cut is sloppy one time in three (corners 5.5 to 13 mm in, up to 3 mm
off), as a person tapping corners would be.

Writes OUT.npz:
  X       (n, 128, 64) uint8 column pictures
  y       digit of each
  pic     index of the drawing it came from (to split by drawing)
  col     column 0-3, left to right
  sloppy  whether its cut was sloppy
  meta    per drawing: tilt (deg), distance (mm), sun elevation (deg), quad upside down (0/1)

usage (from apps/web):
  python scripts/train-column-classifier/drawn/cut.py data/vision-training/drawn/renders/abacus \
      data/vision-training/drawn/abacus-cols.npz [--cuts 2] [--seed 0] [--blur 1.3]
"""

import argparse
import json
from pathlib import Path

import numpy as np

import common

# render.py's default cut-quad inset (mm from the frame's outer edges), for drawings
# that do not record their own (the original drawings did not).
DEFAULT_QUAD_INSET_MM = (10.7, 8.5)


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("renders", help="folder of drawings (searched recursively for NNNNN.jpg + NNNNN.json)")
    ap.add_argument("out", help="output .npz")
    ap.add_argument("--cuts", type=int, default=2, help="cuts per drawing (default 2)")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--blur", type=float, default=1.3, help="largest Gaussian blur sigma, px (default 1.3)")
    ap.add_argument("--threads", type=int, default=3, help="OpenCV threads (default 3)")
    return ap.parse_args()


def phone_softness(im, rng, max_blur):
    """What a phone's video frame does to a picture."""
    import cv2

    sigma = rng.uniform(0.0, max_blur)
    if sigma > 0.15:
        im = cv2.GaussianBlur(im, (0, 0), sigma)
    gamma = rng.uniform(0.8, 1.25)
    gain = rng.uniform(0.85, 1.15)
    noise = rng.normal(0, rng.uniform(0, 4), im.shape)
    im = np.clip(255 * (im / 255.0) ** gamma * gain + noise, 0, 255).astype(np.uint8)
    ok, buf = cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(50, 92))])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)


def main():
    import cv2

    args = parse_args()
    common.cap_opencv(args.threads)
    rng = np.random.default_rng(args.seed)
    files = sorted(Path(args.renders).rglob("*.jpg"), key=str)
    # skip a drawing whose .json is missing or was cut short (a render stopped mid-write)
    files = [f for f in files if f.with_suffix(".json").exists() and f.with_suffix(".json").stat().st_size > 50]

    X, Y, PIC, COL, SLOPPY, META = [], [], [], [], [], []
    for pi, f in enumerate(files):
        j = json.loads(f.with_suffix(".json").read_text())
        im = cv2.imread(str(f))
        h, w = im.shape[:2]
        fw, fd = j["frame_mm"]
        im = phone_softness(im, rng, args.blur)
        c = j["corners"]
        META.append([j["tilt_deg"], j["dist_mm"], j["sun_el_deg"], float(c["topLeft"]["y"] > c["bottomLeft"]["y"])])
        # frame plane (mm) -> picture (px), from the frame's outer corners
        to_picture = cv2.getPerspectiveTransform(
            np.float32([[0, 0], [fw, 0], [fw, fd], [0, fd]]),
            np.float32([[u * w, v * h] for u, v in j["outer"]]))
        for k in range(args.cuts):
            sloppy = k > 0 and rng.random() < 0.35
            if sloppy:
                qx, qy, wobble = rng.uniform(7, 13), rng.uniform(5.5, 11), 3.0
            else:  # where the phone marks the cut corners: the drawing's own quad inset
                qx, qy = j.get("quad_inset_mm", DEFAULT_QUAD_INSET_MM)
                wobble = 1.2
            quad = np.float32([[qx, fd - qy], [fw - qx, fd - qy], [fw - qx, qy], [qx, qy]])
            quad = quad + rng.uniform(-wobble, wobble, (4, 2)).astype(np.float32)
            src = cv2.perspectiveTransform(quad[None], to_picture)[0]
            dst = np.float32([[0, 0], [common.CUT_W, 0], [common.CUT_W, common.CUT_H], [0, common.CUT_H]])
            cut = cv2.warpPerspective(im, cv2.getPerspectiveTransform(src, dst), (common.CUT_W, common.CUT_H),
                                      flags=cv2.INTER_LINEAR)
            for col, picture in enumerate(common.columns_from_cut(cut)):
                X.append(picture)
                Y.append(j["digits"][col])
                PIC.append(pi)
                COL.append(col)
                SLOPPY.append(sloppy)

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(args.out, X=np.array(X), y=np.array(Y), pic=np.array(PIC), col=np.array(COL),
                        sloppy=np.array(SLOPPY), meta=np.array(META))
    print(f"drawings {len(files)} -> column pictures {len(X)}; per digit {np.bincount(np.array(Y), minlength=10).tolist()}")


if __name__ == "__main__":
    main()
