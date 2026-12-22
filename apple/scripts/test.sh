#!/bin/bash
# Bygger og kører kernens tests direkte med swiftc. Rører hverken den rigtige server eller Keychain.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${SDK:-$(xcrun --sdk macosx --show-sdk-path)}"
mkdir -p "$ROOT/build"
# Er serverens tekster eller beregninger ændret, skal appen følge med (springes over uden node_modules).
# Tjekkene er uafhængige og kører samtidig med hinanden og med oversættelsen.
TSX="$ROOT/../node_modules/.bin/tsx"
CHECKS=()
if [ -x "$TSX" ]; then
  for gen in gen-server-texts gen-desk gen-research; do
    (cd "$ROOT/.." && "$TSX" "apple/Tests/$gen.ts" --check) & CHECKS+=($!)
  done
fi
# Notifier hører til skallerne og er ikke en del af kernen
SOURCES=()
while IFS= read -r -d '' f; do SOURCES+=("$f"); done < <(find "$ROOT/Shared/Core" "$ROOT/Tests" -name '*.swift' ! -name 'Notifier.swift' -print0 | sort -z)
# Kun ændrede filer oversættes igen. CLEAN=1 begynder forfra.
OUT="$ROOT/build/tests-objects"
[ -z "${CLEAN:-}" ] || rm -rf "$OUT"
mkdir -p "$OUT"
{
  echo "{\"\": {\"swift-dependencies\": \"$OUT/module.swiftdeps\"}"
  for f in "${SOURCES[@]}"; do n="$(basename "$f" .swift)"; echo ",\"$f\": {\"object\": \"$OUT/$n.o\", \"swift-dependencies\": \"$OUT/$n.swiftdeps\"}"; done
  echo "}"
} > "$OUT/map.json"
# Samme regler som project.yml (SWIFT_APPROACHABLE_CONCURRENCY)
BUILT=0
xcrun swiftc -incremental -j "${JOBS:-3}" -output-file-map "$OUT/map.json" -swift-version 6 -enable-upcoming-feature NonisolatedNonsendingByDefault -enable-upcoming-feature InferIsolatedConformances \
  -sdk "$SDK" -target "$(uname -m)-apple-macosx26.0" -module-name CoreTests "${SOURCES[@]}" -o "$ROOT/build/tests" || BUILT=1
FAILED=$BUILT
for pid in ${CHECKS[@]+"${CHECKS[@]}"}; do wait "$pid" || FAILED=1; done
[ "$FAILED" = 0 ] || exit 1
"$ROOT/build/tests" "$ROOT/Tests/fixtures"
