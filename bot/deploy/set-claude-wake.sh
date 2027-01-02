#!/usr/bin/env bash
# Saves the address and token that wake Claude for the ask-claude channel and the suggestions forum (one for both), then restarts the bot. Run on the server:
#   sudo bash /opt/og-bot/repo/bot/deploy/set-claude-wake.sh
# It asks for both; the token isn't shown while you paste it.
set -euo pipefail
ENV_FILE=${ENV_FILE:-/etc/og-bot/env}
read -rp 'Paste the address (ends in /fire): ' url
read -rsp 'Paste the token (stays hidden), then press Enter: ' token; echo
[[ $url =~ ^https://api\.anthropic\.com/v1/claude_code/routines/[A-Za-z0-9_]+/fire$ ]] || { echo "That isn't the right address. Nothing was changed."; exit 1; }
[[ $token =~ ^sk-ant-[A-Za-z0-9_-]+$ ]] || { echo "That isn't the right token (it starts with sk-ant-). Nothing was changed."; exit 1; }
new=$(mktemp "$ENV_FILE.XXXXXX")
trap 'rm -f "$new"' EXIT
chmod --reference="$ENV_FILE" "$new"
chown --reference="$ENV_FILE" "$new"
{ grep -v '^CLAUDE_WAKE_' "$ENV_FILE" || true; echo "CLAUDE_WAKE_URL=$url"; echo "CLAUDE_WAKE_TOKEN=$token"; } > "$new"
mv "$new" "$ENV_FILE"
${RESTART:-systemctl restart og-bot}
echo 'Saved. The bot is starting again.'
