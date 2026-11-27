#!/usr/bin/env bash
#
# Puts the cloud's nightly backup on the server: tools/cloud-backup/cloud-backup.js and the Drive
# client it shares with the offline server (desktop/server/gdrive.js) into ~/cloud-backup, a
# passphrase made there once (secret/, 0700), and the cron line — 01:00 UTC, 03:00 in Cairo.
# Safe to run again: it replaces the program, never the passphrase or the Drive link.
#
#   bash tools/deploy-cloud-backup.sh
#
# Then, once, on the owner's PC: node tools/cloud-backup/link-drive.cjs (the Google account).
set -euo pipefail

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"
REMOTE="${SERVER_USER}@${SERVER_HOST}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

scp "${SSH_OPTS[@]}" -q "$HERE/desktop/server/gdrive.js" "$HERE/tools/cloud-backup/cloud-backup.js" "${REMOTE}:/tmp/"
ssh "${SSH_OPTS[@]}" "$REMOTE" 'bash -s' <<'REMOTE_SCRIPT'
set -euo pipefail
mkdir -p ~/cloud-backup/secret ~/db-backups
chmod 700 ~/cloud-backup/secret ~/db-backups
mv /tmp/gdrive.js /tmp/cloud-backup.js ~/cloud-backup/
if [ ! -s ~/cloud-backup/secret/passphrase ]; then
  ( umask 077; node -e "process.stdout.write(require('crypto').randomBytes(24).toString('base64url'))" > ~/cloud-backup/secret/passphrase )
  echo "  a passphrase was made: keep a copy AWAY from this server (see the README line in cloud-backup.js)"
fi
chmod 600 ~/cloud-backup/secret/passphrase
node_bin="$(command -v node)"
line="0 1 * * * cd \$HOME/cloud-backup && ${node_bin} cloud-backup.js run >> \$HOME/cloud-backup/backup.log 2>&1"
( crontab -l 2>/dev/null | grep -v 'cloud-backup.js run' || true; echo "$line" ) | crontab -
echo "  cron: every night at 01:00 UTC (03:00 Cairo)"
test -s ~/cloud-backup/secret/drive.json && echo "  Google Drive: linked" || echo "  Google Drive: NOT linked yet — run tools/cloud-backup/link-drive.cjs on the owner's PC"
REMOTE_SCRIPT
