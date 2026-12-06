#!/usr/bin/env bash
#
# Prepare a NEW, EMPTY Ubuntu 24.04 server for the lab side — from nothing.
# Made for the Saudi server (Oracle Cloud, Jeddah), where Saudi laboratories'
# data lives so that it never leaves the Kingdom.
#
#   bash tools/provision-ksa.sh            # everything below (safe to re-run)
#   bash tools/provision-ksa.sh --wildcard # ONE certificate for sa.spacea.dev and *.sa.spacea.dev
#                                          # (acme.sh, Porkbun DNS-01). Interactive: asks for YOUR
#                                          # Porkbun API key ON THE SERVER — never through this machine.
#   bash tools/provision-ksa.sh --check    # report, change nothing
#
#   SERVER_HOST / SERVER_USER / SSH_KEY override the target.
#
# Saudi laboratories live under sa.spacea.dev (the owner, 2026-12-06): at Porkbun
# `A *.sa` and `A sa` → this server — one record and one certificate for every
# Saudi lab, so a new one needs nothing done by hand.
#
# ── Why this is not bootstrap-lab-server.sh ──────────────────────────────────
#
# That script CONVERTS the main box, which already had node, mongod, nginx and
# a running factory on it. This one starts from a bare cloud image and installs
# the same stack the main box runs, at the same versions — so the deploy that
# works there works here without a single change but its target:
#
#   node 22 (NodeSource) · MongoDB 8.0 as the single-member replica set `rs0`
#   (transactions) · Redis (queues) · nginx + certbot (webroot) · UTC
#
# It also carries the fixes the main box learnt the hard way and got BY HAND
# (2026-10-08, a full disk): mongod's log rotated, the journal capped, and
# Redis given a stop timeout so a failed save cannot hold every space-* unit
# hostage.
#
# ── Oracle's own firewall ────────────────────────────────────────────────────
#
# Oracle's Ubuntu image ships iptables rules (iptables-persistent) that REJECT
# everything but SSH. They are kept, not replaced by ufw: they carry the rules
# the instance needs for Oracle's own services, and ufw would remove the
# package that restores them at boot. 80 and 443 are inserted above the
# REJECT. The VCN's security list is a SECOND wall, in the Oracle console —
# until 80/443 are opened there too, nothing from outside reaches nginx.
#
# Nothing here touches a laboratory's data; there is none on the box yet.
#
set -euo pipefail

SERVER_USER="${SERVER_USER:-ubuntu}"
SERVER_HOST="${SERVER_HOST:-130.110.117.32}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/oracle-ksa}"

REMOTE="${SERVER_USER}@${SERVER_HOST}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)
[ -f "$SSH_KEY" ] && SSH_OPTS+=(-i "$SSH_KEY" -o IdentitiesOnly=yes)

step()  { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
ok()    { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die()   { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

remote() { ssh "${SSH_OPTS[@]}" "$REMOTE" "$@"; }

SA_DOMAIN="${SA_DOMAIN:-sa.spacea.dev}"
WILDCARD_DIR="/etc/ssl/spacea-sa-wildcard"

CHECK_ONLY=false
WILDCARD=false
while [ $# -gt 0 ]; do
  case "$1" in
    --check)    CHECK_ONLY=true ;;
    --wildcard) WILDCARD=true ;;
    -h|--help)  awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "${BASH_SOURCE[0]}"; exit 0 ;;
    *)         die "Unknown flag: $1  (try --help)" ;;
  esac
  shift
done

