'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test } = require('node:test');

const { writeManifest } = require('../server/bundle');
const { install } = require('../server/install');
const { applyUpdate, childController } = require('../server/update');
const { currentTarget, layout, readState } = require('../server/versions');
const { paths } = require('../server/config');

// Live: real bundles from both repositories, a real mongod, the real API and
// supervisor — installed, updated, and an update rolled back.
//
//   SPACE_TEST_MONGOD=<mongod.exe> SPACE_TEST_SERVER_ROOT=<D:\Back-End\space-sass, built>
//   SPACE_TEST_LAB_ROOT=<dist\lab\browser> [SPACE_TEST_MODULES=<a production node_modules>] npm test
//
// SPACE_TEST_MODULES saves `npm ci --omit=dev` (a minute or two) per run.
const MONGOD = process.env.SPACE_TEST_MONGOD;
const SERVER_ROOT = process.env.SPACE_TEST_SERVER_ROOT;
const LAB_ROOT = process.env.SPACE_TEST_LAB_ROOT;
const live = !!(MONGOD && SERVER_ROOT && LAB_ROOT);

const KEY = crypto.generateKeyPairSync('ed25519');
const PEM_FILE = path.join(os.tmpdir(), `space-update-key-${process.pid}.pem`);
const KEYS = { 'live-1': KEY.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };

function build(version, out) {
  return new Promise((resolve, reject) => {
    const args = [path.join(__dirname, '..', 'tools', 'build-server-bundle.js'), `--version=${version}`, `--out=${out}`, `--backend=${SERVER_ROOT}`, `--lab=${LAB_ROOT}`, `--sign-key=${PEM_FILE}`, '--kid=live-1'];
    if (process.env.SPACE_TEST_MODULES) args.push(`--modules=${process.env.SPACE_TEST_MODULES}`);
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', (c) => (log += c));
    child.stderr.on('data', (c) => (log += c));
    child.on('exit', (code) => (code === 0 ? resolve(log) : reject(new Error(log))));
  });
}

/** Another version of a built bundle: the same files, a new version — or a broken API. */
async function variant(from, version, { breakApi = false } = {}) {
  const to = `${from}-${version}`;
  await fs.promises.cp(from, to, { recursive: true });
  if (breakApi) fs.writeFileSync(path.join(to, 'api', 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'main.js'), "console.error('a broken release'); process.exit(1);\n");
  await writeManifest(to, { version, kid: 'live-1', privateKeyPem: fs.readFileSync(PEM_FILE, 'utf8') });
  return to;
}

test('the server installed from a bundle, updated, and an update that fails rolled back', { skip: !live && 'set SPACE_TEST_MONGOD, SPACE_TEST_SERVER_ROOT and SPACE_TEST_LAB_ROOT', timeout: 2_400_000 }, async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'space-update-live-'));
  const root = path.join(work, 'Server');
  const dataDir = path.join(work, 'data');
  fs.writeFileSync(PEM_FILE, KEY.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const controller = childController(root, dataDir);
  t.after(async () => {
    await controller.stop().catch(() => undefined);
    fs.rmSync(PEM_FILE, { force: true });
  });

  const v1 = path.join(work, 'bundle');
  await build('1.0.0', v1);
  const v2 = await variant(v1, '1.0.1');
  const v3 = await variant(v1, '1.0.2', { breakApi: true });

  process.env.OFFLINE_OWNER_PASSWORD = 'OwnerPass!2026';
  process.env.OFFLINE_BACKUP_PASSPHRASE = 'a recovery passphrase for tests';
  const installed = await install({
    argv: [
      `--bundle=${v1}`, `--install-root=${root}`, `--data-dir=${dataDir}`, '--no-service',
      `--mongod=${MONGOD}`, '--mongo-port=27317', '--api-port=5398',
      '--tenant-id=6a3a23fb5248934a9c821efb', '--code=UpdateTest', '--name-ar=تحديث', '--name-en=Update test', '--username=owner', '--no-catalogue',
    ],
    log: () => undefined,
    trust: { keys: KEYS },
  });
  assert.equal(installed.version, '1.0.0');
  const config = JSON.parse(fs.readFileSync(paths(dataDir).config, 'utf8'));
  assert.equal(config.serverRoot, path.join(layout(root).current, 'api'), 'the configuration names current\\, so no update rewrites it');
  assert.equal(config.node, path.join(layout(root).current, 'node', 'node.exe'));
  assert.equal(config.programDir, path.join(layout(root).current, 'server'), 'the host’s admin.js is found through current\\ after any update');

  await controller.start();
  const status = () => JSON.parse(fs.readFileSync(paths(dataDir).status, 'utf8'));
  const login = async () => (await fetch('http://127.0.0.1:5398/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serviceCode: 'updatetest', username: 'owner', password: 'OwnerPass!2026' }) })).status;

  const kept = await applyUpdate({ bundleDir: v2, root, dataDir, controller, trust: { keys: KEYS }, healthTimeoutMs: 180_000 });
  assert.equal(kept.ok, true, JSON.stringify(kept));
  assert.ok(kept.backup && fs.existsSync(kept.backup), 'the laboratory was backed up before the update');
  assert.equal(status().version, '1.0.1');
  assert.equal(await login(), 200, 'the laboratory signs in on the new version');

  const failed = await applyUpdate({ bundleDir: v3, root, dataDir, controller, trust: { keys: KEYS }, healthTimeoutMs: 60_000 });
  assert.equal(failed.ok, false);
  assert.equal(failed.rolledBack, true, JSON.stringify(failed));
  assert.equal(failed.healthyAfterRollback, true);
  assert.equal(currentTarget(root), layout(root).version('1.0.1'));
  assert.deepEqual([readState(root).current, readState(root).previous], ['1.0.1', '1.0.0']);
  assert.equal(status().version, '1.0.1');
  assert.equal(await login(), 200, 'and still signs in after the rollback');
});
