#!/bin/bash
# Publish a trained vision model from this laptop to production, then serve it.
#
#   scripts/publish-vision-model.sh [--dry-run] [--no-activate] <type> <id>
#
# Uploads the top-level *.json and *.bin of
#   data/vision-training/models/<type>/<id>/
# (never heldout/, never .h5 / .keras) to the same place on the NAS, readable
# by everyone. Only after every file is up does it switch
#   data/vision-training/models/<type>/active.json  ({ id, activatedAt })
# by uploading it under a temporary name and renaming it on the far side, so
# the switch is atomic. The app's model store (src/lib/vision/modelStore.ts)
# reads that pointer; the browser then loads the model by id.
#
#   --dry-run      print what would run, change nothing
#   --no-activate  upload the files, leave active.json as it is
#
# VISION_MODEL_DEST overrides the destination models folder: either
# user@host:/path or a local path (for testing).
#
# Plain bash 3.2 (macOS).

set -euo pipefail

DEFAULT_DEST='antialias@nas.home.network:/volume1/homes/antialias/projects/abaci.one/data/vision-training/models'
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$(dirname "$SCRIPT_DIR")"
MODELS_DIR="$APP_DIR/data/vision-training/models"

usage() {
  sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

DRY_RUN=0
ACTIVATE=1
POSITIONAL=()
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --no-activate) ACTIVATE=0 ;;
    -h | --help) usage 0 ;;
    -*) echo "Unknown option: $1" >&2; usage 2 ;;
    *) POSITIONAL+=("$1") ;;
  esac
  shift
done
[ "${#POSITIONAL[@]}" -eq 2 ] || usage 2
TYPE="${POSITIONAL[0]}"
ID="${POSITIONAL[1]}"

case "$TYPE" in
  column-classifier | boundary-detector) ;;
  *) echo "Unknown model type: $TYPE (column-classifier or boundary-detector)" >&2; exit 2 ;;
esac
# Same rule as the server's: letters, digits, dot, dash, underscore; no leading dot.
if ! printf '%s' "$ID" | grep -Eq '^[A-Za-z0-9_-][A-Za-z0-9._-]*$'; then
  echo "Model id must be a plain name: $ID" >&2
  exit 2
fi

SRC="$MODELS_DIR/$TYPE/$ID"
if [ ! -f "$SRC/model.json" ]; then
  echo "No model.json in $SRC" >&2
  exit 1
fi

DEST="${VISION_MODEL_DEST:-$DEFAULT_DEST}"
DEST="${DEST%/}"
# user@host:/path is remote; anything else is a local folder.
REMOTE=""
DEST_PATH="$DEST"
case "$DEST" in
  /* | ./* | ../*) ;;
  *:*)
    REMOTE="${DEST%%:*}"
    DEST_PATH="${DEST#*:}"
    ;;
esac

run() {
  printf '+'
  printf ' %q' "$@"
  printf '\n'
  if [ "$DRY_RUN" -eq 0 ]; then
    "$@"
  fi
}

# Run a command at the destination (over ssh when remote).
at_dest() {
  if [ -n "$REMOTE" ]; then
    local quoted
    quoted="$(printf ' %q' "$@")"
    run ssh -o BatchMode=yes "$REMOTE" "$quoted"
  else
    run "$@"
  fi
}

dest_spec() {
  if [ -n "$REMOTE" ]; then
    printf '%s:%s' "$REMOTE" "$1"
  else
    printf '%s' "$1"
  fi
}

# The files to send: top-level, regular, plain-named, .json or .bin.
FILES=()
for f in "$SRC"/*.json "$SRC"/*.bin; do
  [ -f "$f" ] && [ ! -L "$f" ] || continue
  name="$(basename "$f")"
  if printf '%s' "$name" | grep -Eq '^[A-Za-z0-9_-][A-Za-z0-9._-]*$'; then
    FILES+=("$f")
  else
    echo "Skipping $name (not a plain name)" >&2
  fi
done

MODEL_DEST="$DEST_PATH/$TYPE/$ID"
TYPE_DEST="$DEST_PATH/$TYPE"

echo "Publishing $TYPE/$ID (${#FILES[@]} files) to $(dest_spec "$MODEL_DEST")"
[ "$DRY_RUN" -eq 1 ] && echo "(dry run: nothing is changed)"

at_dest mkdir -p "$MODEL_DEST"
at_dest chmod a+rx "$MODEL_DEST"
run rsync -t --chmod=a+rX "${FILES[@]}" "$(dest_spec "$MODEL_DEST")/"

if [ "$ACTIVATE" -eq 0 ]; then
  echo "Uploaded; active.json left as it is (--no-activate)."
  exit 0
fi

POINTER_JSON="$(printf '{"id":"%s","activatedAt":"%s"}' "$ID" "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)")"
echo "active.json: $POINTER_JSON"
if [ "$DRY_RUN" -eq 1 ]; then
  POINTER="${TMPDIR:-/tmp}/vision-active.XXXXXX"
else
  POINTER="$(mktemp "${TMPDIR:-/tmp}/vision-active.XXXXXX")"
  trap 'rm -f "$POINTER"' EXIT
  printf '%s\n' "$POINTER_JSON" >"$POINTER"
fi
TEMP_NAME=".active.json.publish-$$.tmp"

run rsync -t --chmod=a+r "$POINTER" "$(dest_spec "$TYPE_DEST/$TEMP_NAME")"
at_dest mv -f "$TYPE_DEST/$TEMP_NAME" "$TYPE_DEST/active.json"
if [ "$DRY_RUN" -eq 1 ]; then
  echo "Would serve $TYPE/$ID."
else
  echo "Serving $TYPE/$ID."
fi