check() {
  step "What ${SERVER_HOST} looks like now"
  remote 'bash -s' <<'REMOTE_SCRIPT'
v() { command -v "$1" >/dev/null 2>&1 && "$@" 2>&1 | head -1 || echo "not installed"; }
echo "  system:   $(. /etc/os-release; echo "$PRETTY_NAME") $(uname -m), $(timedatectl show -p Timezone --value)"
echo "  node:     $(v node -v)"
echo "  mongod:   $(v mongod --version)"
echo "  mongo:    $(mongosh --quiet --eval 'try{"replica set "+rs.status().set+", myState "+rs.status().myState}catch(e){"NOT a replica set — transactions will fail"}' 2>/dev/null | tail -1)"
echo "  redis:    $(v redis-server --version | awk '{print $3}')"
echo "  nginx:    $(v nginx -v)"
echo "  certbot:  $(v certbot --version)"
echo "  services: $(systemctl is-active mongod redis-server nginx 2>/dev/null | paste -sd' ' -)"
echo "  firewall: $(sudo iptables -S INPUT | grep -cE -- '--dport (80|443) .*ACCEPT') of 2 web ports open in iptables"
echo "  ram:      $(free -m | awk '/Mem:/ {print $7"MB available of "$2"MB"}'), swap $(free -m | awk '/Swap:/ {print $2"MB"}')"
echo "  disk:     $(df -h / | tail -1 | awk '{print $4" free of "$2}')"
if sudo test -f /etc/ssl/spacea-sa-wildcard/fullchain.pem; then
  echo "  cert:     $(sudo openssl x509 -in /etc/ssl/spacea-sa-wildcard/fullchain.pem -noout -enddate | sed 's/notAfter=/valid until /')"
else
  echo "  cert:     none yet (npm run ksa:wildcard)"
fi
REMOTE_SCRIPT
}

provision() {
  step "Installing the lab stack on ${SERVER_HOST}"
  remote 'bash -s' <<'REMOTE_SCRIPT'
set -euo pipefail
# needrestart asks which services to restart after an upgrade — on 24.04 it
# does so INTERACTIVELY unless told otherwise, and a script would wait for ever.
APT=(sudo DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get -y -q
     -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)
say() { printf '  %s\n' "$*"; }

# ── base ──────────────────────────────────────────────────────────────────
"${APT[@]}" update >/dev/null
"${APT[@]}" upgrade >/dev/null
# build-essential and python3: `npm ci` compiles bcrypt from source when no
# prebuilt binary matches the platform, and this one is ARM.
"${APT[@]}" install curl gnupg ca-certificates build-essential python3 nginx certbot redis-server >/dev/null
say "system packages up to date; nginx, certbot, redis installed"

sudo timedatectl set-timezone Etc/UTC

if ! swapon --show | grep -q .; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  say "2 GB swap file added"
fi

# ── node 22, as on the main box ───────────────────────────────────────────
if ! node -v 2>/dev/null | grep -q '^v22\.'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
  sudo -E bash /tmp/nodesource_setup.sh >/dev/null
  rm -f /tmp/nodesource_setup.sh
  "${APT[@]}" install nodejs >/dev/null
fi
say "node $(node -v)"

# ── MongoDB 8.0, a single-member replica set ──────────────────────────────
# The lab API writes a visit, its items and its invoice in ONE transaction,
# and MongoDB offers transactions on a replica set only.
if ! command -v mongod >/dev/null 2>&1; then
  curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc \
    | sudo gpg --dearmor --yes -o /usr/share/keyrings/mongodb-server-8.0.gpg
  echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu noble/mongodb-org/8.0 multiverse" \
    | sudo tee /etc/apt/sources.list.d/mongodb-org-8.0.list >/dev/null
  "${APT[@]}" update >/dev/null
  "${APT[@]}" install mongodb-org >/dev/null
fi

# The main box's configuration, word for word: local only, plus `rs0`.
cat > /tmp/mongod.conf <<'CONF'
storage:
  dbPath: /var/lib/mongodb
systemLog:
  destination: file
  logAppend: true
  path: /var/log/mongodb/mongod.log
net:
  port: 27017
  bindIp: 127.0.0.1
processManagement:
  timeZoneInfo: /usr/share/zoneinfo
replication:
  replSetName: rs0
CONF
if ! sudo cmp -s /tmp/mongod.conf /etc/mongod.conf; then
  sudo cp /tmp/mongod.conf /etc/mongod.conf
  sudo systemctl enable mongod >/dev/null 2>&1
  sudo systemctl restart mongod
  say "mongod configured (127.0.0.1, rs0)"
fi
rm -f /tmp/mongod.conf
sudo systemctl enable --now mongod >/dev/null 2>&1

# mongod answers before it has elected itself: wait for the process, then
# for PRIMARY.
for _ in $(seq 1 30); do
  mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' >/dev/null 2>&1 && break
  sleep 1
done
mongosh --quiet --eval '
  try { rs.status().set }
  catch (e) { rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] }) }
