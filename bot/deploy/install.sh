#!/usr/bin/env bash
# One-time server setup (Ubuntu 24.04, run with sudo). Safe to run again.
#   sudo bash install.sh
# Then put the secrets in /etc/og-bot/env (see bot/README.md) and run: sudo systemctl restart og-bot
set -euo pipefail
REPO_URL=https://github.com/og-hero-sim/og-simulator.git

command -v node >/dev/null || { echo "Install Node 22 first (see the runbook)."; exit 1; }
apt-get install -y --no-install-recommends git build-essential python3 ffmpeg >/dev/null

id ogbot >/dev/null 2>&1 || useradd --system --create-home --home-dir /opt/og-bot --shell /usr/sbin/nologin ogbot
install -d -o ogbot -g ogbot -m 750 /var/lib/og-bot
install -d -o root -g ogbot -m 750 /etc/og-bot
if [ ! -f /etc/og-bot/env ]; then
  cat > /etc/og-bot/env <<'ENV'
# Secrets for the monster bot. Never commit these anywhere.
DISCORD_TOKEN=
ANTHROPIC_API_KEY=
LISTING_CHANNEL_ID=
MOD_CHANNEL_ID=
ENV
fi
chown root:ogbot /etc/og-bot/env
chmod 640 /etc/og-bot/env

if [ ! -d /opt/og-bot/repo/.git ]; then
  runuser -u ogbot -- git clone --quiet "$REPO_URL" /opt/og-bot/repo
fi
cd /opt/og-bot/repo
runuser -u ogbot -- npm ci --no-audit --no-fund --loglevel=error
runuser -u ogbot -- npm ci --prefix bot --no-audit --no-fund --loglevel=error
chmod +x bot/deploy/update.sh

cp bot/deploy/og-bot.service bot/deploy/og-bot-update.service bot/deploy/og-bot-update.timer \
   bot/deploy/og-bot-backup.service bot/deploy/og-bot-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable og-bot og-bot-update.timer og-bot-backup.timer
systemctl start og-bot-update.timer og-bot-backup.timer
echo "Installed. Fill in /etc/og-bot/env, then: sudo systemctl restart og-bot && journalctl -u og-bot -f"
