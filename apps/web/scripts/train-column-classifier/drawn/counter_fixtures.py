#!/usr/bin/env python3
"""Numbers for the phone's counter and soroban-cut ports (Gitea #70), from the Python they port.

Writes src/lib/vision/__tests__/fixtures/counter-parity.json: only numbers made here (quads, made-up
network outputs and what the Python makes of them), never a picture or a label.

  - straighten: est_width_mm and canvas_map for counter c1 (counter/nets.py) and c2 (counter/nets2.py)
  - read: a c2 output -> its top class, p, the heatmap's peaks, the accept rule, nets2.slots, x_to_u
    and cut_soroban1.row_fit (the rod row, shares of the quad)
  - virtual: cut_soroban1.virtual_quad for a rod row at depth spans 0..1 and -0.12..1.17

usage (from apps/web; needs numpy and opencv, no TensorFlow):
  python scripts/train-column-classifier/drawn/counter_fixtures.py [--studio2 ~/abaci-vision-data/derived/studio2]
"""

import argparse
import importlib.util
import json
import os
import sys
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parents[3] / "src/lib/vision/__tests__/fixtures/counter-parity.json"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def f32list(a):
    return [float(v) for v in np.asarray(a, np.float32).ravel()]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--studio2", default=os.path.expanduser("~/abaci-vision-data/derived/studio2"))
    S2 = Path(ap.parse_args().studio2)
    sys.path.insert(0, str(S2 / "slots"))
    sys.path.append(str(S2 / "finder"))
    N1 = load("nets1", S2 / "counter/nets.py")
    N2 = load("nets2", S2 / "counter/nets2.py")
    CS = load("cut_soroban1", S2 / "slots/cut_soroban1.py")
    rng = np.random.default_rng(70)

    quads = [
        # a Studio abacus square on, a wide soroban tilted back, one turned, one past 760 mm
        [[120, 560], [420, 560], [420, 660], [120, 660]],
        [[40, 590], [690, 560], [700, 700], [25, 735]],
        [[90, 500], [610, 620], [560, 760], [60, 640]],
        [[5, 600], [715, 600], [716, 615], [4, 615]],
    ]
    straighten = []
    for q in quads:
        q32 = np.float32(q)
        row = {"quad": f32list(q32)}
        for tag, N in (("c1", N1), ("c2", N2)):
            w = N.est_width_mm(q32)
            row[tag] = {"wmm": w, "map": [float(v) for v in N.canvas_map(q32, w).ravel()]}
        straighten.append(row)

    reads = []
    cases = [("soroban", 13), ("soroban", 27), ("soroban", 9), ("studio", 7), ("studio", 21), ("soroban", 23)]
    for c, (kind, n) in enumerate(cases):
        q32 = np.float32(quads[1 + c % 3])
        wmm = N2.est_width_mm(q32)
        # n slot lines evenly spaced across the quad (a little off its own layout), as heat logits
        u = (np.arange(n) + 0.5) / n * rng.uniform(0.97, 1.01) + rng.uniform(-0.01, 0.01)
        x = N2.u_to_x(u, wmm) + rng.normal(0, 0.4, n)
        centres = np.arange(N2.HM) * N2.STRIDE + 0.5
        heat = np.full(N2.HM, -6.0)
        for xi in x:
            heat = np.maximum(heat, 8 * np.exp(-((centres - xi) / N2.STRIDE) ** 2 / 2) - 6 + rng.normal(0, 0.05, N2.HM))
        logits = rng.normal(0, 1, N2.NCLS)
        logits[N2.CLS[(kind, n)]] += [9, 9, 9, 4, 9, 9][c]           # the 4th is not sure (p < 0.95)
        out = np.float32(np.concatenate([heat, logits]))
        h, p = N2.decode(out)
        pk = N2.peaks(h, 0.5)
        top = int(np.argmax(p))
        sure = top != N2.REJECT and p[top] >= 0.95 and N2.CLASSES[top][1] == len(pk)
        row = {"quad": f32list(q32), "wmm": wmm, "out": f32list(out), "top": top, "p": float(p[top]),
               "peaks": f32list(pk), "sure": bool(sure)}
        if sure:
            k_, n_ = N2.CLASSES[top]
            xs = N2.slots(n_, pk, q32, wmm, k_)
            a, b = CS.row_fit(N2.x_to_u(xs, wmm))
            row.update(kind=k_, count=n_, slots=f32list(xs), a=float(a), b=float(b))
        reads.append(row)

    virtual = []
    for q, (a, b, n) in zip(quads[1:], [(0.04, 0.072, 13), (0.02, 0.0365, 27), (0.06, 0.1, 9)]):
        q32 = np.float32(q)
        row = {"quad": f32list(q32), "a": a, "b": b, "n": n, "spans": []}
        for v0, v1 in ((0.0, 1.0), (-0.12, 1.17)):
            CS.V0, CS.V1 = v0, v1
            row["spans"].append({"depth": [v0, v1], "corners": f32list(CS.virtual_quad(q32, a, b, n))})
        virtual.append(row)

    meta = {
        "about": "made by scripts/train-column-classifier/drawn/counter_fixtures.py from counter/nets.py, "
                 "counter/nets2.py and slots/cut_soroban1.py; numbers only",
        "c2_classes": [list(c) for c in N2.CLASSES],
        "c2_mx_mm": N2.MX_MM,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"meta": meta, "straighten": straighten, "reads": reads, "virtual": virtual}) + "\n")
    print(OUT, "reads sure:", [r["sure"] for r in reads])


if __name__ == "__main__":
    main()
