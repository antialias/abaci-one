#!/usr/bin/env python3
"""Export the camera's networks for the browser (Gitea #62, #68, #70): a frame finder, a column
counter or a column reader, each into the model folder the publish script sends
(data/vision-training/models/<type>/<id>/), with the small json files the app reads beside them.

  finder   finder.json + find-model.json/find.bin + refine-model.json/refine.bin. The refine net is
           cut before its SoftPlace layer (the phone computes that place itself:
           frameFinder.ts softPlace), so it gives the 32 x 32 probabilities.
  counter  model.json + weights, and counter.json: the class head's classes, the side margin and
           the width estimate's ceiling (columnCounter.ts parseCounterSpec), from the counter's
           nets module (counter/nets2.py: CLASSES, MX_MM).
  reader   model.json + weights, and soroban-cut.json: the depth span of the virtual quad the
           reader was taught on (sorobanCut.ts parseSorobanCut).

Each export also writes heldout/compare.json: a few made-up inputs (seeded noise, stripes and
gradients, no picture) with the Keras outputs for them, which check-graph-export.ts compares
the converted graph models against. heldout/ is never served or published.

Graph models through the repo trainer's export_to_tfjs (SavedModel, then the TF.js converter,
float32 weights). An existing folder is refused: a published id never changes.

usage (from apps/web, with the training venv's python):
  python scripts/train-column-classifier/drawn/export_graph_models.py finder ID \\
      --find FIND.keras --refine REFINE.keras --threshold-json FIND.threshold.json --nets finder/nets.py
  python scripts/train-column-classifier/drawn/export_graph_models.py counter ID \\
      --model c2.keras --nets counter/nets2.py --max-width-mm 760
  python scripts/train-column-classifier/drawn/export_graph_models.py reader ID \\
      --model column-classifier.keras --depth 0 1
  npx tsx scripts/train-column-classifier/check-graph-export.ts data/vision-training/models/<type>/<id>
"""

import argparse
import contextlib
import importlib.util
import io
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np

import common

ID_RULE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
TYPES = {"finder": "frame-finder", "counter": "column-counter", "reader": "column-classifier"}


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("kind", choices=sorted(TYPES))
    ap.add_argument("id")
    ap.add_argument("--model", help="counter or reader: the .keras file")
    ap.add_argument("--find", help="finder: the find net's .keras")
    ap.add_argument("--refine", help="finder: the refine net's .keras")
    ap.add_argument("--threshold-json", help="finder: the json holding its 'abacus here' threshold")
    ap.add_argument("--nets", help="finder or counter: the Python module defining its custom layers and classes")
    ap.add_argument("--max-width-mm", type=float, default=None, help="counter: the width estimate's ceiling")
    ap.add_argument("--depth", type=float, nargs=2, default=None, help="reader: the soroban cut's depth span")
    ap.add_argument("--source", default="", help="a line saying where the networks came from")
    ap.add_argument("--samples", type=int, default=3, help="made-up inputs in heldout/compare.json")
    ap.add_argument("--samples-npz", default=None,
                    help="reader: also this many column cuts from an .npz's X (k, 128, 64) uint8 (read from its "
                         "first 4096, never copied anywhere but heldout/), so the abacus head says yes")
    ap.add_argument("--threads", type=int, default=2)
    return ap.parse_args()


def load_module(path):
    spec = importlib.util.spec_from_file_location(Path(path).stem, path)
    mod = importlib.util.module_from_spec(spec)
    sys.path.insert(0, str(Path(path).parent))
    spec.loader.exec_module(mod)
    return mod


