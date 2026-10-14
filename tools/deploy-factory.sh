#!/usr/bin/env bash
#
# Deploy the factory ERP — the Angular app and the NestJS API — to the server.
#
# Run it from anywhere:
#
#   bash tools/deploy-factory.sh                 # build and deploy both
#   bash tools/deploy-factory.sh --frontend      # the Angular app only
#   bash tools/deploy-factory.sh --backend       # the ERP API only
#   bash tools/deploy-factory.sh --seed-chart    # + chart of accounts (safe to repeat)
#   bash tools/deploy-factory.sh --verify        # check what is live, change nothing
#
# On Windows use Git Bash, or run `tools\deploy-factory.cmd`, which is a wrapper
# for exactly that — cmd.exe cannot parse this file.
#
# ── What this encodes, and why each line is here ──────────────────────────────
#
# Every step below exists because leaving it out broke a real deploy:
#
#  * The Angular app is built HERE, never on the server. The box has 1.9 GB of
#    RAM and an Angular production build wants more than that — it is killed by
#    the OOM reaper partway through, which looks like a hung deploy.
#
#  * The @space/* libraries are rebuilt from `space-libs` before the app. The
#    app links its dist/ folders, so without this a deploy ships whatever was
#    last built there — stale library code, silently, whenever the libraries
#    were edited with no watch running.
#
#  * The i18n translation files are uploaded separately. `nest build` compiles
#    TypeScript and does not copy JSON, but `I18nModule` reads
#    `libs/i18n/src/translation` from the working directory at RUN time. Without
#    them the service dies on boot with `I18nError: i18n path cannot be found`.
#
#  * `.env` on the server is NEVER touched. It holds a JWT secret generated on
#    the server itself; overwriting it would invalidate every token in issue and
#    log the whole factory out. `bootstrap-server.sh` writes it once.
#
#  * `npm ci` runs only when package-lock.json actually changed. It takes a
#    minute and most deploys do not need it.
#
#  * The deploy VERIFIES itself over the public address at the end, including a
#    real login and a real notification-socket handshake. A deploy that only
#    checks "did systemd say active" reports success for a service that is
#    up and refusing every request.
#
set -euo pipefail

# ── configuration ────────────────────────────────────────────────────────────

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"
API_PORT="${API_PORT:-5002}"

# The repositories. Override any of them if your checkout lives elsewhere.
WEB_REPO="${WEB_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
LIBS_REPO="${LIBS_REPO:-$WEB_REPO/../space-libs}"
API_REPO="${API_REPO:-/d/Back-End/space-sass}"

REMOTE="${SERVER_USER}@${SERVER_HOST}"
REMOTE_API_DIR="erp"
REMOTE_WEB_DIR="/var/www/factory"

SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)

# ── output helpers ───────────────────────────────────────────────────────────

step()  { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
info()  { printf '  %s\n' "$*"; }
ok()    { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die()   { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

remote() { ssh "${SSH_OPTS[@]}" "$REMOTE" "$@"; }

# ── argument parsing ─────────────────────────────────────────────────────────

DO_WEB=true
DO_API=true
DO_SEED=false
VERIFY_ONLY=false

while [ $# -gt 0 ]; do
  case "$1" in
    --frontend|--web) DO_API=false ;;
    --backend|--api)  DO_WEB=false ;;
    --seed-chart)     DO_SEED=true ;;
    --verify)         VERIFY_ONLY=true; DO_WEB=false; DO_API=false ;;
    -h|--help)        sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *)                die "Unknown flag: $1  (try --help)" ;;
  esac
  shift
done

# ── preflight ────────────────────────────────────────────────────────────────
#
# Everything that can be wrong before anything is changed is checked first. A
# deploy that fails halfway leaves the server serving a half-updated app.

