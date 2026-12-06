#!/usr/bin/env bash
#
# Deploy the LAB side of the platform — the portal and the laboratory
# lab app, and the two APIs behind them — to the server.
#
#   bash tools/deploy-lab.sh                 # everything
#   bash tools/deploy-lab.sh --frontend      # the two Angular apps only
#   bash tools/deploy-lab.sh --backend       # the two APIs only (and the gateway, once installed)
#   bash tools/deploy-lab.sh --portal        # the portal and the admin API only — the lab is left as it is
#   bash tools/deploy-lab.sh --whatsapp      # the WhatsApp gateway only — installs and wires it
#   bash tools/deploy-lab.sh --party         # the watch party only — its API, app, site and certificate
#   bash tools/deploy-lab.sh --nginx         # (re)write the two site files
#   bash tools/deploy-lab.sh --certs         # issue TLS for both names
#   bash tools/deploy-lab.sh --verify        # check what is live, change nothing
#
# On Windows use Git Bash, or `tools\deploy-lab.cmd`.
#
# ── What this deploys, and where ──────────────────────────────────────────────
#
#   portal.spacea.dev   /var/www/portal   →  admin API   127.0.0.1:5001  (~/admin)
#   lab.spacea.dev      /var/www/lab      →  lab API     127.0.0.1:5000  (~/lab)
#                                            worker      (no port)       (~/worker)
#                       (internal only)      WhatsApp gateway 127.0.0.1:5003 (~/whatsapp)
#   (party.spacea.dev   /var/www/party    →  party API   127.0.0.1:5004  (~/party) — REMOVED)
#
# The watch party (`apps/party`, `projects/party`) shares nothing with the lab
# but this box: its own database (`party`), no logins, no secrets. It was
# REMOVED from the server on 2026-11-25 at the owner's request, to leave the
# 2 GB box to the laboratories: service, site, certificate, files and its
# database. A routine deploy skips it, because it looks for `~/party/.env`;
# `--party` would install it again — service, site, certificate — and from
# then on a routine deploy would keep it current with the rest.
#
# The gateway (`apps/whatsapp`) is how a laboratory sends results on WhatsApp.
# It has its own database (`whatsapp`), is never proxied by nginx (the lab
# API talks to it server to server, and ufw keeps 5003 closed), and is wired to
# the lab API ONCE: `--whatsapp` issues it an API key and a receipts webhook
# and writes the three WA_GATEWAY_* settings into ~/lab/.env. After that a
# `--backend` deploy keeps it current like the other services.
#
# All three share one MongoDB database, because the lab API resolves a
# login's serviceCode against the Tenant collection the portal writes.
#
# Each app and its API share ONE origin, with nginx proxying `/api` to the
# port — the same arrangement the factory already uses on this box. It is what
# keeps one certificate per name, and it is why the production `environment.ts`
# of both apps derives its base URL from `location` instead of naming a host.
#
# ── What this encodes, and why each line is here ──────────────────────────────
#
# The same hard-won rules as `deploy-factory.sh`, which shares this server:
#
#  * Angular is built HERE, never on the server. The box has 1.9 GB of RAM and
#    a production build wants more than that — it is killed by the OOM reaper
#    partway through, which looks like a hung deploy.
#
#  * The @space/* libraries are rebuilt from `space-libs` before the apps. The
#    apps link its dist/ folders, so without this a deploy ships whatever was
#    last built there — stale library code, silently, whenever the libraries
#    were edited with no watch running.
#
#  * The i18n translation files ride along with each API. `nest build` compiles
#    TypeScript and does not copy JSON, and `I18nModule` reads them from the
#    working directory at RUN time; without them the service dies on boot.
#
#  * An API's `.env` is written ONCE and never touched again. It holds a JWT
#    secret generated on the server; overwriting it would invalidate every
#    token in issue and sign everybody out.
#
#  * `npm ci` runs only when package-lock.json actually changed.
#
#  * The web build is unpacked beside the live one and swapped in. Extracting
#    over the live directory serves a mix of old and new hashed chunks, and any
#    browser that loads index.html in that window asks for chunks that are not
#    there.
#
#  * SEEDING IS NOT A STEP HERE. The admin API seeds itself on boot: the first
#    operator (when no admin user exists), the platform catalogue template and
#    the plans, each idempotent. That is exactly "admin data and the catalogue,
#    nothing else" — no tenants, no demo records. Set ADMIN_SEED_USERNAME /
#    ADMIN_SEED_PASSWORD in `~/admin/.env` BEFORE the first boot, because the
#    seed is skipped for ever once one admin exists.
#
set -euo pipefail

# ── configuration ────────────────────────────────────────────────────────────

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"

PORTAL_DOMAIN="${PORTAL_DOMAIN:-portal.spacea.dev}"
LAB_DOMAIN="${LAB_DOMAIN:-lab.spacea.dev}"
ADMIN_PORT="${ADMIN_PORT:-5001}"
LAB_PORT="${LAB_PORT:-5000}"
WA_PORT="${WA_PORT:-5003}"
PARTY_DOMAIN="${PARTY_DOMAIN:-party.spacea.dev}"
PARTY_PORT="${PARTY_PORT:-5004}"

