# Column Classifier Training

Trains the TensorFlow.js abacus column digit classifier using real images collected from production.

## Overview

Training data is collected automatically when users practice with vision mode enabled:

- When a student answers correctly with vision enabled, column images are saved
- Images are 64×128 grayscale PNGs, organized by digit (0-9)
- Collection happens in the background without interrupting practice

## Quick Start

```bash
# 1. Sync training data from production
./scripts/sync-training-data.sh

# 2. Python environment (the app's Train button builds the same one in
#    data/vision-training/.venv: python3.11 -m venv, then pip)
python3.11 -m venv .venv && .venv/bin/pip install tensorflow tensorflowjs \
  -r scripts/train-column-classifier/requirements.txt

# 3. Train; exports the TensorFlow.js model into --output-dir as well
python scripts/train-column-classifier/train_model.py --output-dir ./data/vision-training/models/column-classifier/mine
```

`requirements.txt` pins `ydf<0.14` and `setuptools<81`: without them
`import tensorflowjs` fails (protobuf 6 vs 5, missing `pkg_resources`) and
training quietly skips the browser export (`tfjs_exported: false`).

## Checking a recipe (run these before trusting a change)

```bash
# Guard: augmentation keeps a 0-1 picture a picture (exit 1 on failure)
python scripts/train-column-classifier/test_augmentation.py --data-dir ./data/vision-training/collected

# Grouped 5-fold report over capture sittings, with the 3-nearest-neighbour
# floor on the same folds (about 3 minutes per recipe on an M4 Max)
python scripts/train-column-classifier/evaluate.py --data-dir ./data/vision-training/collected
python scripts/train-column-classifier/evaluate.py --data-dir DIR --arch cnn,cnn-large,transfer --augmentation fixed,none

# A trained folder: Keras on the test part it recorded, then the same crops
# through the browser's classifier code (src/lib/vision/columnClassifier.ts) in Node.
# Fails if accuracy differs by more than a point or fewer than 99 % of crops agree.
python scripts/train-column-classifier/evaluate.py --data-dir DIR --model-dir MODEL --json-out /tmp/keras.json
npx tsx scripts/train-column-classifier/check-browser-path.ts --model-dir MODEL --data-dir DIR --compare /tmp/keras.json
```

### Held-out means held-out sittings

The capture wizard saves a frame about every 1.4 s while a number is held up,
and the same number is often still showing after a pause of 5 to 20 s, so
pictures close in time are near copies. Splitting per picture, or at short
pauses, puts copies of the scored pictures in training. `capture_groups()` in
`train_model.py` makes one group per practice session and one per wizard
sitting (cut wherever frames are more than 60 s apart).

`split_parts()` splits by those groups three ways, deterministic for `--seed`:

- **train**;
- **validation** (`--validation-split`, default 0.2): steers training only,
  through early stopping and learning-rate drops. The per-epoch `val_*` fields
  in `epoch` events are measured on this part;
- **test** (`--test-split`, default 0.2): nothing in training sees it.
  `final_accuracy`, `heaven_accuracy`, `earth_accuracy`, `final_loss` and the
  added `per_digit_accuracy`, `confusion_matrix`, `worst_pairs`,
  `per_source_accuracy`, `per_number_accuracy` and `consecutive_frames` in the
  `complete` event all come from it.

`evaluate.py` builds every fold with the same function (the scored fold is the
test part). With too few groups the split falls back to per picture; the
status and complete events then say `"split": "picture"` (otherwise
`"group"`), and `evaluate.py` warns that its figures are not held out. Both
also report any digit missing from the validation or test part.

Training writes the split to `heldout/split.json` in the model folder (seed,
group rule, validation and test file names). It sits in a subfolder because
the model routes serve only plain `.json` / `.bin` files directly in a model
folder (see "Serving a model"), and the file names carry player and session
id prefixes. `evaluate.py --model-dir`
scores exactly the recorded test files and refuses (exit 1, no number) when
the record or any of its files is missing.

`consecutive_frames` counts runs of the same column in frames no more than
5 s apart. Wizard frames are ~1.4 s apart and live frames 0.2 s, so the live
rate of a misread lasting three frames will be higher.

With few, mixed sittings sklearn's `StratifiedGroupKFold` uses the seed only to
break ties, so on this data seeds 42 and 7 give the same folds; the seed still
changes weight initialisation and augmentation.

### Measurements (2,778 crops, 35 sittings, one abacus, one room; 2026-11-29)

Chosen recipe (cnn, augmentation fixed), grouped 5-fold by sitting:

| | Seed 42 | Seed 7 |
|---|---|---|
| Digit per column (3-NN floor: 91.3) | 92.1 | 92.3 |
| Wizard / practice | 89.8 / 98.6 | 90.3 / 98.3 |
| Heaven / earth | 99.2 / 92.7 | 99.6 / 92.5 |
| Whole numbers, wizard / practice | 84.3 / 96.6 | 86.9 / 95.5 |
| Misread lasting 3 frames in a row | 5.9 % of windows | 6.4 % |
| Worst pairs | 2→3 75, 3→2 35, 4→3 23 | 2→3 77, 3→2 61, 4→3 20 |

Held out by sitting, the model is only about one point above the 3-NN floor.
The earlier 5 s-burst split gave 96.0 / 92.6, inflated by the same number
showing on both sides of the split. Errors are wizard sittings with
unfamiliar light and angle; practice reads at 98 %+.

A model trained with the defaults (split 1,778 / 476 / 524 crops over
20 / 10 / 5 sittings) read 99.0 % of its test part (wizard 100, practice 97.3)
in Keras and 99.0 % through the browser path, with the same digit on 524 of 524
crops. That test part is one fold of five and an easy one (fold 0 above); the
cross-validation is the figure to plan with.

The recipe comparison below was measured on that earlier 5 s-burst split, so
its numbers are optimistic. The order between recipes is what it shows:

| Recipe | Digit (5 s bursts, seed 42 / 7) | Parameters |
|---|---|---|
| Before: frozen MobileNetV2 + 0-255 brightness bug | 33.4 / – | 0.57M |
| transfer, augmentation fixed | 61.7 / – | 0.57M |
| cnn-large, augmentation fixed | 94.9 / 93.3 | 2.2M |
| cnn, no augmentation | 93.3 / 93.1 | 0.2M |
| **cnn, augmentation fixed (default)** | **96.0 / 92.6** | 0.2M |

The CNN rows are within noise of each other; the small CNN is the default for
its size. The transfer model loses because global pooling discards bead
position, and fixing the augmentation alone does not rescue it.

## Training on drawn pictures

[`drawn/`](drawn/README.md) holds a second recipe: a reader trained only on
pictures drawn in Blender from the Studio's 3D abacus model, with a small
"is this an abacus column?" head that makes it say "unsure" on pictures that
are not a properly cut abacus. Real pictures are used only to score it. The
published run of its base reader reads 98.5 % of the 2,778 real column
pictures, but that is one good run: runs range 97.2 to 98.6 %, and the same
command gave 97.2 and 98.4 %. The steps, times and limits are in its README.

## Model Architecture

Two heads on one trunk: heaven bead (sigmoid, 1 = active) and earth beads
(softmax over 0-4); digit = heaven x 5 + earth.

```
Input: 128x64x1 grayscale, 0-1
4 x [Conv2D 3x3 (16, 32, 64, 64) + BatchNorm + ReLU + MaxPool 2x2]  -> 8x4x64
Dropout 0.25, Flatten (keeps where each bead sits), Dense 64 + Dropout 0.4
Heaven head: Dense 64 -> Dense 1 sigmoid
Earth head:  Dense 64 -> Dense 5 softmax
```

About 200k parameters; the TensorFlow.js export (float32, no quantization) is
0.78 MB. `--arch cnn-large` and `--arch transfer` build the two earlier models
for comparison.

Augmentation (`AUGMENTATION` in `train_model.py`): rotation +-3 degrees,
shift +-5 %, zoom +-8 %, brightness +-0.15 and contrast +-25 %, the last two
with `value_range=(0, 1)`. Keras's default is 0-255; on a 0-1 picture that
default made almost every training picture black or blown out.

## Data Collection

Training data is collected by:

- `POST /api/vision-training/collect` - saves column images when answer is correct
- Images stored in `data/vision-training/collected/{digit}/*.png`

View collected data at `/vision-training` in the app.

### Filename Format

```
{timestamp}_{playerId}_{sessionId}_col{index}_{uuid}.png
```

Example: `1736112345678_abc12345_def67890_col2_a1b2c3d4.png`

## Directory Structure

```
data/vision-training/collected/
├── 0/
│   ├── 1736112345678_abc12345_def67890_col0_a1b2c3d4.png
│   └── ...
├── 1/
├── 2/
├── ...
└── 9/
```

## Image Specifications

- **Dimensions**: 64×128 pixels (width × height)
- **Format**: Grayscale PNG (stored as RGBA with R=G=B)
- **Classes**: 10 (digits 0-9), learned as heaven (2) × earth (5)
- **Source**: Real abacus photos from vision mode

