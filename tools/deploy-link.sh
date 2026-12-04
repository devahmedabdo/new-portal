#!/usr/bin/env bash
#
# Space Link's relay (D38, backend apps/link): how phones and branches reach an OFFLINE
# laboratory's server at https://<code>.link.spacea.dev. Its own service, its own names and its
# own certificate, so that moving it to a server of its own later is this script pointed at
# that server (SERVER_HOST=…) and the two DNS records moved — nothing else changes.
#
# From any shell (PowerShell swallows `npm run x -- --flag`'s `--`, so each step is its own script):
#   npm run link:cert | link:install | link:verify
#
#   bash tools/deploy-link.sh --cert      # ONE certificate for link.spacea.dev and *.link.spacea.dev
#                                         # (acme.sh with the Porkbun API, DNS-01 — the keys saved on the
#                                         # server by deploy-site.sh --wildcard; asked for again only if not)
#   bash tools/deploy-link.sh --install   # build the relay, put it on the server as space-link
#                                         # (127.0.0.1:5105 for the laboratories, :5106 for the phones),
#                                         # and nginx in front. Refuses until DNS and the certificate exist.
#   bash tools/deploy-link.sh --verify    # what is live, change nothing
#
# Before --cert, at Porkbun (spacea.dev → DNS records):
#   A   link     <server>      (the laboratories' servers dial in here)
#   A   *.link   <server>      (each laboratory's address)
# (`*.spacea.dev` alone may already answer for both; the two records are what lets them MOVE.)
#
# The relay keeps nothing — no database, no file, no log of what passes — and needs only Node:
# MemoryMax 128M. Laboratories only connect from server 1.1.19 with a licence that includes
# `integrations.link` (every offline package's first year).
set -euo pipefail

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"
REMOTE="${SERVER_USER}@${SERVER_HOST}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)
API_REPO="${API_REPO:-/d/Back-End/space-sass}"
LINK_DOMAIN="${LINK_DOMAIN:-link.spacea.dev}"
TUNNEL_PORT=5105
CLIENT_PORT=5106
CERT_DIR="/etc/ssl/spacea-link"
DIR="link"
UNIT="space-link"

step()  { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
info()  { printf '  %s\n' "$*"; }
ok()    { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn()  { printf '  \033[33m!\033[0m %s\n' "$*"; }
die()   { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
remote() { ssh "${SSH_OPTS[@]}" "$REMOTE" "$@"; }

ACTION="${1:-}"
case "$ACTION" in
  --cert|--install|--verify) ;;
  -h|--help|"") awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "${BASH_SOURCE[0]}"; exit 0 ;;
  *) die "Unknown flag: $ACTION  (try --help)" ;;
esac

resolves_here() { # name → does it point at this server?
  local got
  got="$(remote "getent hosts $1 || true" 2>/dev/null | awk '{print $1}' | head -1 | tr -d '\r')"
  [ "$got" = "$SERVER_HOST" ]
}

preflight_dns() {
  resolves_here "${LINK_DOMAIN}" || die "${LINK_DOMAIN} does not point at ${SERVER_HOST}. Add  A  link  ${SERVER_HOST}  at Porkbun."
  resolves_here "check-$(date +%s).${LINK_DOMAIN}" || die "*.${LINK_DOMAIN} does not point at ${SERVER_HOST}. Add  A  *.link  ${SERVER_HOST}  at Porkbun."
  ok "DNS: ${LINK_DOMAIN} and *.${LINK_DOMAIN} → ${SERVER_HOST}"
}