# The repositories. Override any of them if your checkout lives elsewhere.
WEB_REPO="${WEB_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
LIBS_REPO="${LIBS_REPO:-$WEB_REPO/../space-libs}"
API_REPO="${API_REPO:-/d/Back-End/space-sass}"

REMOTE="${SERVER_USER}@${SERVER_HOST}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)

# The ACME webroot the factory site already serves on :80 — certbot renews
# through it, so a new name needs no server restart to be validated.
ACME_ROOT="/var/www/acme"

# ── output helpers ───────────────────────────────────────────────────────────

step()  { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
info()  { printf '  %s\n' "$*"; }
ok()    { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn()  { printf '  \033[33m!\033[0m %s\n' "$*"; }
die()   { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

remote() { ssh "${SSH_OPTS[@]}" "$REMOTE" "$@"; }

# ── argument parsing ─────────────────────────────────────────────────────────

DO_WEB=true
DO_API=true
DO_WA=false
DO_PARTY=false
DO_PORTAL=false
DO_NGINX=false
DO_CERTS=false
VERIFY_ONLY=false

while [ $# -gt 0 ]; do
  case "$1" in
    --frontend|--web) DO_API=false ;;
    --backend|--api)  DO_WEB=false ;;
    --whatsapp)       DO_WA=true; DO_WEB=false; DO_API=false ;;
    --party)          DO_PARTY=true; DO_WEB=false; DO_API=false ;;
    --portal)         DO_PORTAL=true; DO_WEB=false; DO_API=false ;;
    --nginx)          DO_NGINX=true; DO_WEB=false; DO_API=false ;;
    --certs)          DO_CERTS=true; DO_WEB=false; DO_API=false ;;
    --verify)         VERIFY_ONLY=true; DO_WEB=false; DO_API=false ;;
    -h|--help)        sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *)                die "Unknown flag: $1  (try --help)" ;;
  esac
  shift
done

# ── preflight ────────────────────────────────────────────────────────────────

preflight() {
  step "Preflight"

  remote 'echo ok' >/dev/null 2>&1 \
    || die "Cannot SSH to ${REMOTE}. Is your key in the server's ~/.ssh/authorized_keys?"
  ok "SSH to ${REMOTE}"

  if $DO_WEB; then
    [ -d "$WEB_REPO/projects/portal" ] || die "No Angular workspace at $WEB_REPO"
    ok "web repo   $WEB_REPO"
    [ -f "$LIBS_REPO/tools/build.mjs" ] || die "No libraries workspace at $LIBS_REPO (set LIBS_REPO=...)"
    ok "libs repo  $LIBS_REPO"
  fi

  if $DO_API; then
    [ -d "$API_REPO/apps/admin" ] || die "No admin API source at $API_REPO (set API_REPO=...)"
    [ -d "$API_REPO/apps/lab" ] || die "No lab API source at $API_REPO"
    [ -d "$API_REPO/apps/worker" ] || die "No worker source at $API_REPO"
    [ -d "$API_REPO/libs/i18n/src/translation" ] || die "No translations at $API_REPO/libs/i18n/src/translation"
    ok "api repo   $API_REPO"
  fi

  if $DO_WA; then
    [ -d "$API_REPO/apps/whatsapp" ] || die "No WhatsApp gateway source at $API_REPO/apps/whatsapp"
    ok "gateway    $API_REPO/apps/whatsapp"
  fi

  if $DO_PARTY; then
    [ -d "$API_REPO/apps/party" ] || die "No party API source at $API_REPO/apps/party"
    [ -d "$WEB_REPO/projects/party" ] || die "No party app at $WEB_REPO/projects/party"
    [ -f "$LIBS_REPO/tools/build.mjs" ] || die "No libraries workspace at $LIBS_REPO (set LIBS_REPO=...)"
    ok "party      $API_REPO/apps/party + $WEB_REPO/projects/party"
  fi

  # A name that still points at the registrar's parking is the one failure that
  # looks like a broken deploy but is a DNS record. Said here rather than at the
  # end, because nothing downstream — certbot least of all — can work around it.
  local domains=("$PORTAL_DOMAIN" "$LAB_DOMAIN")
  $DO_PARTY && domains+=("$PARTY_DOMAIN")
  for domain in "${domains[@]}"; do
    local resolved
    resolved="$(remote "getent hosts ${domain} || true" 2>/dev/null | awk '{print $1}' | head -1 | tr -d '\r')"
    if [ "$resolved" != "$SERVER_HOST" ]; then
      warn "$domain resolves to ${resolved:-nothing}, not $SERVER_HOST — it will not be reachable until its A record points here"
    else
      ok "$domain → $SERVER_HOST"
    fi
  done
}

# ── one API ──────────────────────────────────────────────────────────────────
#
# $1 nest project (admin|lab)   $2 remote dir   $3 port   $4 systemd unit
# $5 / $6 (optional) the dir and unit this API ran under BEFORE a rename — see
#   "a renamed API" below.

