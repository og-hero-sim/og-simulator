#!/usr/bin/env bash
# Auto-updater (runs as root from og-bot-update.timer). Git and npm run as the ogbot user.
# 1. fetch main; nothing new → exit.  2. check out the new commit, install, run the bot's tests.
# 3. restart the bot; if it isn't alive (fresh heartbeat) within 90 s, go back to the old commit and restart that.
set -euo pipefail
# Run from a copy: the checkout below may change this very file.
if [ -z "${OGB_COPY:-}" ]; then cp "$0" /tmp/og-bot-update.sh; OGB_COPY=1 exec bash /tmp/og-bot-update.sh; fi
REPO=/opt/og-bot/repo
DATA=/var/lib/og-bot
BRANCH=main
as() { runuser -u ogbot -- "$@"; }
log() { echo "og-bot-update: $*"; }

# Programs the bot needs that older installs don't have (ffmpeg makes video submissions smaller).
command -v ffmpeg >/dev/null || { apt-get update -qq && apt-get install -y --no-install-recommends ffmpeg >/dev/null; } || log "could not install ffmpeg"

cd "$REPO"
as git fetch --quiet origin "$BRANCH"
old=$(as git rev-parse HEAD)
new=$(as git rev-parse "origin/$BRANCH")
[ "$old" = "$new" ] && exit 0

install() { as npm ci --no-audit --no-fund --loglevel=error && as npm ci --prefix bot --no-audit --no-fund --loglevel=error; }
back_to_old() {
  log "rolling back to $old"
  as git checkout --quiet --detach "$old"
  install || true
  systemctl restart og-bot
}

log "updating $old -> $new"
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
    exit 0
  fi
done
log "new version did not come up"
back_to_old
exit 1
