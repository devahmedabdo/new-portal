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
const { applyUpdate, childController, rollback } = require('../server/update');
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

function build(version, out, { sign = true, more = [] } = {}) {
  return new Promise((resolve, reject) => {
    const args = [path.join(__dirname, '..', 'tools', 'build-server-bundle.js'), `--version=${version}`, `--out=${out}`, `--backend=${SERVER_ROOT}`, `--lab=${LAB_ROOT}`, ...(sign ? [`--sign-key=${PEM_FILE}`, '--kid=live-1'] : []), ...more];
    if (process.env.SPACE_TEST_MODULES) args.push(`--modules=${process.env.SPACE_TEST_MODULES}`);
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', (c) => (log += c));
    child.stderr.on('data', (c) => (log += c));
    child.on('exit', (code) => (code === 0 ? resolve(log) : reject(new Error(log))));
  });
}

/**
 * Another version of a built bundle: the same files, a new version — or a broken
 * API, or a manifest naming another MongoDB than the one it carries.
 */
async function variant(from, version, { breakApi = false, sign = true, mongodb } = {}) {
  const to = `${from}-${version}`;
  await fs.promises.cp(from, to, { recursive: true });
  if (breakApi) fs.writeFileSync(path.join(to, 'api', 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'main.js'), "console.error('a broken release'); process.exit(1);\n");
  const before = JSON.parse(fs.readFileSync(path.join(from, 'manifest.json'), 'utf8'));
  const carries = mongodb ?? before.mongodb;
  const extra = { node: before.node, ...(carries ? { mongodb: carries } : {}) };
  await writeManifest(to, { version, extra, ...(sign ? { kid: 'live-1', privateKeyPem: fs.readFileSync(PEM_FILE, 'utf8') } : {}) });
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

// The MongoDB the bundle carries (B3). Unsigned here only because the one on a
// developer's PC is often Enterprise, which a signed bundle refuses to carry.
test('MongoDB from the bundle: installed naming none, its data never raised by an update, a release too far refused while the laboratory runs', { skip: !live && 'set SPACE_TEST_MONGOD, SPACE_TEST_SERVER_ROOT and SPACE_TEST_LAB_ROOT', timeout: 2_400_000 }, async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'space-mongo-live-'));
  const root = path.join(work, 'Server');
  const dataDir = path.join(work, 'data');
  const controller = childController(root, dataDir);
  t.after(() => controller.stop().catch(() => undefined));

  const v1 = path.join(work, 'bundle');
  await build('1.0.0', v1, { sign: false, more: [`--mongodb=${path.dirname(path.dirname(MONGOD))}`, '--allow-enterprise'] });
  const manifest = JSON.parse(fs.readFileSync(path.join(v1, 'manifest.json'), 'utf8'));
  assert.match(manifest.mongodb ?? '', /^\d+\.\d+\.\d+$/, 'the signed manifest names the MongoDB it carries');
  assert.ok(fs.existsSync(path.join(v1, 'mongodb', 'bin', 'mongod.exe')));
  const tooFar = await variant(v1, '1.0.1', { sign: false, mongodb: `${Number(manifest.mongodb.split('.')[0]) + 2}.0.0` });
  const same = await variant(v1, '1.0.2', { sign: false });

  process.env.OFFLINE_OWNER_PASSWORD = 'OwnerPass!2026';
  process.env.OFFLINE_BACKUP_ADMIN_PASSWORD = 'BackupPass!2026';
  process.env.OFFLINE_BACKUP_PASSPHRASE = 'a recovery passphrase for tests';
  const installed = await install({
    argv: [
      `--bundle=${v1}`, `--install-root=${root}`, `--data-dir=${dataDir}`, '--no-service', '--mongo-port=27417', '--api-port=5498',
      '--tenant-id=6a3a23fb5248934a9c821efc', '--code=MongoTest', '--name-ar=مونجو', '--name-en=Mongo test', '--username=owner', '--backup-username=backup', '--no-catalogue',
    ],
    log: () => undefined,
    trust: { allowUnsigned: true },
  });
  assert.equal(installed.version, '1.0.0');
  const config = JSON.parse(fs.readFileSync(paths(dataDir).config, 'utf8'));
  assert.equal(config.mongod.binary, path.join(layout(root).current, 'mongodb', 'bin', 'mongod.exe'), 'no --mongod: the bundle’s own, through current\\');

  await controller.start();
  const status = () => JSON.parse(fs.readFileSync(paths(dataDir).status, 'utf8'));
  const login = async () => (await fetch('http://127.0.0.1:5498/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serviceCode: 'mongotest', username: 'owner', password: 'OwnerPass!2026' }) })).status;
  assert.equal(await login(), 200);

  const { mongodbCommand } = require('../server/mongodb');
  const series = manifest.mongodb.split('.').slice(0, 2).join('.');
  const before = await mongodbCommand(['status', `--data-dir=${dataDir}`]);
  assert.deepEqual([before.bundled, before.version, before.fcv, before.canRaise], [true, manifest.mongodb, series, false], JSON.stringify(before));
  assert.deepEqual(await mongodbCommand(['raise-fcv', `--data-dir=${dataDir}`]), { fcv: series, changed: false }, 'a raise to where the data is changes nothing');

  await assert.rejects(
    applyUpdate({ bundleDir: tooFar, root, dataDir, controller, trust: { allowUnsigned: true }, healthTimeoutMs: 180_000 }),
    /more than one release behind/,
  );
  assert.equal(readState(root).current, '1.0.0', 'nothing switched');
  assert.equal(status().version, '1.0.0');
  assert.equal(await login(), 200, 'the laboratory kept running throughout');

  const kept = await applyUpdate({ bundleDir: same, root, dataDir, controller, trust: { allowUnsigned: true }, healthTimeoutMs: 180_000 });
  assert.equal(kept.ok, true, JSON.stringify(kept));
  assert.equal(status().version, '1.0.2');
  assert.equal(await login(), 200, 'and signs in on the new version, its MongoDB from the new version’s folder');
  assert.equal((await mongodbCommand(['status', `--data-dir=${dataDir}`])).fcv, series, 'the update left the data’s compatibility version alone');
});

