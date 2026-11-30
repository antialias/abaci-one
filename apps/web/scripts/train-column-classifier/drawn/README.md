# A camera reader trained on drawn abacus pictures

The column reader (two heads: heaven bead, earth beads; see `../README.md`)
can be trained without a single real picture. Every training picture here is
drawn in Blender from the app's own 3D-printable abacus model
(`public/scad/abacus.scad`), with random digits, colours, desk, light and
camera. Real pictures are used only to score the result.

A small extra head answers "is this an abacus column at all?" and pulls the
reading toward "unsure" when it is not, so a frame the phone cut badly, or a
picture of the desk, comes out with low confidence instead of a confident
wrong number. The saved model still has the same two outputs, so the app
loads and uses it with no change.

## Why: the numbers

Scored on the 2,778 real column pictures in `data/vision-training/collected`
(35 sittings, one abacus, one room), none of which the drawn reader ever saw:

| Raw digit accuracy | All 2,778 | Ordinary 2,318 | Badly cut list, 460 |
|---|---|---|---|
| Trained on real pictures, each scored by a model that never saw its sitting (5-fold, seeds 42 / 7) | 92.1 % | 98.7 / 99.2 % | 59.1 / 56.5 % |
| Trained only on drawn pictures (the published base reader: one good run, see below) | 98.5 % | 99.6 % | 93.0 % |

The badly cut list is four capture-wizard sittings whose cut was found to be
wrong. On properly cut pictures the drawn reader is as good as one trained on
real ones; on the badly cut ones it does much better. Why is not established
(the drawings include sloppy cuts on purpose, which is one candidate).

Raw accuracy misleads once a reader can say "unsure": it counts a reading the
app throws away the same as one it shows. `score.py` gives the share of
pictures *accepted* (confidence at or above the floor) and the share *wrong
among those accepted*. For the published drawn reader with the abacus-column
head, model id `drawn-gate-cnn-20261129` (seed 42):

| Real column pictures | Floor 0.5: accepted / wrong among accepted | Floor 0.8 |
|---|---|---|
| Ordinary (2,318) | 99.7 % / 0.35 % | 99.3 % / 0.35 % |
| Badly cut list (460) | 88.9 % / 4.2 % | 78.3 % / 3.1 % |

Without the head, the same base reader accepts 99.1 % of the badly cut ones at
0.5 with 6.4 % of them wrong. Real whole phone frames handed over as if they
were the cut abacus (`score.py --frames DIR --frames-every 4`: every 4th of
6,235 frames, 1,559): a retrained base reader (seed 42, 8,000 pictures,
97.3 % raw) accepted 79 % of them at 0.5, and the same reader with the head
none. The published reader was not scored this way.

Training is noisy: base readers from this renderer read 97.2 to 98.6 % of all
real pictures, and the same command with the same seed gave 97.2 % and
98.4 % on two runs. The published base reader is one good run.

The published base reader was trained on 5,808 column pictures (all cuts of
726 of the 2,100 drawings, a slice made outside these scripts). No option
here picks that slice: step 5 below trains on about 8,000 pictures from 1,000
drawings, so it builds a different reader from the one these numbers describe.
Whether 8,000 or all 16,800 pictures do better is not settled: single runs at
different seeds gave 98.0 % (8,000) and 98.5 % (16,800), inside the noise.

## Steps

Run from `apps/web`, one heavy step at a time (one Blender or one training
process), under `nice -n 19`. The scripts cap TensorFlow's op threads and
OpenCV at 3 by default (`--threads`); the trainer's tf.data input pipeline
keeps its own thread pool, which is not capped. Every script takes `--help`. Outputs default to the git-ignored
`data/vision-training/drawn/`. Times are rough, on an M-series laptop doing
other work.

Python needs the trainer's environment (`../requirements.txt`; OpenCV is in
it). Tools: OpenSCAD (2021.01 works) and Blender (4.4 used; `blender` below is the
Blender binary, e.g. `/Applications/Blender.app/Contents/MacOS/Blender`).