## Training the Model

```bash
# Train with default settings
python scripts/train-column-classifier/train_model.py

# Specify data directory
python scripts/train-column-classifier/train_model.py --data-dir ./data/vision-training/collected

# Adjust epochs
python scripts/train-column-classifier/train_model.py --epochs 50
```

## Files

- `train_model.py` - Python training script (and the split, augmentation and report helpers)
- `evaluate.py` - grouped held-out report; `--model-dir` for one trained folder
- `test_augmentation.py` - augmentation range guard
- `test_batches.py` - the trainer gets the pictures it was given, bytes or floats
- `check-browser-path.ts` - runs a trained export through the browser classifier code in Node
- `drawn/` - the drawn-picture recipe (render, cut, train, score, export); see its README
- `requirements.txt` - Python dependencies
- `../sync-training-data.sh` - Script to pull data from production

## Requirements

- Python 3.8+
- TensorFlow 2.x
- tensorflowjs (for model conversion)

## Workflow

1. **Collect**: Users practice with vision mode → images auto-saved on prod
2. **Sync**: Run `sync-training-data.sh` to pull images to dev machine
3. **Review**: Check `/vision-training` page to view/filter collected data
4. **Check**: Run `evaluate.py` when the recipe or the data changes a lot
5. **Train**: Run `train_model.py` (it exports the TensorFlow.js model itself)
6. **Serve**: activate it in the app, or publish it from a laptop (below)

## Serving a model

Models stay where training writes them, `data/vision-training/models/<type>/<id>/`
(in production that is the shared volume from the NAS). The served one is named
by `data/vision-training/models/<type>/active.json` (`{ id, activatedAt }`),
written atomically. Activating a session in `/vision-training` writes it first,
then the database flag; the sessions page offers Activate on every session the
pointer does not name. A training run whose export is incomplete is recorded
but not activated, and its result says so.

Production's models folder is written only by publishing from a laptop; the
app there never trains or activates. An admin who presses Activate on
production gets a plain refusal rather than a crash: "Model files not found"
(404, with the missing files) when the folder is not there, or "This server's
models folder is written only by publishing…" (409) when the pointer cannot be
written.

The browser asks `GET /api/vision/models/<type>/active` (404 = no model: manual
mode), then loads `/api/vision/models/<type>/<id>/model.json`; the weights resolve
beside it. Only plain-named `.json` / `.bin` files directly in the model folder
are served, so `heldout/` never is. Nothing is copied into `public/`.

The marker-free frame finder (type `frame-finder`, Gitea #62) is served the
same way, but its folder's entry is `finder.json` (threshold, and the two
networks' model files and input sizes; `src/lib/vision/frameFinderManifest.ts`)
beside two graph models and their weights. The phone loads it in
`src/lib/vision/frameFinderNets.ts`.

The column counter (type `column-counter`, Gitea #68, #70) is one graph model
named by `model.json`, with `counter.json` beside it naming its class head's
classes (a kind and a count each: Studio 3..21, soroban 9..27), its side margin
and its width ceiling (`src/lib/vision/columnCounter.ts` parseCounterSpec); a
folder without `counter.json` is counter c1. A column reader's folder may hold
`soroban-cut.json` (`{ "version": 1, "depth": [V0, V1] }`), the depth span of
the virtual quad a soroban is cut on, which the reader was taught at
(`src/lib/vision/sorobanCut.ts`); without it, 0..1. Folders for all three types
are written by `drawn/export_graph_models.py`, which also leaves made-up inputs
and their Keras outputs in `heldout/compare.json`;
`check-graph-export.ts <folder>` runs the converted models on them in
TensorFlow.js and compares.

From a laptop to production (uploads the top-level `*.json` / `*.bin` into
folders readable and searchable by everyone, then switches `active.json` with an
atomic rename on the far side). An id is published once: browsers cache a
model's files for a year, so an id that already exists there is refused, and
training defaults to a fresh `local-<date>-<time>` id per run. Every weight file
`model.json` names must be present first.

```bash
scripts/publish-vision-model.sh --dry-run column-classifier sitting-split-cnn-20261129
scripts/publish-vision-model.sh column-classifier sitting-split-cnn-20261129
scripts/publish-vision-model.sh --no-activate column-classifier ID   # upload only
scripts/publish-vision-model.sh --activate-only column-classifier ID # serve an id already there
```

Check what a running server serves, through the same code the browser uses:

```bash
npx tsx scripts/train-column-classifier/check-browser-path.ts --base-url http://localhost:3000 \
  --data-dir DIR --compare /tmp/keras.json
```
