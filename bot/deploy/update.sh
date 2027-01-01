#!/usr/bin/env bash
# Auto-updater (runs as root from og-bot-update.timer). Git and npm run as the ogbot user.
# 1. fetch main; nothing new → exit.  2. check out the new commit, install, run the bot's tests.
# 3. restart the bot; if it isn't alive (fresh heartbeat) within 90 s, go back to the old commit and restart that.
# A commit that failed is tried again after 6 hours (npm or Discord may have been down), not every 5 minutes.
set -euo pipefail
# Run from a copy: the checkout below may change this very file.
if [ -z "${OGB_COPY:-}" ]; then
  copy=$(mktemp)
  cp "$0" "$copy"
  OGB_COPY=$copy exec bash "$copy"
fi
trap 'rm -f "$OGB_COPY"' EXIT
REPO=/opt/og-bot/repo
DATA=/var/lib/og-bot
# The last commit that failed: not tried again until main moves, 6 hours pass, or this file is deleted.
FAILED=$DATA/update-failed
# There while an update runs, and after one that couldn't go back (npm down): the next run installs again, whatever commit it finds.
UNFINISHED=$DATA/update-unfinished
BRANCH=main
as() { runuser -u ogbot -- "$@"; }
log() { echo "og-bot-update: $*"; }

# Programs the bot needs that older installs don't have (ffmpeg makes video submissions smaller).
command -v ffmpeg >/dev/null || { apt-get update -qq && apt-get install -y --no-install-recommends ffmpeg >/dev/null; } || log "could not install ffmpeg"

cd "$REPO"
as git fetch --quiet origin "$BRANCH"
old=$(as git rev-parse HEAD)
new=$(as git rev-parse "origin/$BRANCH")
if [ ! -e "$UNFINISHED" ]; then
  [ "$old" = "$new" ] && exit 0
  if [ "$(cat "$FAILED" 2>/dev/null || true)" = "$new" ] && [ -n "$(find "$FAILED" -mmin -360)" ]; then exit 0; fi
fi

install() { as npm ci --no-audit --no-fund --loglevel=error && as npm ci --prefix bot --no-audit --no-fund --loglevel=error; }
back_to_old() {
  log "rolling back to $old"
  as git checkout --quiet --detach "$old"
  # npm ci empties node_modules first, so a restart now would find nothing to run: the bot stays as it is until the next run.
  if ! install; then
    log "could not install $old again; the next run tries again"
    return
  fi
  # As ogbot, whose folder it is. Going back matters more than remembering.
  echo "$new" | as tee "$FAILED" >/dev/null || log "could not remember that $new failed"
  as rm -f "$UNFINISHED"
  systemctl restart og-bot
}

log "updating $old -> $new"
as touch "$UNFINISHED" || log "could not write $UNFINISHED"
as git checkout --quiet --detach "$new"
if ! install || ! as npx vitest run bot/tests; then
  log "new version failed install or tests; staying on $old"
  back_to_old
  exit 1
fi

started=$(date +%s%3N)
systemctl restart og-bot
for _ in $(seq 1 18); do
  sleep 5
  beat=$(cat "$DATA/heartbeat" 2>/dev/null || echo 0)
  if systemctl is-active --quiet og-bot && [ "$beat" -gt "$started" ]; then
    log "running $new"
    as rm -f "$UNFINISHED"
    exit 0
  fi
done
log "new version did not come up"
back_to_old
exit 1