' >/dev/null
state=0
for _ in $(seq 1 60); do
  state=$(mongosh --quiet --eval 'try{rs.status().myState}catch(e){0}' 2>/dev/null | tail -1)
  [ "$state" = "1" ] && break
  sleep 1
done
[ "$state" = "1" ] || { echo "  mongod did not reach PRIMARY (myState=$state)"; exit 1; }
say "$(mongod --version | head -1), rs0 PRIMARY"

# ── what the main box learnt from a full disk (2026-10-08) ────────────────
sudo tee /etc/logrotate.d/mongod >/dev/null <<'CONF'
/var/log/mongodb/mongod.log {
    daily
    maxsize 100M
    rotate 5
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
CONF
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=300M\n' | sudo tee /etc/systemd/journald.conf.d/size.conf >/dev/null
sudo systemctl restart systemd-journald
# Ubuntu's redis unit waits for ever to stop. With a full disk its shutdown
# save fails, it never exits, and every space-* unit (After=redis-server)
# queues behind it. 90 s is plenty for a save that can succeed.
sudo mkdir -p /etc/systemd/system/redis-server.service.d
printf '[Service]\nTimeoutStopSec=90\n' | sudo tee /etc/systemd/system/redis-server.service.d/stop-timeout.conf >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now redis-server >/dev/null 2>&1
say "mongod log rotated, journal capped at 300 MB, redis stop timeout 90 s"

# ── nginx ─────────────────────────────────────────────────────────────────
sudo mkdir -p /var/www/acme
# Ubuntu's welcome page answers on the bare IP; a name we do not serve gets
# its connection closed instead. Our sites are written by deploy-lab.sh.
sudo rm -f /etc/nginx/sites-enabled/default
sudo tee /etc/nginx/sites-available/00-default >/dev/null <<'CONF'
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    location /.well-known/acme-challenge/ { root /var/www/acme; }
    location / { return 444; }
}
CONF
sudo ln -sfn /etc/nginx/sites-available/00-default /etc/nginx/sites-enabled/00-default
# The same two conf.d files as the main box: compression for every type the
# apps send, and the upgrade map the socket and the relay proxies read (the
# name matches tools/setup-https.py, so a later write replaces, not doubles).
sudo tee /etc/nginx/conf.d/compression.conf >/dev/null <<'CONF'
# `gzip on;` alone compresses text/html and NOTHING else (nginx's default
# gzip_types) — the dashboard's first load was 1.13 MB instead of ~250 kB.
gzip_types
    application/javascript
    text/javascript
    application/json
    application/manifest+json
    application/wasm
    text/css
    text/plain
    text/xml
    image/svg+xml
    font/ttf
    font/otf;
gzip_min_length 1024;
gzip_comp_level 5;
gzip_vary on;
gzip_proxied any;
CONF
sudo tee /etc/nginx/conf.d/websocket-upgrade.conf >/dev/null <<'CONF'
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
CONF
sudo nginx -t 2>/dev/null
sudo systemctl enable nginx >/dev/null 2>&1
sudo systemctl reload nginx
say "$(nginx -v 2>&1 | sed 's/^nginx version: //'), default site closes unknown names"

# ── Oracle's iptables: 80 and 443 above the REJECT ────────────────────────
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
    line=$(sudo iptables -L INPUT -n --line-numbers | awk '$2=="REJECT" {print $1; exit}')
    sudo iptables -I INPUT "${line:-1}" -p tcp -m state --state NEW --dport "$port" -j ACCEPT
  fi