```bash
D=scripts/train-column-classifier/drawn
W=data/vision-training/drawn

# 1. The model's parts: frame4.stl (about a minute), bead.stl, layout.json
python $D/export_parts.py                      # --openscad PATH if not on PATH

# 2. Draw. Abacus pictures: about 1 s each at 16 samples, one seed per folder
#    (the published set: seeds 20, 21, 22 x 700), one after the other.
for s in 20 21 22; do nice -n 19 blender -b -P $D/render.py -- $W/renders/abacus/s$s 700 $s; done
#    Whole-desk pictures for the not-abacus set: the full picture is drawn,
#    so a few seconds each; 150 were used.
nice -n 19 blender -b -P $D/render.py -- $W/renders/desk 150 1 --scene desk

# 3. Cut the abacus pictures into column pictures as the phone does (about a minute for 2,100)
python $D/cut.py $W/renders/abacus $W/abacus-cols.npz

# 4. Not-abacus column pictures (under a minute)
python $D/make_negatives.py $W/renders/desk $W/not-abacus-cols.npz

# 5. Base reader on about 8,000 drawn column pictures (about 6 to 15 minutes).
#    Not the published base reader's 5,808-picture slice (see above); score what you get.
nice -n 19 python $D/train_base.py $W/abacus-cols.npz --seed 42

# 6. The abacus-column head on the frozen base reader (about a minute)
nice -n 19 python $D/add_abacus_head.py $W/models/base-s42/column-classifier.keras \
    $W/abacus-cols.npz $W/not-abacus-cols.npz --seed 42

# 7. Score on real column pictures (seconds); the badly cut list is optional
python $D/score.py $W/models/base-s42/column-classifier.keras $W/models/gated-s42/column-classifier.keras \
    --badly-cut /path/to/badly-cut.json

# 8. Export for the browser under a new dated id (an existing folder is refused),
#    then check the browser path reads what Keras reads: digit AND confidence, on
#    the real pictures and on a sample of not-abacus ones (which exercise the head)
python $D/export_browser.py $W/models/gated-s42/column-classifier.keras --id drawn-gate-cnn-YYYYMMDD \
    --not-abacus $W/not-abacus-cols.npz
M=data/vision-training/models/column-classifier/drawn-gate-cnn-YYYYMMDD
npx tsx scripts/train-column-classifier/check-browser-path.ts --model-dir $M \
    --data-dir data/vision-training/collected --compare $M/heldout/keras-compare.json
```

Publishing the exported folder is `scripts/publish-vision-model.sh` (see
"Serving a model" in `../README.md`).

## What each step writes

| Step | Writes |
|---|---|
| `export_parts.py` | `parts/frame4.stl`, `parts/bead.stl`, `parts/layout.json` (frame size, column pitch, bead travel, mm) |
| `render.py` | `NNNNN.jpg` (640x1138) and `NNNNN.json`: digits, the cut quad's corners and inset, the frame's outer corners, `frame_mm`, camera tilt and distance, sun elevation. `--scene abacus` draws only the region round the frame; `--scene desk` the whole picture |
| `cut.py` | `.npz` with `X` (column pictures, 128x64 uint8), `y`, `pic` (which drawing), `col`, `sloppy`, `meta`. Two cuts per drawing: the first careful, later ones sloppy one time in three |
| `make_negatives.py` | `.npz` with `X`, `pic`, `kind` (0 most of a desk picture cut as if it were the abacus, 1 a patch of desk, 2 made-up texture), and a `-sheet.png` to look at |
| `train_base.py` | `models/base-s<seed>/column-classifier.keras`, `recipe.json` (an existing folder is refused without `--force`) |
| `add_abacus_head.py` | `models/gated-s<seed>/column-classifier.keras`, `recipe.json` (likewise) |
| `score.py` | prints only |
| `export_browser.py` | `model.json` + weights + a copy of the `.keras` in the model folder; `heldout/keras-compare.json` with Keras digits and confidences, and `heldout/not-abacus/*.png` (names real pictures; `heldout/` is never served or published) |

Same seed, same pictures: the renderer draws its scenes from `random.Random(SEED)`
in a fixed order, the cut and the negatives from NumPy's generator with
`--seed`. Training is NOT repeatable: TensorFlow on several CPU threads gives
a different model each run even with the same seed, and the base reader's
raw accuracy on the real pictures moved by more than a point between runs
of the same command (see below). Score every reader you train; do not
assume it matches the published one.

## Scoring a reader

`score.py MODEL.keras ...` reads every real column picture and prints raw
digit accuracy, then accepted / wrong among accepted / wrong and accepted at
floors 0.5 and 0.8 (confidence per column as the browser computes it,
`sqrt(|heaven - 0.5| x 2 x max earth)`). With `--badly-cut LIST.json` (a JSON
list of file names, kept outside the repo since the names carry player and
session ids) those pictures are scored as their own group. With
`--frames DIR` it also hands whole pictures over as if they were the cut
abacus (2 % margins, four columns) and reports how many it would accept;
lower is better there.

Every real picture is held out for a drawn reader. For a reader trained on
real pictures use `evaluate.py`, which scores only the sittings it did not
train on.

## What is not proven

- One abacus (the Studio's printed design, natural frame, dark beads), one
  room and one family's 35 sittings. Another abacus, colour or room is untested.
- The badly cut list is four sittings found to be badly cut; "accepted 88.9 %"
  there means most of those wrong cuts still get read, about 4 % of them wrongly.
- The head was trained on drawn not-abacus pictures only. How it treats a
  hand over the beads, motion blur or a half-moved bead is not measured.
- Few trainings were run, and they are noisy (97.2 to 98.6 %; the same
  command gave 97.2 and 98.4 %). A difference under about a point between two
  readers means nothing.
- The real pictures were not only a test set. They chose the published run
  among several, the renderer (over the later variant), the separate head
  (over teaching the reader itself to say unsure), and probably details such
  as the g squared in the head and the strict negatives. They are a selection
  set, so every number above is somewhat optimistic for new pictures.
- The per-column numbers are not the live rate. A live reading needs several
  frames in a row to agree (`../README.md`, consecutive frames), and the phone
  stream's own cut is a separate step this recipe does not test.
- A later variant of the renderer (1080x1920, more frame colours, speckled
  frames, darker beads) was tried and is not here: readers trained on it read
  97.1 to 97.4 % of the real pictures, no better.
