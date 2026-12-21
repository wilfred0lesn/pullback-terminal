#!/bin/bash
# Lægger den byggede app i ~/Applications. Kør apple/scripts/build-mac.sh først.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="Pullback Terminal.app"
SRC="$ROOT/build/mac/$APP"
DEST="$HOME/Applications"

[ -d "$SRC" ] || { echo "The app has not been built yet. Run apple/scripts/build-mac.sh" >&2; exit 1; }
codesign --verify --strict "$SRC"
if pgrep -f "$DEST/$APP/Contents/MacOS/" >/dev/null; then
  echo "The app is running. Quit it and try again." >&2
  exit 1
fi
mkdir -p "$DEST"
# Kopiér først, byt bagefter, så en afbrudt kopi ikke efterlader en halv app
rm -rf "$DEST/.$APP.ny"
ditto "$SRC" "$DEST/.$APP.ny"
rm -rf "${DEST:?}/$APP"
mv "$DEST/.$APP.ny" "$DEST/$APP"
echo "Installed: ~/Applications/$APP"