deploy_one_api() {
  local project="$1" dir="$2" port="$3" unit="$4" legacy_dir="${5:-}" legacy_unit="${6:-}"

  step "Building the ${project} API"
  ( cd "$API_REPO" && npx nest build "$project" ) || die "nest build ${project} failed"
  local entry="dist/apps/${project}/apps/${project}/src/main.js"
  [ -f "$API_REPO/$entry" ] || die "Build produced no entry point at $entry"
  ok "built"

  step "Uploading the ${project} API"
  local bundle
  bundle="$(mktemp -t "${project}-XXXXXX").tgz"
  ( cd "$API_REPO" && tar -czf "$bundle" \
      "dist/apps/${project}" \
      libs/i18n/src/translation \
      package.json package-lock.json )
  info "$(du -h "$bundle" | cut -f1) bundle"
  remote "mkdir -p ~/${dir}"
  scp "${SSH_OPTS[@]}" -q "$bundle" "${REMOTE}:~/${dir}/deploy.tgz"
  rm -f "$bundle"
  ok "uploaded"

  step "Installing and (re)starting ${unit}"
  remote "DIR='${dir}' PORT='${port}' UNIT='${unit}' PROJECT='${project}' LEGACY_DIR='${legacy_dir}' LEGACY_UNIT='${legacy_unit}' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
cd ~/"$DIR"

# A renamed API — the lab API ran as ~/tenant and space-tenant until it was
# renamed. Once, on the first deploy under the new name: stop the old service,
# MOVE its folder's contents here (the .env with the JWT secret in use and the
# WhatsApp settings, uploads, node_modules), and drop the old unit, so the new
# one below is created in its place. Moving rather than copying is what keeps
# every token valid and every uploaded result picture where it was. Skipped for
# ever once this folder has an .env of its own.
if [ -n "$LEGACY_DIR" ] && [ -d ~/"$LEGACY_DIR" ] && [ ! -f .env ]; then
  echo "  renaming: ~/${LEGACY_DIR} → ~/${DIR}, ${LEGACY_UNIT} → ${UNIT}"
  sudo systemctl stop "$LEGACY_UNIT" 2>/dev/null || true
  sudo systemctl disable "$LEGACY_UNIT" >/dev/null 2>&1 || true
  shopt -s dotglob
  mv ~/"$LEGACY_DIR"/* ./
  shopt -u dotglob
  rmdir ~/"$LEGACY_DIR"
  rm -rf "dist/apps/${LEGACY_DIR}"
  sudo rm -f "/etc/systemd/system/${LEGACY_UNIT}.service"
  sudo systemctl daemon-reload
  echo "  moved: .env, uploads and dependencies kept"
fi

before=$(sha1sum package-lock.json 2>/dev/null | cut -d' ' -f1 || echo none)
tar -xzf deploy.tgz && rm -f deploy.tgz
after=$(sha1sum package-lock.json | cut -d' ' -f1)
if [ "$before" != "$after" ]; then
  echo "  dependencies changed — running npm ci"
  npm ci --omit=dev --no-audit --no-fund >/dev/null 2>&1
else
  echo "  dependencies unchanged — skipping npm ci"
fi

mkdir -p uploads storage

# Written once. The JWT secret is generated HERE, and rewriting it would
# invalidate every token in issue.
if [ -f .env ]; then
  echo "  .env already exists — left untouched (it holds the JWT secret in use)"
else
  umask 077
  if [ "$PROJECT" = "whatsapp" ]; then
  {
    # The gateway: its OWN database (it holds every linked number's WhatsApp
    # session keys), its own JWT secret for its operators, and the first
    # operator's password — read only on a database with no operator yet, and
    # what the one-time wiring below signs in with.
    echo "NODE_ENV=production"
    echo "WA_PORT=${PORT}"
    echo "WA_MONGO_URI=mongodb://127.0.0.1:27017/whatsapp"
    echo "JWT_SECRET=$(openssl rand -hex 48)"
    echo "REDIS_HOST=127.0.0.1"
    echo "REDIS_PORT=6379"
    echo "STORAGE_UPLOAD_DIR=uploads"
    echo "WA_SEED_USERNAME=admin"
    echo "WA_SEED_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)"
  } > .env
  echo "  .env written with a fresh JWT secret and operator password"
  elif [ "$PROJECT" = "party" ]; then
  {
    # The watch party: its OWN database and nothing else — no logins, so no
    # JWT secret; no queues, so no Redis.
    echo "NODE_ENV=production"
    echo "PARTY_PORT=${PORT}"
    echo "PARTY_MONGO_URI=mongodb://127.0.0.1:27017/party"
  } > .env
  echo "  .env written (party: port and database only)"
  else
  {
    echo "NODE_ENV=production"
    echo "PORT=${PORT}"
    # ONE database for all three. The lab API resolves the serviceCode
    # typed at login against the Tenant collection the PORTAL writes, so a
    # database each would mean a laboratory that exists in the portal and
    # cannot be logged into. The ERP keeps its own `erp` database.
    echo "MONGO_URI=mongodb://127.0.0.1:27017/space"
    echo "JWT_SECRET=$(openssl rand -hex 48)"
    echo "JWT_EXPIRES_IN=7d"
    echo "REDIS_HOST=127.0.0.1"
    echo "REDIS_PORT=6379"
    echo "EXPORT_STORAGE_DIR=storage"
    if [ "$PROJECT" = "admin" ]; then
      # Read ONLY on a database with no admin user. Change them here before the
      # first boot; afterwards the seed is skipped for ever and the password is
      # changed through the portal.
      echo "ADMIN_SEED_USERNAME=superadmin"
      echo "ADMIN_SEED_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
    fi
  } > .env
  echo "  .env written with a freshly generated JWT secret"
  fi
fi

# The unit, if this box has never run this service. Idempotent: an existing
# unit file is left as it is, because it may have been tuned on the server.
if [ ! -f /etc/systemd/system/${UNIT}.service ]; then
  sudo tee /etc/systemd/system/${UNIT}.service >/dev/null <<UNIT_FILE
[Unit]
Description=Space ${PROJECT^} API
After=network-online.target mongod.service redis-server.service
Wants=network-online.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$HOME/${DIR}
EnvironmentFile=$HOME/${DIR}/.env
ExecStart=/usr/bin/node dist/apps/${PROJECT}/apps/${PROJECT}/src/main.js
Restart=always
RestartSec=5
# The box has under 2 GB and already runs the ERP and mongod. A ceiling turns
# a leak into one restarted service rather than an OOM reaper that picks a
# victim of its own.
MemoryMax=420M

[Install]
WantedBy=multi-user.target
UNIT_FILE
  sudo systemctl daemon-reload
  sudo systemctl enable ${UNIT} >/dev/null
  echo "  ${UNIT}.service created and enabled"
fi

sudo systemctl restart ${UNIT}
REMOTE_SCRIPT

  # The worker has no HTTP surface — it is an application context that drains
  # queues — so "did it stay up" is the only check there is for it.
  if [ -z "$port" ]; then
    sleep 5
    remote "systemctl is-active --quiet ${unit}" \
      || { remote "sudo journalctl -u ${unit} -n 40 --no-pager" || true; die "${unit} did not stay up — logs above"; }
    ok "${project} is running"
    return
  fi

  # systemd reports "active" the instant it forks, long before Nest has
  # connected to Mongo and mapped its routes. Waiting for the PORT to answer is
  # the only check that means the service is really up.
  info "waiting for the ${project} API to answer..."
  # An API with logins answers /auth/profile with 401; the party has no logins
  # (a 404 there), so it answers its own /health instead.
  local health='/auth/profile' expected='401|403|200'
  if [ "$project" = "party" ]; then health='/health'; expected='200'; fi
  local waited=0
  until remote "curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:${port}${health} | grep -qE '${expected}'" 2>/dev/null; do
    waited=$((waited + 2))
    [ "$waited" -ge 60 ] && {
      remote "sudo journalctl -u ${unit} -n 40 --no-pager" || true
      die "${project} API did not come up within 60s — logs above"
    }
    sleep 2
  done
  ok "${project} API is answering after ${waited}s"
}

# ── the WhatsApp gateway, wired to the lab API ───────────────────────────────
#
# Once per server. Signs in to the gateway as its seeded operator, issues an
# API key that is NOT pinned to a number (the lab API opens one number per
# laboratory, `lab_<tenantId>`) and a webhook for delivery receipts, then
# writes WA_GATEWAY_URL / _API_KEY / _WEBHOOK_SECRET into ~/lab/.env (the
# previous file kept as .env.before-whatsapp) and restarts the lab API.
#
# Skipped when ~/lab/.env already names a gateway key: running it twice
# would issue a second key and a second webhook. Every secret stays on the
# server — read from one .env and written to the other inside one process.

wire_whatsapp() {
  step "Wiring the lab API to the WhatsApp gateway"
  if remote "grep -qE '^WA_GATEWAY_API_KEY=.+' ~/lab/.env"; then
    ok "already wired — ~/lab/.env names a gateway key (left untouched)"
    return
  fi

  remote "WA_PORT='${WA_PORT}' LAB_PORT='${LAB_PORT}' node -" <<'REMOTE_NODE' || die "wiring failed — nothing was written to ~/lab/.env"
const fs = require('fs');
const crypto = require('crypto');
const home = process.env.HOME;
const readEnv = (file) => Object.fromEntries(
  fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean)
    .map(([, k, v]) => [k, v.trim().replace(/^(['"])(.*)\1$/, '$2')]),
);
const gwEnv = readEnv(home + '/whatsapp/.env');
const GW = 'http://127.0.0.1:' + process.env.WA_PORT;
const LAB = 'http://127.0.0.1:' + process.env.LAB_PORT;

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(GW + path, {
    method,
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, value: json && 'data' in json && 'success' in json ? json.data : json };
}

(async () => {
  const login = await call('/auth/login', { method: 'POST', body: { username: gwEnv.WA_SEED_USERNAME || 'admin', password: gwEnv.WA_SEED_PASSWORD } });
  const token = login.value && login.value.access_token;
  if (!token) throw new Error('gateway sign-in refused (' + login.status + ') — was the seeded operator password changed?');

  const key = await call('/api-keys', { method: 'POST', token, body: {
    name: 'Lab API (' + require('os').hostname() + ')',
    description: 'Sends laboratory results. Unpinned: the lab API opens one number per laboratory.',
    permissions: ['wa_sessions:view', 'wa_sessions:create', 'wa_sessions:update', 'wa_sessions:command', 'wa_messages:view', 'wa_messages:create'],
  } });
  if (key.status !== 201 || !key.value.key) throw new Error('API key refused (' + key.status + ')');

  const secret = crypto.randomBytes(24).toString('hex');
  const hook = await call('/webhooks', { method: 'POST', token, body: {
    name: 'Lab API delivery receipts',
    url: LAB + '/integrations/whatsapp/webhook',
    secret,
    events: ['message.sent', 'message.status', 'message.failed', 'message.revoked'],
  } });
  if (hook.status !== 201) throw new Error('webhook refused (' + hook.status + ')');

  const envFile = home + '/lab/.env';
  const text = fs.readFileSync(envFile, 'utf8');
  fs.writeFileSync(home + '/lab/.env.before-whatsapp', text, { mode: 0o600 });
  const kept = text.split(/\r?\n/).filter((l) => !/^WA_GATEWAY_(URL|API_KEY|WEBHOOK_SECRET)=/.test(l));
  while (kept.length && kept[kept.length - 1] === '') kept.pop();
  kept.push('', '# WhatsApp gateway (~/whatsapp, internal) — written once by deploy-lab.sh --whatsapp',
    'WA_GATEWAY_URL=' + GW, 'WA_GATEWAY_API_KEY=' + key.value.key, 'WA_GATEWAY_WEBHOOK_SECRET=' + secret, '');
  fs.writeFileSync(envFile, kept.join('\n'), { mode: 0o600 });
  console.log('  API key ' + key.value._id + ' issued, webhook ' + hook.value._id + ' → ' + LAB + '/integrations/whatsapp/webhook');
})().catch((err) => { console.error('  ' + err.message); process.exit(1); });
REMOTE_NODE
  ok "gateway key and webhook issued; ~/lab/.env updated (previous copy: .env.before-whatsapp)"

  remote "sudo systemctl restart space-lab"
  local waited=0
  until remote "curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:${LAB_PORT}/auth/profile | grep -qE '401|403|200'" 2>/dev/null; do
    waited=$((waited + 2))
    [ "$waited" -ge 60 ] && { remote "sudo journalctl -u space-lab -n 40 --no-pager" || true; die "lab API did not come back within 60s — logs above"; }
    sleep 2
  done
  ok "lab API restarted with the gateway configured (${waited}s)"
}

# ── the platform's own WhatsApp number (portal) ──────────────────────────────
#
# Once: makes the gateway's `platform` number, a key PINNED to it and a webhook
# to the admin API, and writes PLATFORM_WA_* into ~/admin/.env — the portal's
# *WhatsApp* screens (`apps/admin/src/modules/whatsapp/FRONTEND.md` §6). The
# script is the space-sass one, piped to `node -`; the operator's password is
# read from ~/whatsapp/.env on the server, never passed on a command line.
#
# Skipped when ~/admin/.env already names a PLATFORM_WA_API_KEY, or when the
# gateway is not installed. The number is linked afterwards, in the portal.

wire_platform_whatsapp() {
  step "Wiring the admin API to the platform's WhatsApp number"
  if ! remote "test -f ~/whatsapp/.env"; then
    ok "no gateway on this server — skipped"
    return
  fi
  if remote "grep -qE '^PLATFORM_WA_API_KEY=.+' ~/admin/.env"; then
    ok "already wired — ~/admin/.env names a platform key (left untouched)"
    return
  fi
  remote "WA_GATEWAY='http://127.0.0.1:${WA_PORT}' WA_ENV_FILE=\"\$HOME/whatsapp/.env\" ADMIN_URL='http://127.0.0.1:${ADMIN_PORT}' ENV_FILE=\"\$HOME/admin/.env\" node -" \
    < "$API_REPO/scripts/wire-platform-whatsapp.js" || die "platform WhatsApp wiring failed — nothing was written to ~/admin/.env"
  remote "sudo systemctl restart space-admin"
  local waited=0
  until remote "curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:${ADMIN_PORT}/whatsapp/status | grep -qE '401|403|200'" 2>/dev/null; do
    waited=$((waited + 2))
    [ "$waited" -ge 60 ] && { remote "sudo journalctl -u space-admin -n 40 --no-pager" || true; die "admin API did not come back within 60s — logs above"; }
    sleep 2
  done
  ok "admin API restarted with the platform's number configured (${waited}s) — link it in the portal: WhatsApp settings"
}

# ── the shared libraries ─────────────────────────────────────────────────────

build_libs() {
  step "Building the @space libraries"
  ( cd "$LIBS_REPO" && npm run build ) || die "space-libs build failed"
  ok "built"
}

# ── one Angular app ──────────────────────────────────────────────────────────
#
# $1 ng project   $2 dist dir   $3 remote web root

deploy_one_web() {
  local project="$1" dist="$2" root="$3"

  step "Building ${project}"
  ( cd "$WEB_REPO" && npx ng build "$project" ) || die "ng build ${project} failed"
  [ -f "$WEB_REPO/dist/${dist}/browser/index.html" ] || die "Build produced no index.html"
  ok "built"

  step "Uploading ${project}"
  local bundle
  bundle="$(mktemp -t "web-${project}-XXXXXX").tgz"
  ( cd "$WEB_REPO/dist/${dist}/browser" && tar -czf "$bundle" . )
  info "$(du -h "$bundle" | cut -f1) bundle"
  scp "${SSH_OPTS[@]}" -q "$bundle" "${REMOTE}:~/web-${project}.tgz"
  rm -f "$bundle"

  remote "PROJECT='${project}' ROOT='${root}' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
rm -rf /tmp/${PROJECT}-next && mkdir -p /tmp/${PROJECT}-next
tar -xzf ~/web-${PROJECT}.tgz -C /tmp/${PROJECT}-next && rm -f ~/web-${PROJECT}.tgz

sudo rm -rf ${ROOT}.old
if [ -d ${ROOT} ]; then sudo mv ${ROOT} ${ROOT}.old; fi
sudo mv /tmp/${PROJECT}-next ${ROOT}
sudo chown -R www-data:www-data ${ROOT}
sudo systemctl reload nginx
REMOTE_SCRIPT
  ok "swapped in (previous build kept at ${root}.old)"
}

# ── nginx ────────────────────────────────────────────────────────────────────
#
# One site per name. Written without TLS first: certbot needs the name to
# answer on :80 before it will issue anything, and `--certs` adds the
# redirect and the certificate afterwards.

write_site() {
  local domain="$1" root="$2" port="$3"

  remote "DOMAIN='${domain}' ROOT='${root}' PORT='${port}' ACME='${ACME_ROOT}' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
sudo mkdir -p "$ROOT" "$ACME" /etc/nginx/snippets

# The app's locations live in a SNIPPET, included by the :80 and the :443
# blocks alike. Two copies of a proxy_pass is how one of them ends up a
# version behind the other.
sudo tee /etc/nginx/snippets/space-${DOMAIN}.conf >/dev/null <<SNIPPET
    root ${ROOT};
    index index.html;

    # The API shares this origin: /api/auth/login reaches the service as
    # /auth/login, so one certificate and one origin cover the whole app.
    location /api/ {
        proxy_pass http://127.0.0.1:${PORT}/;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        client_max_body_size 25m;
    }

    # An old system's database comes up whole to be read (the lab's Restore
    # page): an Al-Andalus data.mdb runs to 140 MB and takes a while to read
    # once it is here. The API takes up to 300 MB (data-restore.controller.ts).
    # An API with no such route answers 404 here as it would under /api/.
    location /api/data-restore/ {
        proxy_pass http://127.0.0.1:${PORT}/data-restore/;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
        client_max_body_size 300m;
    }

    # The notification socket. Its own location because socket.io reads a path
    # as a NAMESPACE, so it cannot live under /api/.
    location /socket.io/ {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_read_timeout 3600s;
    }

    # Hashed assets never change under their name; index.html must not be held,
    # or a browser keeps asking for chunks the last deploy removed.
    location ~* \.(js|css|woff2?|png|jpg|jpeg|svg|ico)\$ {
        # One header, not two: `expires` and `add_header Cache-Control` each
        # emit their own, and a response carrying two of them is a response no
        # cache reads the way you meant.
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files \$uri =404;
    }

    # A single-page app: every deep link is index.html, or a refresh on
    # /catalogue/letterheads is a 404 from nginx.
    location / {
        try_files \$uri \$uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
SNIPPET

CERT=/etc/letsencrypt/live/${DOMAIN}/fullchain.pem
KEY=/etc/letsencrypt/live/${DOMAIN}/privkey.pem

# The :80 block always serves the ACME path — that is how certbot renews, and
# a redirect that swallowed it would make the renewal fail sixty days from now,
# silently, on a site that had been working all along.
#
# The TLS block is written HERE rather than by `certbot --nginx`: this box has
# no nginx plugin (the factory's certificate was issued through the webroot),
# and a deploy that depends on a plugin the server does not have fails at the
# one step nobody re-runs.
{
  echo "server {"
  echo "    listen 80;"
  echo "    listen [::]:80;"
  echo "    server_name ${DOMAIN};"
  echo "    location /.well-known/acme-challenge/ { root ${ACME}; }"
  if sudo test -f "$CERT"; then
    echo "    location / { return 301 https://\$host\$request_uri; }"
  else
    echo "    include /etc/nginx/snippets/space-${DOMAIN}.conf;"
  fi
  echo "}"

  if sudo test -f "$CERT"; then
    echo ""
    echo "server {"
    # No `http2 on;`: this nginx predates 1.25 and refuses the directive,
    # and the port already carries HTTP/2 from the default server that opened
    # it — protocol options belong to the listen socket, not to each name.
    echo "    listen 443 ssl;"
    echo "    listen [::]:443 ssl;"
    echo "    server_name ${DOMAIN};"
    echo "    ssl_certificate $CERT;"
    echo "    ssl_certificate_key $KEY;"
    sudo test -f /etc/letsencrypt/options-ssl-nginx.conf && echo "    include /etc/letsencrypt/options-ssl-nginx.conf;"
    sudo test -f /etc/letsencrypt/ssl-dhparams.pem && echo "    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;"
    echo "    include /etc/nginx/snippets/space-${DOMAIN}.conf;"
    echo "}"
  fi
} | sudo tee /etc/nginx/sites-available/${DOMAIN} >/dev/null

sudo ln -sfn /etc/nginx/sites-available/${DOMAIN} /etc/nginx/sites-enabled/${DOMAIN}
sudo nginx -t
sudo systemctl reload nginx

if sudo test -f "$CERT"; then echo "  serving https"; else echo "  serving http only (no certificate yet)"; fi
REMOTE_SCRIPT
  ok "${domain} → ${root} (/api → 127.0.0.1:${port})"
}

setup_nginx() {
  step "nginx sites"
  write_site "$PORTAL_DOMAIN" /var/www/portal "$ADMIN_PORT"
  write_site "$LAB_DOMAIN" /var/www/lab "$LAB_PORT"
}

issue_certs() {
  step "TLS certificates"

  # `certonly --webroot`, not `--nginx`: this box has no certbot nginx plugin,
  # and the factory's certificate was issued through the same webroot. The site
  # written above serves `/.well-known/acme-challenge/` from it on :80, which is
  # the whole validation.
  #
  # One certificate per name, and a name that does not resolve yet is SKIPPED
  # rather than fatal: the two subdomains are usually pointed at the server
  # minutes apart, and one certificate covering both would fail entirely
  # because half of it could not be validated.
  local issued=0
  for domain in "$PORTAL_DOMAIN" "$LAB_DOMAIN"; do
    local resolved
    resolved="$(remote "getent hosts ${domain} || true" 2>/dev/null | awk '{print $1}' | head -1 | tr -d '\r')"
    if [ "$resolved" != "$SERVER_HOST" ]; then
      warn "${domain} resolves to ${resolved:-nothing} — skipped. Let's Encrypt validates over the name itself and cannot be talked round it."
      continue
    fi

    if remote "sudo certbot certonly --webroot -w '${ACME_ROOT}' -d '${domain}' --non-interactive --agree-tos --keep-until-expiring --register-unsafely-without-email" ; then
      ok "${domain} — certificate in place"
      issued=$((issued + 1))
    else
      warn "${domain} — certbot failed, see the output above"
      continue
    fi
  done

  [ "$issued" -gt 0 ] || die "No certificate was issued."

  # The sites are rewritten now that the certificates exist: `write_site` adds
  # the :443 block and turns :80 into a redirect the moment it finds one.
  setup_nginx
  ok "renewal is certbot's own timer, already running on this box for spacea.dev"
}

# ── the watch party ──────────────────────────────────────────────────────────
#
# Its site is written on :80 first (certbot validates through it), the
# certificate issued once, and the site rewritten with TLS. A certificate that
# already exists is kept (`--keep-until-expiring`), so re-running is safe.

setup_party_site() {
  step "nginx site and certificate for ${PARTY_DOMAIN}"
  write_site "$PARTY_DOMAIN" /var/www/party "$PARTY_PORT"

  local resolved
  resolved="$(remote "getent hosts ${PARTY_DOMAIN} || true" 2>/dev/null | awk '{print $1}' | head -1 | tr -d '\r')"
  if [ "$resolved" != "$SERVER_HOST" ]; then
    warn "${PARTY_DOMAIN} resolves to ${resolved:-nothing} — no certificate until its A record points here"
    return
  fi
  if remote "sudo certbot certonly --webroot -w '${ACME_ROOT}' -d '${PARTY_DOMAIN}' --non-interactive --agree-tos --keep-until-expiring --register-unsafely-without-email"; then
    ok "${PARTY_DOMAIN} — certificate in place"
    # Now that it exists, the site gets its :443 block and :80 becomes a redirect.
    write_site "$PARTY_DOMAIN" /var/www/party "$PARTY_PORT"
  else
    warn "${PARTY_DOMAIN} — certbot failed, see above; the site stays on plain http"
  fi
}

verify_party() {
  local page api socket
  page="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://${PARTY_DOMAIN}/" 2>/dev/null || echo 000)"
  api="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://${PARTY_DOMAIN}/api/health" 2>/dev/null || echo 000)"
  # The socket's handshake: socket.io answers its polling transport with 200.
  socket="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://${PARTY_DOMAIN}/socket.io/?EIO=4&transport=polling" 2>/dev/null || echo 000)"
  info "https://${PARTY_DOMAIN}/  → ${page}    /api/health → ${api}    /socket.io/ → ${socket}"
  [ "$page" = "200" ] && [ "$api" = "200" ] && [ "$socket" = "200" ] \
    && ok "${PARTY_DOMAIN} is serving the app, its API and its socket" \
    || warn "${PARTY_DOMAIN} is not answering as expected yet"
}

# ── verify ───────────────────────────────────────────────────────────────────

verify() {
  step "What is live"

  remote 'systemctl is-active space-admin space-lab space-worker mongod redis-server nginx 2>/dev/null; test -f ~/whatsapp/.env && systemctl is-active space-whatsapp | sed "s/^/whatsapp:/"; test -f ~/party/.env && systemctl is-active space-party | sed "s/^/party:/"' \
    | paste -sd' ' - | sed 's/^/  services: /' || true

  for pair in "${PORTAL_DOMAIN}|/api/auth/profile" "${LAB_DOMAIN}|/api/auth/profile"; do
    local domain="${pair%%|*}" path="${pair##*|}"
    local page api
    page="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://${domain}/" 2>/dev/null || echo 000)"
    api="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://${domain}${path}" 2>/dev/null || echo 000)"
    info "https://${domain}/  → ${page}    ${path} → ${api}"
    # 401 from the API is the RIGHT answer here: it proves the proxy reaches a
    # service that is checking tokens, rather than nginx answering for it.
    [ "$page" = "200" ] && [ "$api" = "401" ] \
      && ok "${domain} is serving the app and proxying its API" \
      || warn "${domain} is not answering as expected yet"
  done

  # A deep link proves try_files is in place. Without it every refresh away
  # from the root is a 404 that only shows up after the deploy.
  local deep
  deep="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://${PORTAL_DOMAIN}/catalogue/letterheads" 2>/dev/null || echo 000)"
  [ "$deep" = "200" ] && ok "deep links are served by index.html" || warn "deep link returned ${deep}"

  if remote "test -f ~/party/.env"; then verify_party; fi
}

# ── run ──────────────────────────────────────────────────────────────────────

preflight

if $VERIFY_ONLY; then verify; exit 0; fi

if $DO_NGINX; then setup_nginx; fi
if $DO_CERTS; then issue_certs; fi

if $DO_API; then
  deploy_one_api admin  admin  "$ADMIN_PORT"  space-admin
  # Was `tenant` / ~/tenant / space-tenant: the first deploy under the new name
  # moves it (see "a renamed API" in deploy_one_api); every later one is plain.
  deploy_one_api lab lab "$LAB_PORT" space-lab tenant space-tenant
  # The worker is not optional. It drains the notification, export and
  # bulk-import queues and expires subscriptions: without it those jobs are
  # accepted, queued, and never run — which reads as "the export never
  # arrives" rather than as a service that is missing.
  deploy_one_api worker worker "" space-worker
  # An installed gateway is kept current with the other services; a server
  # without one is not given one by a routine deploy — that is `--whatsapp`.
  if remote "test -f ~/whatsapp/.env"; then DO_WA=true; fi
  # The same for an installed watch party — installing one is `--party`.
  if remote "test -f ~/party/.env"; then deploy_one_api party party "$PARTY_PORT" space-party; fi
fi

if $DO_WA; then
  deploy_one_api whatsapp whatsapp "$WA_PORT" space-whatsapp
  wire_whatsapp
  wire_platform_whatsapp
fi

# The platform operators' side alone: a portal screen and the admin API it
# reads, without rebuilding or restarting anything a laboratory is using.
if $DO_PORTAL; then
  deploy_one_api admin admin "$ADMIN_PORT" space-admin
  wire_platform_whatsapp
  build_libs
  deploy_one_web portal portal /var/www/portal
fi

if $DO_WEB; then
  build_libs
  deploy_one_web portal    portal    /var/www/portal
  deploy_one_web lab lab /var/www/lab
  if remote "test -f ~/party/.env"; then deploy_one_web party party /var/www/party; fi
fi

if $DO_PARTY; then
  deploy_one_api party party "$PARTY_PORT" space-party
  build_libs
  deploy_one_web party party /var/www/party
  setup_party_site
  step "What is live"
  verify_party
  printf '\n\033[1;32mDone.\033[0m  %s\n\n' "https://${PARTY_DOMAIN}"
  exit 0
fi

if $DO_WEB || $DO_API || $DO_WA || $DO_PORTAL; then verify; fi

printf '\n\033[1;32mDone.\033[0m  %s  ·  %s\n\n' "https://${PORTAL_DOMAIN}" "https://${LAB_DOMAIN}"