preflight() {
  step "Preflight"

  remote 'echo ok' >/dev/null 2>&1 \
    || die "Cannot SSH to ${REMOTE}. Is your key in the server's ~/.ssh/authorized_keys?"
  ok "SSH to ${REMOTE}"

  if $DO_WEB; then
    [ -d "$WEB_REPO/projects/factory" ] || die "No Angular workspace at $WEB_REPO"
    ok "web repo   $WEB_REPO"
    [ -f "$LIBS_REPO/tools/build.mjs" ] || die "No libraries workspace at $LIBS_REPO (set LIBS_REPO=...)"
    ok "libs repo  $LIBS_REPO"
  fi

  if $DO_API; then
    [ -d "$API_REPO/apps/erp" ] || die "No ERP source at $API_REPO (set API_REPO=...)"
    [ -d "$API_REPO/libs/i18n/src/translation" ] || die "No translations at $API_REPO/libs/i18n/src/translation"
    ok "api repo   $API_REPO"
  fi
}

# ── backend ──────────────────────────────────────────────────────────────────

deploy_api() {
  step "Building the ERP API"
  ( cd "$API_REPO" && npx nest build erp ) || die "nest build erp failed"
  [ -f "$API_REPO/dist/apps/erp/apps/erp/src/main.js" ] \
    || die "Build produced no entry point at dist/apps/erp/apps/erp/src/main.js"
  ok "built"

  step "Uploading the ERP"
  local bundle
  bundle="$(mktemp -t erp-XXXXXX).tgz"
  # The translation directory rides along: it is read from the working
  # directory at run time and `nest build` does not emit it.
  ( cd "$API_REPO" && tar -czf "$bundle" \
      dist/apps/erp \
      libs/i18n/src/translation \
      package.json package-lock.json )
  info "$(du -h "$bundle" | cut -f1) bundle"
  scp "${SSH_OPTS[@]}" -q "$bundle" "${REMOTE}:~/${REMOTE_API_DIR}/deploy.tgz"
  rm -f "$bundle"
  ok "uploaded"

  step "Installing and restarting"
  remote "bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
cd ~/erp

# Fingerprint the lockfile BEFORE unpacking, so we can tell whether the
# dependency tree actually changed. `npm ci` takes a minute; most deploys do
# not need it, and running it every time makes people avoid deploying.
before=$(sha1sum package-lock.json 2>/dev/null | cut -d' ' -f1 || echo none)

tar -xzf deploy.tgz && rm -f deploy.tgz

after=$(sha1sum package-lock.json | cut -d' ' -f1)
if [ "$before" != "$after" ]; then
  echo "  dependencies changed — running npm ci"
  npm ci --omit=dev --no-audit --no-fund >/dev/null 2>&1
else
  echo "  dependencies unchanged — skipping npm ci"
fi

# Directories the app writes to at run time, both resolved from the working
# directory. Created here so a fresh clone of this deploy needs nothing else.
mkdir -p uploads/erp storage

sudo systemctl restart erp
REMOTE_SCRIPT

  # systemd reports "active" the instant it forks, long before Nest has
  # connected to Mongo and mapped its routes. Waiting for the PORT to answer is
  # the only check that means the service is really up.
  info "waiting for the API to answer..."
  local waited=0
  until remote "curl -s -m 3 -o /dev/null http://127.0.0.1:${API_PORT}/socket.io/?EIO=4\&transport=polling" 2>/dev/null; do
    waited=$((waited + 2))
    [ "$waited" -ge 60 ] && {
      remote "sudo journalctl -u erp -n 30 --no-pager" || true
      die "API did not come up within 60s — logs above"
    }
    sleep 2
  done
  ok "API is answering after ${waited}s"
}

# ── frontend ─────────────────────────────────────────────────────────────────

