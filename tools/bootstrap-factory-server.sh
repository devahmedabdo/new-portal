#!/usr/bin/env bash
#
# Provision a bare Ubuntu server to host the factory ERP. Run ONCE per server;
# `deploy-factory.sh` handles every deploy after it.
#
#   bash tools/bootstrap-factory-server.sh
#   SERVER_HOST=1.2.3.4 SERVER_USER=ubuntu bash tools/bootstrap-factory-server.sh
#
# Before running, the server needs two things done by hand, because neither can
# be done without the password this script does not have:
#
#   1. Your SSH public key in ~/.ssh/authorized_keys
#   2. Passwordless sudo:
#        echo "$USER ALL=(ALL) NOPASSWD:ALL" | sudo tee /etc/sudoers.d/90-$USER
#        sudo chmod 440 /etc/sudoers.d/90-$USER
#
# It is safe to re-run: every step checks for what it would create.
#
# ── What gets installed, and why each one is not optional ────────────────────
#
#   Node 22     — runs the API.
#   MongoDB 8   — the ERP's own database, separate from the lab's.
#   Redis       — NOT optional, despite the ERP having no cache code of its own.
#                 It imports RbacModule, which imports CacheModule, and
#                 PermissionsGuard reads the permission cache on EVERY guarded
#                 request. Without Redis the app boots and then refuses
#                 everything a signed-in user tries to do.
#   nginx       — serves the built Angular app, with the SPA fallback that makes
#                 deep links and page refreshes work.
#
# The API is served DIRECTLY on its own port rather than proxied under a path.
# That is deliberate: the notification centre hands the API origin to
# socket.io's `io()`, and a reverse proxy silently drops a WebSocket upgrade
# unless it is given `Upgrade` and `Connection` headers explicitly. Going
# straight to the port removes a whole class of invisible failure.
#
set -euo pipefail

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"
API_PORT="${API_PORT:-5002}"
SEED_USERNAME="${SEED_USERNAME:-admin}"
SEED_PASSWORD="${SEED_PASSWORD:-123456}"

REMOTE="${SERVER_USER}@${SERVER_HOST}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)

step() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die()  { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

ssh "${SSH_OPTS[@]}" "$REMOTE" 'echo ok' >/dev/null 2>&1 \
  || die "Cannot SSH to ${REMOTE} — add your public key to its ~/.ssh/authorized_keys"
ssh "${SSH_OPTS[@]}" "$REMOTE" 'sudo -n true' 2>/dev/null \
  || die "sudo still wants a password on ${REMOTE} — see the header of this file"

step "Installing packages on ${REMOTE}"
ssh "${SSH_OPTS[@]}" "$REMOTE" "API_PORT='${API_PORT}' SEED_USERNAME='${SEED_USERNAME}' SEED_PASSWORD='${SEED_PASSWORD}' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

sudo apt-get update -qq

if ! command -v node >/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null 2>&1
  sudo apt-get install -y -qq nodejs
fi

if ! command -v mongod >/dev/null; then
  curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc \
    | sudo gpg -o /usr/share/keyrings/mongodb-server-8.0.gpg --dearmor --yes
  . /etc/os-release
  echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu ${VERSION_CODENAME}/mongodb-org/8.0 multiverse" \
    | sudo tee /etc/apt/sources.list.d/mongodb-org-8.0.list >/dev/null
  sudo apt-get update -qq
  sudo apt-get install -y -qq mongodb-org
fi

command -v redis-server >/dev/null || sudo apt-get install -y -qq redis-server
command -v nginx        >/dev/null || sudo apt-get install -y -qq nginx

sudo systemctl enable --now mongod redis-server nginx
echo "  node $(node -v) · mongo $(mongod --version | head -1 | awk '{print $3}') · $(nginx -v 2>&1 | cut -d/ -f2)"

# ── the application's own directory and secrets ─────────────────────────────
mkdir -p ~/erp/uploads/erp ~/erp/storage

if [ -f ~/erp/.env ]; then
  echo "  .env already exists — left untouched (it holds the JWT secret in use)"
else
  # Generated ON the server: it never crosses the network, never appears in a
  # terminal transcript, and is not the development secret.
  cat > ~/erp/.env <<ENVFILE
NODE_ENV=production

ERP_PORT=${API_PORT}
ERP_MONGO_URI=mongodb://127.0.0.1:27017/erp

# Read by jwt.config as 'jwt.secret'. The access-token lifetime is deliberately
# NOT set: the config defaults to 15m outside development, which is correct, and
# JWT_EXPIRES_IN is not the key it reads (that would be JWT_ACCESS_EXPIRES_IN).
JWT_SECRET=$(openssl rand -hex 48)

# CacheModule does Number(process.env.REDIS_PORT); unset becomes NaN, so both
# are set explicitly rather than left to a default.
REDIS_HOST=127.0.0.1
REDIS_PORT=6379

EXPORT_STORAGE_DIR=storage

# Used once, by ErpSeedService, and only while no ERP user exists. It never
# resets an existing account's password.
ERP_SEED_USERNAME=${SEED_USERNAME}
ERP_SEED_PASSWORD=${SEED_PASSWORD}
ENVFILE
  chmod 600 ~/erp/.env
  echo "  .env written with a freshly generated JWT secret"
fi

# ── the service ─────────────────────────────────────────────────────────────
sudo tee /etc/systemd/system/erp.service >/dev/null <<UNIT
[Unit]
Description=Space ERP API (factory)
After=network.target mongod.service redis-server.service
Requires=mongod.service

[Service]
Type=simple
User=${USER}
WorkingDirectory=${HOME}/erp
EnvironmentFile=${HOME}/erp/.env
ExecStart=/usr/bin/node dist/apps/erp/apps/erp/src/main.js
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable erp >/dev/null 2>&1

# ── the web server ──────────────────────────────────────────────────────────
sudo mkdir -p /var/www/factory
sudo tee /etc/nginx/sites-available/factory >/dev/null <<'CONF'
server {
    listen 80 default_server;
    server_name _;

    root /var/www/factory;
    index index.html;

    # Angular owns the routing. Without this every deep link and every refresh
    # away from "/" is a 404 from nginx before Angular ever loads.
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Build assets carry a content hash, so the same name is always the same
    # bytes and can be cached hard.
    location ~* \.(?:js|css|woff2?|svg|png|jpg|jpeg|gif|ico)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # index.html must never be cached: it names the hashed chunks, and a stale
    # copy asks for chunks the current deploy no longer has.
    location = /index.html {
        add_header Cache-Control "no-store";
    }

    client_max_body_size 25m;
}
CONF
sudo rm -f /etc/nginx/sites-enabled/default
sudo ln -sf /etc/nginx/sites-available/factory /etc/nginx/sites-enabled/factory
sudo nginx -t >/dev/null && sudo systemctl reload nginx

# ── the firewall ────────────────────────────────────────────────────────────
# SSH first, always. Enabling ufw without it locks the door from the inside and
# the only way back in is the hosting provider's console.
sudo ufw allow OpenSSH >/dev/null
sudo ufw allow 80/tcp >/dev/null
sudo ufw allow ${API_PORT}/tcp >/dev/null
sudo ufw --force enable >/dev/null
echo "  firewall: 22, 80, ${API_PORT}"
REMOTE_SCRIPT

ok "server provisioned"

step "Next"
printf '  bash tools/deploy-factory.sh --seed-chart\n'
printf '  then open http://%s\n' "$SERVER_HOST"
