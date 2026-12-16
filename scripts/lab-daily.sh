#!/bin/zsh
# LAB morning job (launchd: ~/Library/LaunchAgents/com.ftmo-qs.lab-daily.plist, approved by the user 2026-12-03).
# Refreshes LAB from Supabase (read only), tests and checks it (scripts/lab-check.ts), then publishes the two snapshots
# rows lab_status/lab_surface. Everything runs in a staging folder next to the releases (not inside the
# project, where Node would also find the project's node_modules): until all checks pass, the
# project's own files are untouched, so a refused or interrupted run leaves nothing for a later deploy to bundle.
# Runs ONLY from a frozen release (scripts/lab-release.mjs) whose manifest verifies; started from the working tree it
# refuses. Code, tests and node_modules come from the release. Data and .env.local stay in the project: the staging
# folder gets a symlink to .env.local, so the secrets are never copied.
# Never deploys, never overrides a newer row. Log: ~/Library/Logs/ftmo-qs-lab.log.
# Stop it: launchctl bootout gui/$(id -u)/com.ftmo-qs.lab-daily
LOG="$HOME/Library/Logs/ftmo-qs-lab.log"
/bin/mkdir -p "${LOG:h}"
exec >>"$LOG" 2>&1
set -euo pipefail
export PATH="$HOME/.local/bin:/usr/bin:/bin"
STEP=start
STAGE=
finish() {
  local code=$?
  trap - EXIT
  [[ -n "$STAGE" ]] && rm -rf "$STAGE"
  if (( code )); then echo "FAILED at $STEP (exit $code) $(date)"; else echo "OK $(date)"; fi
  exit $code
}
trap finish EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
echo "== $(date)"
BASE="${0:A:h:h:h:h}" # <base>/releases/<id>/scripts/lab-daily.sh
CODE="${0:A:h:h}" # symlinks resolved once, so switching "current" during a run changes nothing
cd "$CODE"

STEP=verify # manifest, node binary and static data; any difference refuses
[[ -f lab-release.json ]] || { echo "not a release: $CODE (see scripts/lab-release.mjs)"; exit 78; }
node scripts/lab-release.mjs verify "$CODE"
ROOT="$(node -p 'JSON.parse(fs.readFileSync("lab-release.json","utf8")).project')"
cd "$ROOT"

STEP=lock # kernel lock: released when this process ends, however it ends
zmodload zsh/system
: >>.data/lab-daily.lock
zsystem flock -t 0 -f LOCKFD .data/lab-daily.lock || { echo "another run holds the lock"; exit 75; }
if (( $(stat -f %z "$LOG") > 500000 )); then cp "$LOG" "$LOG.1"; : >"$LOG"; echo "== $(date) (log rotated)"; fi
rm -rf "$BASE"/lab-staging.*(N) # left by a killed run; safe, we hold the lock

STEP=staging
STAGE="$BASE/lab-staging.$$"
mkdir -p "$STAGE/.data/td-daily"
cp -R "$CODE/scripts" "$CODE/tests" "$CODE/research" "$STAGE/"
chmod -R u+w "$STAGE/scripts" "$STAGE/tests" "$STAGE/research" # the release is read-only
for f in src node_modules package.json tsconfig.json; do ln -s "$CODE/$f" "$STAGE/$f"; done
ln -s "$ROOT/.env.local" "$STAGE/.env.local"
for f in lab-status.json lab-surface.json lab-runlog.json; do cp "research/$f" "$STAGE/research/$f"; done
# Only the inputs LAB needs; hold-out folders are never linked
for f in bars.json bars-holdout.json bars-fresh.json rates td-daily/insample; do ln -s "$ROOT/.data/$f" "$STAGE/.data/$f"; done
cd "$STAGE"
TSX=node_modules/.bin/tsx

STEP=network # after a wake the network may need a moment
for i in {1..12}; do curl -s -o /dev/null --max-time 5 "${SITE_URL:?set SITE_URL}/login" && break; sleep 10; done

STEP=refresh
$TSX scripts/lab-refresh.ts

STEP=tests
if ! $TSX --test tests/lab*.test.ts tests/round4-surface.test.ts >test.log 2>&1; then
  echo "LAB tests failed, last 120 lines:"
  tail -n 120 test.log
  exit 1
fi

STEP=check # exact ids, every pair fresh
$TSX scripts/lab-check.ts

STEP=install # checks passed: each file is replaced by an atomic rename
FILES=(research/lab-status.json research/lab-surface.json research/lab-runlog.json .data/bars-forward.json)
for f in $FILES; do cp "$f" "$ROOT/$f.new.$$"; done
for f in $FILES; do mv -f "$ROOT/$f.new.$$" "$ROOT/$f"; done

STEP=publish
$TSX scripts/lab-publish.ts --yes
STEP=done
