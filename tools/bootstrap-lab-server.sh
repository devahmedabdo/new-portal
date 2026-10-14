#!/usr/bin/env bash
#
# Prepare the server for the lab side — ONCE, before the first
# `deploy-lab.sh`.
#
#   bash tools/bootstrap-lab-server.sh            # everything below
#   bash tools/bootstrap-lab-server.sh --mongo    # the replica set only
#   bash tools/bootstrap-lab-server.sh --catalogue# the catalogue import only
#   bash tools/bootstrap-lab-server.sh --check    # report, change nothing
#
# Two things the deploy cannot do for itself, both of which touch data that is
# already on the box:
#
# ── 1. MongoDB has to be a REPLICA SET ───────────────────────────────────────
#
# The lab API writes a visit, its items and its invoice in one transaction,
# and MongoDB offers transactions on a replica set only — on a standalone
# mongod every `startTransaction()` throws, which shows up as "registering a
# visit fails" and nothing else. The box runs a standalone, so this converts it
# to a single-member set (`rs0`).
#
# Converting is a configuration line and a restart; no data is rewritten. The
# restart drops every open connection though, so the ERP is restarted after it
# — that is the one interruption this script causes, a few seconds long, and
# the ERP database is dumped to ~/backups first.
#
# ── 2. The catalogue is COPIED, not re-seeded ────────────────────────────────
#
# The admin API seeds a starter catalogue on a database that has none. That is
# not what is wanted here: the platform catalogue that has been built up in
# development — 972 analyses, 1,079 parameters, their links, categories,
# profiles, report designs and letterheads — is what the portal should open
# with. So it is imported from `scripts/data/catalogue-snapshot/` BEFORE the
# admin API ever starts, and the seed then finds a catalogue and leaves it
# alone.
#
# The import refuses to run against collections that already hold rows. Running
# it twice would not merge, it would duplicate every analysis — and a unique
# code would turn that into a half-finished import.
#
set -euo pipefail

SERVER_USER="${SERVER_USER:-aabdo}"
SERVER_HOST="${SERVER_HOST:-45.240.11.86}"
API_REPO="${API_REPO:-/d/Back-End/space-sass}"
# The one database the admin API, the lab API and the worker share.
DB_NAME="${DB_NAME:-space}"

REMOTE="${SERVER_USER}@${SERVER_HOST}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)

SNAPSHOT="${API_REPO}/scripts/data/catalogue-snapshot"
COLLECTIONS=(
  catalogue_template_categories
  catalogue_template_profiles
  catalogue_template_parameters
  catalogue_template_tests
  catalogue_template_test_parameters
  catalogue_template_report_designs
  catalogue_template_letterheads
)

step()  { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
info()  { printf '  %s\n' "$*"; }
ok()    { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn()  { printf '  \033[33m!\033[0m %s\n' "$*"; }
die()   { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

remote() { ssh "${SSH_OPTS[@]}" "$REMOTE" "$@"; }

DO_MONGO=true
DO_CATALOGUE=true
DO_COMPRESSION=true
CHECK_ONLY=false

while [ $# -gt 0 ]; do
  case "$1" in
    --mongo)      DO_CATALOGUE=false; DO_COMPRESSION=false ;;
    --compression) DO_MONGO=false; DO_CATALOGUE=false ;;
    --catalogue) DO_MONGO=false; DO_COMPRESSION=false ;;
    --check)     CHECK_ONLY=true; DO_MONGO=false; DO_CATALOGUE=false; DO_COMPRESSION=false ;;
    -h|--help)   sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *)           die "Unknown flag: $1  (try --help)" ;;
  esac
  shift
done

check() {
  step "What the server looks like now"
  remote 'bash -s' <<'REMOTE_SCRIPT'
set -e
echo "  mongo:    $(mongosh --quiet --eval 'try{"replica set "+rs.status().set+", myState "+rs.status().myState}catch(e){"STANDALONE — transactions will fail"}' 2>/dev/null | tail -1)"
echo "  services: $(systemctl is-active erp mongod redis-server nginx space-admin space-lab space-worker 2>/dev/null | paste -sd' ' -)"
echo "  ram:      $(free -m | awk '/Mem:/ {print $7"MB available of "$2"MB"}')"
echo "  disk:     $(df -h / | tail -1 | awk '{print $4" free"}')"
REMOTE_SCRIPT
  remote "mongosh --quiet '${DB_NAME}' --eval 'print(\"  catalogue: \" + db.getCollectionNames().filter(n=>/catalogue_template/.test(n)).map(n=>n+\"=\"+db[n].countDocuments()).join(\", \"))'" 2>/dev/null || true
}