done
sudo netfilter-persistent save >/dev/null 2>&1
say "iptables: 22, 80, 443 open (saved for reboots)"
REMOTE_SCRIPT
  ok "installed"
}

# ── --wildcard: one certificate for every Saudi laboratory's name ────────────
#
# The same acme.sh + Porkbun DNS-01 the main box's *.spacea.dev certificate
# uses (deploy-site.sh --wildcard), for the Saudi zone. HTTP-01 cannot issue a
# wildcard, and a certificate per laboratory would need a step per laboratory.
# acme.sh keeps the key in ~/.acme.sh/account.conf on THIS server and renews by
# itself every 60 days, reloading nginx.
wildcard() {
  step "Wildcard certificate for ${SA_DOMAIN} and *.${SA_DOMAIN} (acme.sh, Porkbun DNS)"
  printf '  You will be asked for your Porkbun API key and secret ON THE SERVER.\n'
  ssh -t "${SSH_OPTS[@]}" "$REMOTE" "DOMAIN='${SA_DOMAIN}' WILDCARD_DIR='${WILDCARD_DIR}' bash -c '
set -euo pipefail
if [ ! -x ~/.acme.sh/acme.sh ]; then
  curl -fsSL https://raw.githubusercontent.com/acmesh-official/acme.sh/master/acme.sh -o /tmp/acme.sh
  ( cd /tmp && sh acme.sh --install --nocron >/dev/null )
  ~/.acme.sh/acme.sh --install-cronjob >/dev/null
fi
# acme.sh installed from its single file has no dnsapi/ folder, and then asks for TXT records by hand.
mkdir -p ~/.acme.sh/dnsapi
if [ ! -f ~/.acme.sh/dnsapi/dns_porkbun.sh ]; then
  curl -fsSL https://raw.githubusercontent.com/acmesh-official/acme.sh/master/dnsapi/dns_porkbun.sh -o ~/.acme.sh/dnsapi/dns_porkbun.sh
fi
# Asked only the first time: afterwards acme.sh has them in its account.conf.
if ! grep -q PORKBUN_API_KEY ~/.acme.sh/account.conf 2>/dev/null; then
  read -r -s -p \"Porkbun API key (pk1_…): \" PORKBUN_API_KEY; echo
  read -r -s -p \"Porkbun secret key (sk1_…): \" PORKBUN_SECRET_API_KEY; echo
  export PORKBUN_API_KEY PORKBUN_SECRET_API_KEY
fi
~/.acme.sh/acme.sh --set-default-ca --server letsencrypt >/dev/null
~/.acme.sh/acme.sh --issue --dns dns_porkbun -d \"\$DOMAIN\" -d \"*.\$DOMAIN\" --keylength ec-256 --force
sudo mkdir -p \"\$WILDCARD_DIR\" && sudo chown \"\$(id -un)\" \"\$WILDCARD_DIR\"
~/.acme.sh/acme.sh --install-cert -d \"\$DOMAIN\" --ecc \
  --key-file \"\$WILDCARD_DIR/privkey.pem\" --fullchain-file \"\$WILDCARD_DIR/fullchain.pem\" \
  --reloadcmd \"sudo systemctl reload nginx\"
echo \"  wildcard certificate in \$WILDCARD_DIR\"
'"
  ok "certificate for ${SA_DOMAIN} and *.${SA_DOMAIN}"
}

remote 'echo ok' >/dev/null 2>&1 || die "Cannot SSH to ${REMOTE} (key: ${SSH_KEY})"

if $WILDCARD; then wildcard; check; exit 0; fi
if ! $CHECK_ONLY; then provision; fi
check

$CHECK_ONLY || printf '\n\033[1;32mReady.\033[0m  Still to do in the Oracle console: allow TCP 80 and 443 in the VCN security list.\n\n'
