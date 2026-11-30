#!/usr/bin/env python3
"""Step 1: export the Studio abacus model's parts for the renderer.

From public/scad/abacus.scad (the app's own 3D-printable abacus) with OpenSCAD:

  frame4.stl   the 4-column frame, no ArUco marker pockets, no feet (about a minute)
  bead.stl     one bead
  layout.json  the layout numbers (mm): frame size, column positions, bead travel

usage (from apps/web):
  python scripts/train-column-classifier/drawn/export_parts.py [--out data/vision-training/drawn/parts] [--openscad openscad]
"""

import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path

import common

SCAD = common.APP_DIR / "public" / "scad" / "abacus.scad"
LAYOUT_SCAD = common.HERE / "layout.scad"
LAYOUT_KEYS = ("frame_w", "outer_d", "s_fh", "s_bw", "s_em", "s_cp", "s_elo", "s_ety", "s_ehi",
               "s_hlo", "s_hhi", "s_bl", "s_bd", "mk_c", "bead_proud")
COLUMNS = 4


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(common.WORK_DIR / "parts"), help="folder for the parts")
    ap.add_argument("--openscad", default="openscad", help="OpenSCAD binary (default: openscad on PATH)")
    return ap.parse_args()


def run(cmd):
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True)


def main():
    args = parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    scad = args.openscad

    with tempfile.TemporaryDirectory() as tmp:
        echo = Path(tmp) / "layout.echo"
        run([scad, "-D", f"cols={COLUMNS}", "-D", "show_beads=false", "-D", "show_frame=false",
             "-o", str(echo), str(LAYOUT_SCAD)])
        match = re.search(r"LAYOUT = \[([^\]]*)\]", echo.read_text())
        if not match:
            raise SystemExit(f"no LAYOUT line in OpenSCAD's echo output:\n{echo.read_text()}")
        values = [float(v) for v in match.group(1).split(",")]
    layout = dict(zip(LAYOUT_KEYS, values), cols=COLUMNS)
    (out / "layout.json").write_text(json.dumps(layout, indent=2))
    print(f"layout: {layout}")

    run([scad, "-D", "only=\"bead\"", "-o", str(out / "bead.stl"), str(SCAD)])
    run([scad, "-D", f"cols={COLUMNS}", "-D", "only=\"frame\"", "-D", "show_markers=false",
         "-D", "feet_mode=\"none\"", "-o", str(out / "frame4.stl"), str(SCAD)])
    print(f"parts in {out}")


if __name__ == "__main__":
    main()
