#!/bin/bash
# Laver apple/PullbackTerminal.xcodeproj ud fra project.yml.
# XcodeGen hentes i en fast version fra det officielle GitHub-repo og køres kun, hvis SHA-256 passer.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="2.49.1"
SHA256="85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b"
URL="https://github.com/yonaskolb/XcodeGen/releases/download/$VERSION/xcodegen.zip"
TOOLS="$ROOT/build/tools"
ZIP="$TOOLS/xcodegen-$VERSION.zip"
DIR="$TOOLS/xcodegen-$VERSION"

matches() { [ -f "$1" ] && [ "$(shasum -a 256 "$1" | cut -d' ' -f1)" = "$SHA256" ]; }

mkdir -p "$TOOLS"
if ! matches "$ZIP"; then
  echo "Downloading XcodeGen $VERSION"
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 3 "$URL" -o "$ZIP.part"
  if ! matches "$ZIP.part"; then
    rm -f "$ZIP.part"
    echo "Wrong SHA-256 for XcodeGen. Nothing was run." >&2
    exit 1
  fi
  mv "$ZIP.part" "$ZIP"
fi
# Pakkes altid ud igen, så det kørte altid er det kontrollerede
rm -rf "$DIR"
mkdir "$DIR"
ditto -x -k "$ZIP" "$DIR"

# Første gang: tag serveradressen fra apple/.server-url med over i Local.xcconfig. Begge filer er gitignored.
if [ ! -f "$ROOT/Local.xcconfig" ] && [ -f "$ROOT/.server-url" ]; then
  ADDRESS="$(tr -d '[:space:]' < "$ROOT/.server-url")"
  case "$ADDRESS" in
    https://*|http://localhost|http://localhost:*)
      # // starter en kommentar i xcconfig, så der skal $() imellem
      printf 'QS_SERVER_URL = %s\n' "${ADDRESS/:\/\//:/\$()/}" > "$ROOT/Local.xcconfig"
      echo "Created apple/Local.xcconfig from apple/.server-url" ;;
    "") ;;
    *) echo "apple/.server-url must start with https://" >&2; exit 1 ;;
  esac
fi

mkdir -p "$ROOT/build/generated"
"$DIR/xcodegen/bin/xcodegen" generate --spec "$ROOT/project.yml" --project "$ROOT"