# ── --cert ───────────────────────────────────────────────────────────────────────────────────
cert() {
  step "Preflight"
  preflight_dns
  step "Certificate for ${LINK_DOMAIN} and *.${LINK_DOMAIN} (acme.sh, Porkbun DNS)"
  ssh -t -o ConnectTimeout=20 "$REMOTE" "LINK_DOMAIN='${LINK_DOMAIN}' CERT_DIR='${CERT_DIR}' bash -c '
set -euo pipefail
[ -x ~/.acme.sh/acme.sh ] || { echo \"acme.sh is not installed: run  bash tools/deploy-site.sh --wildcard  first\"; exit 1; }
[ -f ~/.acme.sh/dnsapi/dns_porkbun.sh ] || { echo \"the Porkbun hook is missing: run  bash tools/deploy-site.sh --wildcard  first\"; exit 1; }
# The keys deploy-site.sh --wildcard used are saved in account.conf; asked for only when they are not.
if ! grep -q SAVED_PORKBUN_API_KEY ~/.acme.sh/account.conf 2>/dev/null; then
  read -r -s -p \"Porkbun API key (pk1_…): \" PORKBUN_API_KEY; echo
  read -r -s -p \"Porkbun secret key (sk1_…): \" PORKBUN_SECRET_API_KEY; echo
  export PORKBUN_API_KEY PORKBUN_SECRET_API_KEY
fi
~/.acme.sh/acme.sh --issue --dns dns_porkbun -d \"\$LINK_DOMAIN\" -d \"*.\$LINK_DOMAIN\" --keylength ec-256 --server letsencrypt || [ \$? -eq 2 ]
sudo mkdir -p \"\$CERT_DIR\" && sudo chown \"\$(id -un)\" \"\$CERT_DIR\"
~/.acme.sh/acme.sh --install-cert -d \"\$LINK_DOMAIN\" --ecc \
  --key-file \"\$CERT_DIR/privkey.pem\" --fullchain-file \"\$CERT_DIR/fullchain.pem\" \
  --reloadcmd \"sudo systemctl reload nginx\"
echo \"  certificate in \$CERT_DIR (renewed by acme.sh every 60 days)\"
'"
  ok "done — now: bash tools/deploy-link.sh --install"
}

# ── --install ────────────────────────────────────────────────────────────────────────────────
install() {
  step "Preflight"
  preflight_dns
  remote "sudo test -f ${CERT_DIR}/fullchain.pem" || die "No certificate in ${CERT_DIR}: run  bash tools/deploy-link.sh --cert  first."
  ok "certificate in ${CERT_DIR}"
  remote "command -v node >/dev/null && node -e 'process.exit(Number(process.versions.node.split(\".\")[0]) >= 18 ? 0 : 1)'" || die "The server needs Node 18 or later."
  ok "node $(remote 'node --version' | tr -d '\r')"

  step "Building the relay"
  ( cd "$API_REPO" && npx nest build link ) || die "nest build link failed"
  local entry="dist/apps/link/apps/link/src/main.js"
  [ -f "$API_REPO/$entry" ] || die "Build produced no entry point at $entry"
  ok "built ($(du -sh "$API_REPO/dist/apps/link" | cut -f1) — no node_modules: it needs none)"

  step "Uploading it"
  local bundle
  bundle="$(mktemp -t link-XXXXXX).tgz"
  ( cd "$API_REPO" && tar -czf "$bundle" dist/apps/link )
  remote "mkdir -p ~/${DIR}"
  scp "${SSH_OPTS[@]}" -q "$bundle" "${REMOTE}:~/${DIR}/deploy.tgz"
  rm -f "$bundle"
  ok "uploaded"

  step "The service and nginx"
  remote "DIR='${DIR}' UNIT='${UNIT}' LINK_DOMAIN='${LINK_DOMAIN}' TUNNEL_PORT='${TUNNEL_PORT}' CLIENT_PORT='${CLIENT_PORT}' CERT_DIR='${CERT_DIR}' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
cd ~/"$DIR"
rm -rf dist && tar -xzf deploy.tgz && rm -f deploy.tgz

sudo tee /etc/systemd/system/${UNIT}.service >/dev/null <<UNIT_FILE
[Unit]
Description=Space Link relay (D38)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$HOME/${DIR}
Environment=NODE_ENV=production
Environment=LINK_TUNNEL_PORT=${TUNNEL_PORT}
Environment=LINK_CLIENT_PORT=${CLIENT_PORT}
Environment=LINK_DOMAIN=${LINK_DOMAIN}
ExecStart=/usr/bin/env node dist/apps/link/apps/link/src/main.js
Restart=always
RestartSec=3
# Bytes in, bytes out: a ceiling far above what it uses keeps a fault its own.
MemoryMax=128M

[Install]
WantedBy=multi-user.target
UNIT_FILE
sudo systemctl daemon-reload
sudo systemctl enable ${UNIT} >/dev/null
sudo systemctl restart ${UNIT}

ESCAPED="${LINK_DOMAIN//./\\.}"
sudo tee /etc/nginx/sites-available/00-spacea-link >/dev/null <<NGINX
# Space Link (D38) — tools/deploy-link.sh writes this file; edit it there.
map \$http_upgrade \$space_link_connection { default close; websocket upgrade; }

server {
    listen 80;
    listen [::]:80;
    server_name ${LINK_DOMAIN} ~^[a-z0-9-]+\.${ESCAPED}\$;
    location / { return 301 https://\$host\$request_uri; }
}

# The laboratories' servers dial in: one long connection each, upgraded to the relay's own protocol.
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name ${LINK_DOMAIN};
    ssl_certificate ${CERT_DIR}/fullchain.pem;
    ssl_certificate_key ${CERT_DIR}/privkey.pem;
    location = /tunnel {
        proxy_pass http://127.0.0.1:${TUNNEL_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
        proxy_read_timeout 1d;
        proxy_send_timeout 1d;
    }
    location = /health { proxy_pass http://127.0.0.1:${TUNNEL_PORT}; }
    location / { return 404; }
}

# Each laboratory at <code>.${LINK_DOMAIN}: every connection handed to the relay as it came, the
# client's address in X-Real-IP (set HERE, so a client cannot choose it), closed after one request
# unless it is the socket's upgrade.
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name ~^[a-z0-9-]+\.${ESCAPED}\$;
    ssl_certificate ${CERT_DIR}/fullchain.pem;
    ssl_certificate_key ${CERT_DIR}/privkey.pem;
    # What a laboratory's people open is theirs: no access log here — and a link code travels in
    # the URL a QR opens (/link/pair?code=…).
    access_log off;
    client_max_body_size 50m;
    location / {
        proxy_pass http://127.0.0.1:${CLIENT_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$space_link_connection;
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 1d;
        proxy_send_timeout 1d;
    }
}
NGINX
sudo ln -sfn /etc/nginx/sites-available/00-spacea-link /etc/nginx/sites-enabled/00-spacea-link
if ! sudo nginx -t 2>/tmp/nginx-test; then
  cat /tmp/nginx-test
  sudo rm -f /etc/nginx/sites-enabled/00-spacea-link
  echo "  nginx refused the link site — removed it again, nothing else changed"; exit 1
fi
sudo systemctl reload nginx
sleep 2
systemctl is-active --quiet ${UNIT} || { sudo journalctl -u ${UNIT} -n 30 --no-pager; exit 1; }
echo "  ${UNIT} running; nginx reloaded"
REMOTE_SCRIPT
  ok "live"
  verify
}

# ── --verify ─────────────────────────────────────────────────────────────────────────────────
verify() {
  step "What is live"
  info "relay:            https://${LINK_DOMAIN}/health → $(curl -s -m 15 "https://${LINK_DOMAIN}/health" || echo 'no answer')  (a count, never who)"
  info "a laboratory:     https://verify-probe.${LINK_DOMAIN}/ → $(curl -s -o /dev/null -w '%{http_code}' -m 15 "https://verify-probe.${LINK_DOMAIN}/" || echo 000)  (503 = the relay, saying it is not connected)"
  info "the tunnel door:  https://${LINK_DOMAIN}/tunnel → $(curl -s -m 15 -H 'Connection: Upgrade' -H 'Upgrade: space-link' "https://${LINK_DOMAIN}/tunnel" || echo 'no answer')  (bad-request = there, refusing a server with no licence)"
}

remote 'echo ok' >/dev/null 2>&1 || die "Cannot SSH to ${REMOTE}."
case "$ACTION" in
  --cert) cert ;;
  --install) install ;;
  --verify) verify ;;
esac
printf '\n\033[1;32mDone.\033[0m\n\n'
