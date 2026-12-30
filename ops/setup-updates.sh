#!/usr/bin/env bash
# Run once on the server, from the cei-admin folder: sudo bash ops/setup-updates.sh
# Makes the server look for a new version every 5 minutes. Turn it off with: sudo bash ops/setup-updates.sh off
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo bash ops/setup-updates.sh"; exit 1; }

if [ "${1:-}" = off ]; then
  systemctl disable --now cei-admin-update.timer
  echo "Automatic updates are off."; exit 0
fi
for c in git curl flock docker; do command -v "$c" >/dev/null || { echo "$c is missing. Install it first."; exit 1; }; done
[ -f .env ] || { echo "There is no .env here yet. Set the panel up first: docs/aws.md"; exit 1; }

echo "Starting the panel as it is now..."
docker compose up -d --build --wait --wait-timeout 180

cat >/etc/systemd/system/cei-admin-update.service <<UNIT
[Unit]
Description=Update the CEI admin panel
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
ExecStart=/usr/bin/env bash "$PWD/ops/update.sh"
TimeoutStartSec=45min
UNIT
cat >/etc/systemd/system/cei-admin-update.timer <<UNIT
[Unit]
Description=Look for a new version of the CEI admin panel

[Timer]
OnBootSec=2min
OnUnitInactiveSec=5min
RandomizedDelaySec=30

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now cei-admin-update.timer
systemctl start cei-admin-update.service || true
echo "Automatic updates are on. See what they did with: journalctl -u cei-admin-update"
