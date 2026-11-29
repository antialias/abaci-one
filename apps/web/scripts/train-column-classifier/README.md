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

# Grouped 5-fold report over bursts, with the 3-nearest-neighbour floor on the
# same folds (about 2 minutes per recipe on an M4 Max)
python scripts/train-column-classifier/evaluate.py --data-dir ./data/vision-training/collected
python scripts/train-column-classifier/evaluate.py --data-dir DIR --arch cnn,cnn-large,transfer --augmentation fixed,none

# A trained folder: Keras on its own held-out bursts, then the same crops
# through the browser's classifier code (src/lib/vision/columnClassifier.ts) in Node
python scripts/train-column-classifier/evaluate.py --data-dir DIR --model-dir MODEL --json-out /tmp/keras.json
npx tsx scripts/train-column-classifier/check-browser-path.ts --model-dir MODEL --data-dir DIR --compare /tmp/keras.json
```

### Held-out means held-out bursts

Pictures arrive in bursts (the capture wizard saves a frame about every
1.4 s while one number is held up), so neighbouring pictures are near copies.
Splitting per picture puts copies of every validation picture in training.
`burst_groups()` in `train_model.py` keeps each practice session whole and cuts
the wizard's stream wherever frames are more than 5 s apart; the train/validation
split and `evaluate.py`'s folds are stratified over those groups, deterministic
for `--seed`. `final_accuracy`, `heaven_accuracy` and `earth_accuracy` in the
`complete` event are measured on the held-out bursts. That event also carries
`per_digit_accuracy`, `confusion_matrix`, `worst_pairs`, `per_source_accuracy`
(wizard, practice), `per_number_accuracy` (frames whose every column was held
out) and `consecutive_frames` (how often a misread lasts three frames in a row
inside a burst; wizard frames are ~1.4 s apart, live frames 0.2 s, so the live
rate will be higher).

### Measurements (2,778 crops, 103 bursts, one abacus, one room; 2026-11-29)

Grouped 5-fold digit accuracy per column, two fold seeds (42 / 7); wizard and practice columns are seed 42:

| Recipe | Digit | Wizard | Practice | Parameters |
|---|---|---|---|---|
| Before: frozen MobileNetV2 + 0-255 brightness bug | 33.4 / – | 27.2 | 51.6 | 0.57M |
| 3-NN floor (16x32 raw pixels) | 90.0 / 89.8 | 87.2 | 98.0 | – |
| transfer, augmentation fixed | 61.7 / – | 56.8 | 76.0 | 0.57M |
| cnn-large, augmentation fixed | 94.9 / 93.3 | 93.9 | 97.9 | 2.2M |
| cnn-large, no augmentation | – / 89.2 | | | 2.2M |
| cnn, no augmentation | 93.3 / 93.1 | 91.7 | 98.0 | 0.2M |
| **cnn, augmentation fixed (default)** | **96.0 / 92.6** | 95.2 | 98.3 | 0.2M |

The seed-to-seed swing is mostly one wizard burst of 113 "3"s shot under raking
light at an oblique angle; without it the three CNN rows are within half a
point of each other (cnn fixed 97.9 / 96.5, cnn none 96.7 / 96.8, cnn-large
fixed 96.6 / 96.2). The transfer model loses because global pooling discards
bead position, and fixing the augmentation alone does not rescue it.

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
- `check-browser-path.ts` - runs a trained export through the browser classifier code in Node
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
6. **Deploy**: Commit updated model to `public/models/abacus-column-classifier/`