def made_up_inputs(shape, count, seed):
    """Seeded inputs 0-255 (uint8): noise, vertical stripes over a gradient, and blocks."""
    rng = np.random.default_rng(seed)
    h, w, c = shape
    out = []
    for i in range(count):
        kind = i % 3
        if kind == 0:
            x = rng.integers(0, 256, (h, w, c))
        elif kind == 1:
            yy, xx = np.mgrid[:h, :w]
            g = 255 * (yy / max(h - 1, 1)) * 0.6 + 60 * (np.sin(xx / rng.uniform(2, 6)) > 0)
            x = np.repeat(g[..., None], c, 2) + rng.normal(0, 8, (h, w, c))
        else:
            x = np.kron(rng.integers(0, 256, (max(h // 8, 1), max(w // 8, 1), c)), np.ones((8, 8, 1)))[:h, :w]
            x = np.pad(x, ((0, h - x.shape[0]), (0, w - x.shape[1]), (0, 0)), mode="edge")
        out.append(np.clip(x, 0, 255).astype(np.uint8))
    return np.stack(out)


def npz_rows(path, count, first=4096):
    """`count` rows spread over the first `first` of an .npz's X, read without loading the rest."""
    import zipfile

    with zipfile.ZipFile(path) as z, z.open("X.npy") as f:
        version = np.lib.format.read_magic(f)
        shape, fortran, dtype = np.lib.format._read_array_header(f, version)
        if fortran or dtype != np.uint8:
            raise SystemExit(f"{path}: X is not C-ordered uint8")
        row = int(np.prod(shape[1:]))
        k = min(first, shape[0])
        x = np.frombuffer(f.read(k * row), np.uint8).reshape((k,) + tuple(shape[1:]))
    return x[np.linspace(0, k - 1, count).astype(int)]


def export_graph(tf, T, model, out_dir, json_name, bin_name):
    """One Keras model -> out_dir/json_name + out_dir/bin_name (a TF.js graph model, float32)."""
    with tempfile.TemporaryDirectory() as tmp:
        keras_path = Path(tmp) / "model.keras"
        model.save(keras_path)
        conv = Path(tmp) / "tfjs"
        with contextlib.redirect_stdout(io.StringIO()):
            T.export_to_tfjs(model, str(keras_path), str(conv), use_json=False)
        mj = json.loads((conv / "model.json").read_text())
        if mj.get("format") != "graph-model":
            raise SystemExit(f"export gave {mj.get('format')!r}, not a graph model")
        bins = [p for g in mj["weightsManifest"] for p in g["paths"]]
        data = b"".join((conv / p).read_bytes() for p in bins)
        (out_dir / bin_name).write_bytes(data)
        weights = [w for g in mj["weightsManifest"] for w in g["weights"]]
        mj["weightsManifest"] = [{"paths": [bin_name], "weights": weights}]
        (out_dir / json_name).write_text(json.dumps(mj))


def compare_entry(model, file, inputs, scale):
    outs = model.predict(inputs.astype(np.float32) * scale, verbose=0)
    outs = outs if isinstance(outs, (list, tuple)) else [outs]
    return {
        "model": file,
        "shape": list(inputs.shape[1:]),
        "scale": scale,
        "inputs": [x.ravel().tolist() for x in inputs],
        "outputs": [[np.asarray(o[i], np.float32).ravel().tolist() for o in outs] for i in range(len(inputs))],
    }


def main():
    args = parse_args()
    if not ID_RULE.match(args.id):
        raise SystemExit(f"{args.id!r} is not a publishable id")
    out = common.DATA_DIR / "models" / TYPES[args.kind] / args.id
    if out.exists():
        raise SystemExit(f"{out} already exists: a published id never changes; choose a new id")
    tf = common.setup_tensorflow(args.threads)
    T = common.trainer()
    import keras

    compare = []
    staging = out.parent / f".{args.id}.export-tmp"
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir(parents=True)
    try:
        if args.kind == "finder":
            load_module(args.nets)  # registers the refine net's SoftPlace layer
            find = keras.models.load_model(args.find, compile=False)
            refine = keras.models.load_model(args.refine, compile=False)
            cut = keras.Model(refine.input, refine.get_layer(index=-1).input)
            if refine.layers[-1].__class__.__name__ != "SoftPlace":
                raise SystemExit("the refine net does not end in SoftPlace")
            threshold = float(json.loads(Path(args.threshold_json).read_text())["threshold"])
            export_graph(tf, T, find, staging, "find-model.json", "find.bin")
            export_graph(tf, T, cut, staging, "refine-model.json", "refine.bin")
            fin, rin = list(find.input_shape[1:]), list(cut.input_shape[1:])
            manifest = {
                "version": 1,
                "threshold": threshold,
                "weights": "f32",
                "source": args.source or f"{Path(args.find).stem} + {Path(args.refine).stem} (refine cut before SoftPlace)",
                "find": {"model": "find-model.json", "input": fin},
                "refine": {"model": "refine-model.json", "input": rin},
            }
            (staging / "finder.json").write_text(json.dumps(manifest, indent=1) + "\n")
            compare.append(compare_entry(find, "find-model.json", made_up_inputs(fin, args.samples, 1), 1.0))
            compare.append(compare_entry(cut, "refine-model.json", made_up_inputs(rin, args.samples, 2), 1.0))
        elif args.kind == "counter":
            nets = load_module(args.nets)
            model = keras.models.load_model(args.model, compile=False)
            classes = [[k, int(n)] for k, n in nets.CLASSES]
            if model.output_shape[-1] != nets.HM + len(classes) + 1:
                raise SystemExit(f"the counter gives {model.output_shape[-1]} numbers, not {nets.HM} + {len(classes)} + 1")
            if args.max_width_mm is None:
                raise SystemExit("--max-width-mm: the counter's width ceiling (nets2.est_width_mm's clip)")
            export_graph(tf, T, model, staging, "model.json", "group1-shard1of1.bin")
            spec = {"version": 1, "classes": classes, "marginXMm": float(nets.MX_MM),
                    "maxWidthMm": float(args.max_width_mm)}
            (staging / "counter.json").write_text(json.dumps(spec) + "\n")
            compare.append(compare_entry(model, "model.json", made_up_inputs(list(model.input_shape[1:]), args.samples, 3), 1.0))
        else:
            if args.depth is None:
                raise SystemExit("--depth V0 V1: the soroban cut's depth span the reader was taught on")
            model = keras.models.load_model(args.model, compile=False)
            export_graph(tf, T, model, staging, "model.json", "group1-shard1of1.bin")
            v0, v1 = args.depth
            (staging / "soroban-cut.json").write_text(json.dumps({"version": 1, "depth": [v0, v1]}) + "\n")
            inputs = made_up_inputs(list(model.input_shape[1:]), args.samples, 4)
            if args.samples_npz:
                inputs = np.concatenate([inputs, npz_rows(args.samples_npz, args.samples)[..., None]])
            compare.append(compare_entry(model, "model.json", inputs, 1 / 255))
        (staging / "heldout").mkdir()
        (staging / "heldout" / "compare.json").write_text(json.dumps({"models": compare}))
        staging.rename(out)
    finally:
        if staging.exists():
            shutil.rmtree(staging)
    print(f"exported to {out}: {sorted(p.name for p in out.iterdir() if p.is_file())}")


if __name__ == "__main__":
    main()
