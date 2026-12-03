#!/bin/bash
# Publish a trained vision model from this laptop to production, then serve it.
#
#   scripts/publish-vision-model.sh [--dry-run] [--no-activate] <type> <id>
#   scripts/publish-vision-model.sh [--dry-run] --activate-only <type> <id>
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
# An id is published once: its files are cached by browsers for a year, so an
# id that already exists at the destination is refused (train again for a new
# id; there is no force flag). Every weight file model.json names must be
# present before anything is sent (a frame finder: finder.json, the two model
# files it names, and their weight files). The files go up under a temporary folder
# name and are renamed to <id> only when all of them have arrived, so an
# upload that stops halfway never leaves a half-made id behind.
#
#   --dry-run      print what would run, change nothing
#   --no-activate  upload the files, leave active.json as it is
#   --activate-only  upload nothing; serve an id already published (after
#                    --no-activate, or to go back to an earlier model)
#
# VISION_MODEL_SRC overrides the local models folder (for testing).
#
# VISION_MODEL_DEST overrides the destination models folder: either
# user@host:/path or a local path (for testing).
#
# Plain bash 3.2 (macOS).

set -euo pipefail

DEFAULT_DEST='antialias@nas.home.network:/volume1/homes/antialias/projects/abaci.one/data/vision-training/models'
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$(dirname "$SCRIPT_DIR")"
MODELS_DIR="${VISION_MODEL_SRC:-$APP_DIR/data/vision-training/models}"

usage() {
  sed -n '2,/^# Plain bash/p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

DRY_RUN=0
ACTIVATE=1
ACTIVATE_ONLY=0
POSITIONAL=()
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --no-activate) ACTIVATE=0 ;;
    --activate-only) ACTIVATE_ONLY=1 ;;
    -h | --help) usage 0 ;;
    -*) echo "Unknown option: $1" >&2; usage 2 ;;
    *) POSITIONAL+=("$1") ;;
  esac
  shift
done
[ "${#POSITIONAL[@]}" -eq 2 ] || usage 2
if [ "$ACTIVATE" -eq 0 ] && [ "$ACTIVATE_ONLY" -eq 1 ]; then
  echo "--no-activate and --activate-only cannot be used together" >&2
  exit 2
fi
TYPE="${POSITIONAL[0]}"
ID="${POSITIONAL[1]}"

# The file each model folder holds, naming the rest (src/lib/vision/activeModel.ts
# modelEntryFile): model.json, or a frame finder's finder.json, which names two
# model files (src/lib/vision/frameFinderManifest.ts).
case "$TYPE" in
  column-classifier | boundary-detector | column-counter) ENTRY=model.json ;;
  frame-finder) ENTRY=finder.json ;;
  *) echo "Unknown model type: $TYPE (column-classifier, boundary-detector, column-counter or frame-finder)" >&2; exit 2 ;;
esac
# Same rule as the server's (src/lib/vision/activeModel.ts isModelId).
if ! printf '%s' "$ID" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'; then
  echo "Model id must be letters, digits, dash, underscore: $ID" >&2
  exit 2
fi

SRC="$MODELS_DIR/$TYPE/$ID"
MISSING=""
if [ "$ACTIVATE_ONLY" -eq 1 ]; then
  : # nothing is read from this laptop
elif [ ! -f "$SRC/$ENTRY" ]; then
  echo "No $ENTRY in $SRC" >&2
  exit 1
# Every model file the entry names (finder.json names two; model.json is its
# own), and every weight file each of those names, present as plain files.
elif ! MISSING="$(node -e '
  const fs = require("fs"), path = require("path")
  const [dir, entry] = process.argv.slice(1)
  const plain = (p) => /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(String(p))
  const isFile = (p) => { try { return plain(p) && fs.lstatSync(path.join(dir, p)).isFile() } catch (e) { return false } }
  let models = [entry]
  if (entry === "finder.json") {
    let finder
    try { finder = JSON.parse(fs.readFileSync(path.join(dir, entry), "utf8")) }
    catch (e) { console.log(entry + " (not JSON)"); process.exit(0) }
    models = [finder && finder.find && finder.find.model, finder && finder.refine && finder.refine.model]
  }
  for (const model of models) {
    if (!isFile(model)) { console.log(String(model)); continue }
    let manifest
    try { manifest = JSON.parse(fs.readFileSync(path.join(dir, model), "utf8")).weightsManifest }
    catch (e) { console.log(model + " (not JSON)"); continue }
    if (!Array.isArray(manifest)) { console.log(model + " (no weightsManifest)"); continue }
    for (const group of manifest) for (const p of (group && group.paths) || []) if (!isFile(p)) console.log(p)
  }