convert_mongo() {
  step "MongoDB → single-member replica set"
  remote 'bash -s' <<'REMOTE_SCRIPT'
set -euo pipefail

# The data is not rewritten by this, but it is the production database of a
# running factory: dumped first, always.
mkdir -p ~/backups
stamp=$(date +%F-%H%M)
mongodump --db erp --archive="$HOME/backups/erp-before-rs-${stamp}.gz" --gzip --quiet
echo "  erp dumped to ~/backups/erp-before-rs-${stamp}.gz"

if grep -q replSetName /etc/mongod.conf; then
  echo "  /etc/mongod.conf already names a replica set"
else
  sudo cp /etc/mongod.conf ~/backups/mongod.conf.before-rs
  printf '\nreplication:\n  replSetName: rs0\n' | sudo tee -a /etc/mongod.conf >/dev/null
  echo "  replSetName added (previous config at ~/backups/mongod.conf.before-rs)"
  sudo systemctl restart mongod
fi

# mongod answers before it has finished electing itself, so both waits are
# needed: one for the process, one for PRIMARY.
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
echo "  rs0 is PRIMARY"

# Its connections were dropped by the restart. Mongoose reconnects on its own,
# but a restart is the honest way to know the ERP is healthy again.
sudo systemctl restart erp
sleep 5
systemctl is-active --quiet erp && echo "  erp restarted and running" || { sudo journalctl -u erp -n 20 --no-pager; exit 1; }
REMOTE_SCRIPT
  ok "MongoDB is a replica set and the ERP is back"
}

setup_compression() {
  step "Compression"

  # `gzip on;` alone compresses text/html and NOTHING else — that is nginx's
  # default `gzip_types`, and it is what made the lab app's first load 1.13 MB
  # over the wire instead of about 250 kB. Written as a conf.d file so every
  # site on the box gets it, the factory included.
  remote 'bash -s' <<'REMOTE_SCRIPT'
set -euo pipefail
sudo tee /etc/nginx/conf.d/compression.conf >/dev/null <<'CONF'
# Compression for every site on this box. `gzip on;` lives in nginx.conf; on its
# own it covers text/html only, which is why the apps were sending their
# JavaScript and CSS raw.
#
# No brotli: this nginx is built without the module.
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

# Below a kilobyte the header costs more than the saving.
gzip_min_length 1024;

# 5 rather than 9: the box has two cores and also runs three APIs and mongod.
# The last few percent of size costs several times the CPU.
gzip_comp_level 5;

# A cache must not hand a gzipped body to a client that cannot read it.
gzip_vary on;
gzip_proxied any;
CONF

sudo nginx -t
sudo systemctl reload nginx
REMOTE_SCRIPT
  ok "gzip covers js, css, json, svg and fonts"
}

import_catalogue() {
  step "Importing the platform catalogue into '${DB_NAME}'"

  [ -d "$SNAPSHOT" ] || die "No snapshot at $SNAPSHOT"
  for name in "${COLLECTIONS[@]}"; do
    [ -f "$SNAPSHOT/${name}.json" ] || die "Missing $SNAPSHOT/${name}.json"
  done
  info "$(du -sh "$SNAPSHOT" | cut -f1) from $SNAPSHOT"

  # Refuse before uploading anything: a second import would duplicate every
  # analysis rather than merge, and the unique code index would then fail
  # halfway through and leave the catalogue half-written.
  local existing
  existing=$(remote "mongosh --quiet '${DB_NAME}' --eval 'db.catalogue_template_tests.countDocuments()'" 2>/dev/null | tail -1 || echo 0)
  if [ "${existing:-0}" != "0" ]; then
    die "'${DB_NAME}' already holds ${existing} template tests. Import skipped — it would duplicate them, not merge. Drop them first if a replacement is really what you want."
  fi

  local bundle
  bundle="$(mktemp -t catalogue-XXXXXX).tgz"
  ( cd "$SNAPSHOT" && tar -czf "$bundle" . )
  scp "${SSH_OPTS[@]}" -q "$bundle" "${REMOTE}:~/catalogue-snapshot.tgz"
  rm -f "$bundle"
  ok "uploaded"

  remote "DB='${DB_NAME}' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail
rm -rf ~/catalogue-snapshot && mkdir -p ~/catalogue-snapshot
tar -xzf ~/catalogue-snapshot.tgz -C ~/catalogue-snapshot && rm -f ~/catalogue-snapshot.tgz

for file in ~/catalogue-snapshot/*.json; do
  name=$(basename "$file" .json)
  # Canonical extended JSON, one document per line — mongoimport rebuilds the
  # ObjectIds and dates from it, which a plain JSON insert would store as
  # sub-documents named `$oid`.
  mongoimport --db "$DB" --collection "$name" --file "$file" --type json --quiet
  printf '  %-40s %s\n' "$name" "$(mongosh --quiet "$DB" --eval "db.${name}.countDocuments()" | tail -1)"
done
REMOTE_SCRIPT
  ok "catalogue imported"
}

remote 'echo ok' >/dev/null 2>&1 || die "Cannot SSH to ${REMOTE}"

if $CHECK_ONLY; then check; exit 0; fi
if $DO_MONGO; then convert_mongo; fi
if $DO_COMPRESSION; then setup_compression; fi
if $DO_CATALOGUE; then import_catalogue; fi
check

printf '\n\033[1;32mReady.\033[0m  Next: npm run deploy:lab -- --nginx  ·  npm run deploy:lab\n\n'