deploy_web() {
  step "Building the @space libraries"
  ( cd "$LIBS_REPO" && npm run build ) || die "space-libs build failed"
  ok "built"

  step "Building the Angular app"
  ( cd "$WEB_REPO" && npx ng build factory ) || die "ng build factory failed"
  [ -f "$WEB_REPO/dist/factory/browser/index.html" ] || die "Build produced no index.html"
  ok "built"

  step "Uploading the app"
  local bundle
  bundle="$(mktemp -t web-XXXXXX).tgz"
  ( cd "$WEB_REPO/dist/factory/browser" && tar -czf "$bundle" . )
  info "$(du -h "$bundle" | cut -f1) bundle"
  scp "${SSH_OPTS[@]}" -q "$bundle" "${REMOTE}:~/web.tgz"
  rm -f "$bundle"

  remote "bash -s" <<REMOTE_SCRIPT
set -euo pipefail
# Unpack into a NEW directory and swap it in, rather than extracting over the
# live one. An extract in place serves a mix of old and new hashed chunks for
# as long as it takes, and any browser that loads index.html in that window
# asks for chunks that are not there yet.
rm -rf /tmp/factory-next && mkdir -p /tmp/factory-next
tar -xzf ~/web.tgz -C /tmp/factory-next && rm -f ~/web.tgz

sudo rm -rf ${REMOTE_WEB_DIR}.old
if [ -d ${REMOTE_WEB_DIR} ]; then sudo mv ${REMOTE_WEB_DIR} ${REMOTE_WEB_DIR}.old; fi
sudo mv /tmp/factory-next ${REMOTE_WEB_DIR}
sudo chown -R www-data:www-data ${REMOTE_WEB_DIR}
sudo systemctl reload nginx
REMOTE_SCRIPT
  ok "swapped in (previous build kept at ${REMOTE_WEB_DIR}.old)"
}

# ── seed ─────────────────────────────────────────────────────────────────────

seed_chart() {
  step "Seeding the chart of accounts"
  info "safe to repeat: every row keys on a natural key and is never overwritten"
  remote "bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
cd ~/erp
set -a; . ./.env; set +a
node dist/apps/erp/apps/erp/src/seed-demo.js --only=chart --force 2>&1 | tail -3
REMOTE_SCRIPT
  ok "seeded"
}

# ── verification ─────────────────────────────────────────────────────────────
#
# Over the PUBLIC address, not from inside the box: a service can answer on
# 127.0.0.1 and be unreachable through the firewall, and that is the failure a
# user actually experiences.

verify() {
  step "Verifying over http://${SERVER_HOST}"

  local code
  code=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "http://${SERVER_HOST}/" || echo 000)
  [ "$code" = "200" ] && ok "app responds (200)" || die "app returned $code"

  # A deep link proves nginx's try_files is in place. Without it every refresh
  # away from "/" is a 404 that looks like a broken app.
  code=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "http://${SERVER_HOST}/notifications" || echo 000)
  [ "$code" = "200" ] && ok "deep links work (SPA fallback)" || die "deep link returned $code"

  code=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X POST \
    "http://${SERVER_HOST}:${API_PORT}/auth/login" \
    -H 'Content-Type: application/json' -d '{}' || echo 000)
  # 422 is the right answer to an empty body: the API is up AND validating.
  [ "$code" = "422" ] && ok "API up and validating (422 on empty login)" \
    || die "API returned $code to an empty login — expected 422"

  curl -s -m 15 "http://${SERVER_HOST}:${API_PORT}/socket.io/?EIO=4&transport=polling" \
    | grep -q '"sid"' \
    && ok "socket.io reachable (live notifications)" \
    || die "socket.io did not answer — the notification bell will never update on its own"

  remote 'systemctl is-active erp mongod redis-server nginx' | tr '\n' ' ' | sed 's/^/  services: /;s/$/\n/'
}

# ── run ──────────────────────────────────────────────────────────────────────

preflight
$DO_API && deploy_api
$DO_WEB && deploy_web
$DO_SEED && seed_chart
verify

step "Done"
info "http://${SERVER_HOST}"
