#!/usr/bin/env bash
# Asks the running bot for something and prints where the answer is (run with sudo on the server):
#   sudo bash /opt/og-bot/repo/bot/deploy/ask.sh suggestions   (the same ZIPs as /suggestions)
#   sudo bash /opt/og-bot/repo/bot/deploy/ask.sh entries       (approved puzzle arrangements)
set -euo pipefail
name=${1:-}
[[ "$name" =~ ^(suggestions|entries)$ ]] || { echo "usage: ask.sh suggestions|entries"; exit 2; }
DIR=/var/lib/og-bot/requests
runuser -u ogbot -- touch "$DIR/$name.ask"
for _ in $(seq 1 180); do
  sleep 5
  if [ ! -e "$DIR/$name.ask" ]; then cat "$DIR/$name/answer.txt"; ls -l "$DIR/$name"; exit 0; fi
done
echo "The bot has not answered in 15 minutes: journalctl -u og-bot"
exit 1
