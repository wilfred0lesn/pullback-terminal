#!/bin/bash
# Bygger og kører kernens tests direkte med swiftc. Rører hverken den rigtige server eller Keychain.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${SDK:-$(xcrun --sdk macosx --show-sdk-path)}"
mkdir -p "$ROOT/build"
# Er serverens tekster ændret, skal de også oversættes i appen (springes over uden node_modules)
TSX="$ROOT/../node_modules/.bin/tsx"
if [ -x "$TSX" ]; then
  # De to tjek er uafhængige og kører samtidig med hinanden
  (cd "$ROOT/.." && "$TSX" apple/Tests/gen-server-texts.ts --check) & A=$!
  (cd "$ROOT/.." && "$TSX" apple/Tests/gen-desk.ts --check) & B=$!
  FAILED=0
  wait $A || FAILED=1
  wait $B || FAILED=1
  [ "$FAILED" = 0 ] || exit 1
fi
# Notifier hører til skallerne og er ikke en del af kernen
SOURCES=()
while IFS= read -r -d '' f; do SOURCES+=("$f"); done < <(find "$ROOT/Shared/Core" "$ROOT/Tests" -name '*.swift' ! -name 'Notifier.swift' -print0 | sort -z)
# Samme regler som project.yml (SWIFT_APPROACHABLE_CONCURRENCY)
xcrun swiftc -swift-version 6 -enable-upcoming-feature NonisolatedNonsendingByDefault -enable-upcoming-feature InferIsolatedConformances \
  -sdk "$SDK" -target "$(uname -m)-apple-macosx26.0" -module-name CoreTests "${SOURCES[@]}" -o "$ROOT/build/tests"
"$ROOT/build/tests" "$ROOT/Tests/fixtures"
