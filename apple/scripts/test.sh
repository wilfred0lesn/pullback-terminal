#!/bin/bash
# Bygger og kører kernens tests uden Xcode. Rører hverken den rigtige server eller Keychain.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${SDK:-/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk}"
mkdir -p "$ROOT/build"
# Er serverens tekster ændret, skal de også oversættes i appen (springes over uden node_modules)
TSX="$ROOT/../node_modules/.bin/tsx"
if [ -x "$TSX" ]; then (cd "$ROOT/.." && "$TSX" apple/Tests/gen-server-texts.ts --check); fi
# Notifier hører til skallerne og er ikke en del af kernen
SOURCES=()
while IFS= read -r -d '' f; do SOURCES+=("$f"); done < <(find "$ROOT/Shared/Core" "$ROOT/Tests" -name '*.swift' ! -name 'Notifier.swift' -print0 | sort -z)
swiftc -swift-version 6 -sdk "$SDK" -target "$(uname -m)-apple-macosx14.0" -module-name CoreTests "${SOURCES[@]}" -o "$ROOT/build/tests"
"$ROOT/build/tests" "$ROOT/Tests/fixtures"