// A real MongoDB release upgrade through the server's own update — acceptance
// section M on this PC. Two MongoDB COMMUNITY Server folders, one release apart
// (e.g. 7.0 and 8.0, unzipped from mongodb.com), and the server and lab builds:
//
//   SPACE_TEST_MONGODB_FROM=<Community 7.0> SPACE_TEST_MONGODB_TO=<Community 8.0>
//   SPACE_TEST_SERVER_ROOT=… SPACE_TEST_LAB_ROOT=… [SPACE_TEST_MODULES=…]
const MONGO_FROM = process.env.SPACE_TEST_MONGODB_FROM;
const MONGO_TO = process.env.SPACE_TEST_MONGODB_TO;
const upgradeLive = !!(SERVER_ROOT && LAB_ROOT && MONGO_FROM && MONGO_TO);

test('a MongoDB release upgrade through an update: kept with the data unraised, rolled back, raised, and never back past the raise', { skip: !upgradeLive && 'set SPACE_TEST_MONGODB_FROM, SPACE_TEST_MONGODB_TO, SPACE_TEST_SERVER_ROOT and SPACE_TEST_LAB_ROOT', timeout: 3_600_000 }, async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'space-mongo-upgrade-'));
  const root = path.join(work, 'Server');
  const dataDir = path.join(work, 'data');
  fs.writeFileSync(PEM_FILE, KEY.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const controller = childController(root, dataDir);
  t.after(async () => {
    await controller.stop().catch(() => undefined);
    fs.rmSync(PEM_FILE, { force: true });
  });

  // Signed, as a release is: Community Server may be carried, Enterprise may not.
  const older = path.join(work, 'bundle-older');
  const newer = path.join(work, 'bundle-newer');
  await build('1.0.0', older, { more: [`--mongodb=${MONGO_FROM}`] });
  await build('2.0.0', newer, { more: [`--mongodb=${MONGO_TO}`] });
  const carried = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).mongodb;
  const { series, mongodbCommand } = require('../server/mongodb');
  const [from, to] = [carried(older), carried(newer)];
  const [fromSeries, toSeries] = [series(from), series(to)];
  assert.notEqual(fromSeries, toSeries, `two MongoDB releases are needed, not ${from} and ${to}`);

  process.env.OFFLINE_OWNER_PASSWORD = 'OwnerPass!2026';
  process.env.OFFLINE_BACKUP_ADMIN_PASSWORD = 'BackupPass!2026';
  process.env.OFFLINE_BACKUP_PASSPHRASE = 'a recovery passphrase for tests';
  await install({
    argv: [
      `--bundle=${older}`, `--install-root=${root}`, `--data-dir=${dataDir}`, '--no-service', '--mongo-port=27517', '--api-port=5598',
      '--tenant-id=6a3a23fb5248934a9c821efd', '--code=UpgradeTest', '--name-ar=ترقية', '--name-en=Upgrade test', '--username=owner', '--backup-username=backup', '--no-catalogue',
    ],
    log: () => undefined,
    trust: { keys: KEYS },
  });
  await controller.start();
  const signIn = async (username, password) =>
    (await fetch('http://127.0.0.1:5598/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serviceCode: 'upgradetest', username, password }) })).status;
  const both = async () => [await signIn('owner', 'OwnerPass!2026'), await signIn('backup', 'BackupPass!2026')];
  const mongo = async () => {
    const s = await mongodbCommand(['status', `--data-dir=${dataDir}`]);
    return [s.bundled, s.version, s.fcv];
  };
  const serverVersion = () => JSON.parse(fs.readFileSync(paths(dataDir).status, 'utf8')).version;
  const update = (bundleDir) => applyUpdate({ bundleDir, root, dataDir, controller, trust: { keys: KEYS }, healthTimeoutMs: 300_000 });
  const back = () => rollback({ root, dataDir, controller, healthTimeoutMs: 300_000 });

  assert.deepEqual(await mongo(), [true, from, fromSeries], 'installed on the older release, the data at it');
  assert.deepEqual(await both(), [200, 200]);

  // M3: one release ahead — kept, and the data left where it was.
  const up = await update(newer);
  assert.equal(up.ok, true, JSON.stringify(up));
  assert.ok(up.backup && fs.existsSync(up.backup), 'backed up by the older version first');
  assert.equal(serverVersion(), '2.0.0');
  assert.deepEqual(await mongo(), [true, to, fromSeries], `MongoDB ${to} runs the data still at ${fromSeries}`);
  assert.deepEqual(await both(), [200, 200]);

  // M4: back to the older MongoDB, which opens the data because nothing raised it.
  const down = await back();
  assert.equal(down.ok, true, JSON.stringify(down));
  assert.equal(serverVersion(), '1.0.0');
  assert.deepEqual(await mongo(), [true, from, fromSeries]);
  assert.deepEqual(await both(), [200, 200]);

  // M5: forward again, then the deliberate raise.
  assert.equal((await update(newer)).ok, true);
  assert.deepEqual(await mongodbCommand(['raise-fcv', `--data-dir=${dataDir}`]), { fcv: toSeries, changed: true, from: fromSeries });
  assert.deepEqual(await mongo(), [true, to, toSeries]);
  assert.deepEqual(await both(), [200, 200]);

  // M6: no way back past the raise — refused before anything stops.
  await assert.rejects(back(), (error) => error.message.includes(`raised to ${toSeries},`));
  assert.equal(readState(root).current, '2.0.0');
  assert.equal(serverVersion(), '2.0.0');
  assert.deepEqual(await both(), [200, 200], 'the laboratory kept running');
});
