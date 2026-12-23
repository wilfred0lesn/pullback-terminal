#!/bin/bash
# Installerer (eller opdaterer) to baggrundsjob for denne bruger:
#   com.ftmo-qs.mt5-watch    hvert minut og ved hver ændring i MT5: kan MT5 handle selv? Registrerer også MT5's handler i journalen
#   com.ftmo-qs.token-usage  hver time: tokenforbrug til /tokens
# Fjern dem igen:  scripts/install-mac-jobs.sh --remove
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="$HOME/Library/Application Support/ftmo-qs-jobs"
AGENTS="$HOME/Library/LaunchAgents"
ENV="${ENV_FILE:-$HOME/Developer/ftmo-terminal/.env.local}"
DOMAIN="gui/$(id -u)"

remove() { launchctl bootout "$DOMAIN/$1" 2>/dev/null || true; rm -f "$AGENTS/$1.plist"; }

if [ "${1:-}" = "--remove" ]; then
  remove com.ftmo-qs.mt5-watch; remove com.ftmo-qs.token-usage
  echo "Begge job er fjernet."; exit 0
fi

NODE="$(node -p 'process.execPath')"
[ -f "$ENV" ] || { echo "mangler $ENV" >&2; exit 1; }
mkdir -p "$DEST" "$AGENTS" "$HOME/Library/Logs"
cp scripts/mt5-journal.mjs scripts/mt5-watch.mjs "$DEST/"
npx esbuild scripts/token-usage.ts --bundle --platform=node --format=esm --target=node22 --log-level=warning \
  --banner:js='import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' --outfile="$DEST/token-usage.mjs"

MT5_DIR="$HOME/Library/Application Support/net.metaquotes.wine.metatrader5/drive_c/Program Files/MetaTrader 5"
install() { # navn, sekunder, argument, filer der starter jobbet med det samme ved ændring
  local label="com.ftmo-qs.$1" plist="$AGENTS/com.ftmo-qs.$1.plist"
  remove "$label"
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    echo '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
    echo "<plist version=\"1.0\"><dict><key>Label</key><string>$label</string>"
    echo "<key>ProgramArguments</key><array><string>$NODE</string><string>$DEST/$1.mjs</string>${3:+<string>$3</string>}</array>"
    echo "<key>EnvironmentVariables</key><dict><key>ENV_FILE</key><string>$ENV</string></dict>"
    [ -n "${4:-}" ] && echo "<key>WatchPaths</key><array>$4</array>"
    echo "<key>StartInterval</key><integer>$2</integer><key>RunAtLoad</key><true/><key>ProcessType</key><string>Background</string>"
    echo "<key>StandardOutPath</key><string>$HOME/Library/Logs/ftmo-qs-$1.log</string><key>StandardErrorPath</key><string>$HOME/Library/Logs/ftmo-qs-$1.log</string>"
    echo "</dict></plist>"
  } > "$plist"
  plutil -lint -s "$plist"
  launchctl bootstrap "$DOMAIN" "$plist"
  echo "$label installeret"
}
# Algo Trading-knappen og EA'en skriver i common.ini og terminalens log: ændringer når siden inden for sekunder
install mt5-watch 60 "" "<string>$MT5_DIR/Config/common.ini</string><string>$MT5_DIR/logs</string><string>$MT5_DIR/MQL5/Files/FTMO-QS-journal.json</string>"
install token-usage 3600 --yes
