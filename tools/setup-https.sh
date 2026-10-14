#!/usr/bin/env bash
#
# Upload setup-https.py to the server and run it there.
#
#   bash tools/setup-https.sh                     # self-signed, for the IP
#   bash tools/setup-https.sh --domain spacea.dev # + that domain, Let's Encrypt
#
# The work is all server-side — a certificate, an nginx config, a firewall
# rule — so the Python does it in place rather than driving it over ssh one
# command at a time. Python 3 is already on the server; the script uses only
# the standard library so there is nothing to install first.
#
# A domain is ADDED beside the IP, never in place of it, and its DNS must
# already point at the server. Run once per domain; re-running is safe and
# keeps every domain added before.
#
# Afterwards `deploy-factory.sh` deploys over it untouched: it only replaces
# the files under /var/www/factory, which every server block serves.
#
set -euo pipefail

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"
API_PORT="${API_PORT:-5002}"

DOMAIN_ARG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN_ARG="--domain '${2:?--domain needs a hostname}'"; shift ;;
    -h|--help) sed -n '2,19p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown flag: $1" >&2; exit 1 ;;
  esac
  shift
done

REMOTE="${SERVER_USER}@${SERVER_HOST}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)

printf '\n\033[1;36m▸ Uploading setup-https.py\033[0m\n'
scp "${SSH_OPTS[@]}" -q "$HERE/setup-https.py" "${REMOTE}:~/setup-https.py"
printf '  \033[32m✓\033[0m uploaded\n'

ssh "${SSH_OPTS[@]}" "$REMOTE" \
  "sudo python3 ~/setup-https.py --host '${SERVER_HOST}' --api-port '${API_PORT}' ${DOMAIN_ARG}"
