#!/usr/bin/env bash
#
# The branch-copy LEASE key (D37, 2026-12-03). At every contact with a branch
# copy, the cloud lab API SIGNS how long that copy may work without it — a
# week from then — and the copy refuses new work once that time is over. This
# makes the key on the server ONCE, tells the lab API where it is, and prints
# its public half.
#
#   bash tools/setup-copy-lease-key.sh           # make it if missing, wire it, print the public half
#   bash tools/setup-copy-lease-key.sh --show    # print the public half only
#   KID=copy-lease-2 bash tools/setup-copy-lease-key.sh   # a new key, for a rotation
#
# On Windows use Git Bash.
#
# ── Then, in this order ──────────────────────────────────────────────────────
#
#   1. Paste the printed line into COPY_LEASE_PUBLIC_KEYS in
#      space-sass/libs/common/src/license/license-keys.ts. Every server bundle
#      built from then on trusts it.
#   2. Deploy the lab API (`bash tools/deploy-lab.sh --backend`). In production
#      it signs nothing with a key whose public half its code does not carry,
#      and until it signs, no copy can work without the internet.
#   3. Only then build and ship server bundles.
#
# The private key never leaves the server: made there, in
# ~/.space-lab/copy-lease/<kid>.pem, readable by the service's user only, and not backed up by this script. Losing it costs a new
# key and a release (copies of the old release would trust only the old one).
# A rotation: make the new key with another KID, add its public half BESIDE the
# old one, deploy, ship a release, and drop the old one a week after the last
# copy that trusted only it was updated.

set -euo pipefail

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"
KID="${KID:-copy-lease-1}"
LAB_DIR="${LAB_DIR:-lab}"
REMOTE="${SERVER_USER}@${SERVER_HOST}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)

die() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

case "$KID" in
  *[!a-z0-9-]* | '') die "KID must be lower-case letters, digits and dashes: $KID" ;;
esac

SHOW_ONLY=false
for arg in "$@"; do
  case "$arg" in
    --show) SHOW_ONLY=true ;;
    -h | --help) sed -n '2,32p' "$0"; exit 0 ;;
    *) die "unknown option: $arg" ;;
  esac
done

ssh "${SSH_OPTS[@]}" "$REMOTE" "KID='$KID' LAB_DIR='$LAB_DIR' SHOW_ONLY='$SHOW_ONLY' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
# In the service user's own home, a folder only it can open: `/etc/space-lab` is root's
# (the licence key's), and a key the lab API cannot reach signs nothing. No sudo needed.
KEY_DIR="$HOME/.space-lab/copy-lease"
KEY="$KEY_DIR/$KID.pem"
ENV_FILE="$HOME/$LAB_DIR/.env"

if [ "$SHOW_ONLY" != true ]; then
  [ -f "$ENV_FILE" ] || { echo "no $ENV_FILE: is the lab API installed here?" >&2; exit 1; }
  # Left empty by the script's first version (2026-12-03), which could not write there.
  sudo -n rmdir /etc/space-lab/copy-lease 2>/dev/null || true
  if [ -f "$KEY" ]; then
    echo "  the key is there already: $KEY (kept as it is)"
  else
    install -d -m 0700 "$HOME/.space-lab" "$KEY_DIR"
    # Made in place, never on a laptop: umask first, so it is never readable by anyone else.
    (umask 077 && openssl genpkey -algorithm ed25519 -out "$KEY")
    chmod 0400 "$KEY"
    echo "  made $KEY"
  fi
  # The lab API reads both at start (`CopyLeaseSigner`); an earlier pair is replaced, nothing else in .env is touched.
  sed -i '/^COPY_LEASE_KEY_FILE=/d;/^COPY_LEASE_KID=/d' "$ENV_FILE"
  printf 'COPY_LEASE_KEY_FILE=%s\nCOPY_LEASE_KID=%s\n' "$KEY" "$KID" >> "$ENV_FILE"
  echo "  $ENV_FILE now names it (the lab API reads it at its next start: the next deploy)"
fi

[ -f "$KEY" ] || { echo "no key at $KEY — run without --show first" >&2; exit 1; }
PUBLIC=$(openssl pkey -in "$KEY" -pubout -outform DER | base64 -w0)
echo
echo "Paste into COPY_LEASE_PUBLIC_KEYS (space-sass/libs/common/src/license/license-keys.ts):"
echo
echo "  '$KID': '$PUBLIC',"
REMOTE_SCRIPT