' "$SRC" "$ENTRY")"; then
  echo "Could not read $SRC/$ENTRY (node is needed)" >&2
  exit 1
fi
if [ -n "$MISSING" ]; then
  echo "Not publishing $TYPE/$ID: missing from $SRC:" >&2
  printf '  %s\n' $MISSING >&2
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
  [ "$ACTIVATE_ONLY" -eq 0 ] || break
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

# Read-only checks at the destination (run in a dry run too).
exists_at_dest() {
  if [ -n "$REMOTE" ]; then
    local quoted rc=0
    quoted="$(printf ' %q' test -e "$1")"
    printf '+ ssh -o BatchMode=yes %s %s\n' "$REMOTE" "$quoted"
    ssh -o BatchMode=yes "$REMOTE" "$quoted" || rc=$?
    if [ "$rc" -gt 1 ]; then
      echo "Cannot check $REMOTE (ssh exit $rc)" >&2
      exit 1
    fi
    return "$rc"
  fi
  printf '+ test -e %q\n' "$1"
  test -e "$1"
}

# What a stopped run leaves behind is removed on the way out: the temporary
# pointer file here, and a half-sent upload folder at the destination.
POINTER_TMP=""
STAGING=""
cleanup() {
  if [ -n "$POINTER_TMP" ]; then
    rm -f "$POINTER_TMP"
  fi
  if [ -n "$STAGING" ] && [ "$DRY_RUN" -eq 0 ]; then
    if [ -n "$REMOTE" ]; then
      ssh -o BatchMode=yes "$REMOTE" "$(printf ' %q' rm -rf "$STAGING")" >/dev/null 2>&1 || true
    else
      rm -rf "$STAGING" || true
    fi
  fi
}
trap cleanup EXIT

if [ "$ACTIVATE_ONLY" -eq 1 ]; then
  if ! exists_at_dest "$MODEL_DEST/$ENTRY"; then
    echo "Not serving: $TYPE/$ID is not published at $(dest_spec "$MODEL_DEST")." >&2
    exit 1
  fi
  [ "$DRY_RUN" -eq 1 ] && echo "(dry run: nothing is changed)"
else
  if exists_at_dest "$MODEL_DEST"; then
    echo "Not publishing: $TYPE/$ID already exists at $(dest_spec "$MODEL_DEST")." >&2
    echo "An id is published once (browsers cache its files for a year); train again for a new id." >&2
    echo "To serve it as it is: --activate-only." >&2
    exit 1
  fi
  TYPE_IS_NEW=0
  exists_at_dest "$TYPE_DEST" || TYPE_IS_NEW=1

  echo "Publishing $TYPE/$ID (${#FILES[@]} files) to $(dest_spec "$MODEL_DEST")"
  [ "$DRY_RUN" -eq 1 ] && echo "(dry run: nothing is changed)"

  # Sent under a temporary name the app never serves (ids do not start with a
  # dot), renamed to the id once every file is there. Folders this creates are
  # readable and searchable by everyone (the app reads them).
  STAGING="$TYPE_DEST/.$ID.publish-$$.tmp"
  at_dest mkdir -p "$STAGING"
  if [ "$TYPE_IS_NEW" -eq 1 ]; then
    at_dest chmod a+rx "$TYPE_DEST" "$STAGING"
  else
    at_dest chmod a+rx "$STAGING"
  fi
  run rsync -t --chmod=a+rX "${FILES[@]}" "$(dest_spec "$STAGING")/"
  at_dest mv "$STAGING" "$MODEL_DEST"
  STAGING=""

  if [ "$ACTIVATE" -eq 0 ]; then
    echo "Uploaded; active.json left as it is (--no-activate)."
    exit 0
  fi
fi

POINTER_JSON="$(printf '{"id":"%s","activatedAt":"%s"}' "$ID" "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)")"
echo "active.json: $POINTER_JSON"
if [ "$DRY_RUN" -eq 1 ]; then
  POINTER="${TMPDIR:-/tmp}/vision-active.XXXXXX"
else
  POINTER="$(mktemp "${TMPDIR:-/tmp}/vision-active.XXXXXX")"
  POINTER_TMP="$POINTER"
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
