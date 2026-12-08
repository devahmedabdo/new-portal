'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { safePath, verifyBundle, writeManifest } = require('../server/bundle');
const { compareVersions, currentTarget, installVersion, layout, pruneVersions, readState, switchTo } = require('../server/versions');
const { applyUpdate, rollback } = require('../server/update');
const { paths } = require('../server/config');

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'space-update-'));
const KEY = crypto.generateKeyPairSync('ed25519');
const PEM = KEY.privateKey.export({ type: 'pkcs8', format: 'pem' });
const KEYS = { 'test-1': KEY.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };

/** A small bundle: a few files, a manifest, signed unless told not to. */
async function bundle(version, { sign = true, files = {}, extra } = {}) {
  const dir = scratch();
  const content = { 'server/main.js': `// v${version}\n`, 'api/dist/x.js': 'module.exports = 1;\n', 'lab/index.html': '<!doctype html>', ...files };
  for (const [name, text] of Object.entries(content)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  await writeManifest(dir, { version, extra, ...(sign ? { kid: 'test-1', privateKeyPem: PEM } : {}) });
  return dir;
}

test('a bundle verifies only signed by a known key and exactly as signed', async () => {
  const dir = await bundle('1.0.0');
  assert.equal((await verifyBundle(dir, { keys: KEYS })).ok, true);
  assert.equal((await verifyBundle(dir, { keys: {} })).reason, 'unknown-key');

  const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  assert.equal((await verifyBundle(dir, { keys: { 'test-1': other } })).reason, 'bad-signature');

  fs.appendFileSync(path.join(dir, 'lab', 'index.html'), '<script>steal()</script>');
  assert.deepEqual(await verifyBundle(dir, { keys: KEYS }), { ok: false, reason: 'changed-file', detail: 'lab/index.html' });

  const planted = await bundle('1.0.0');
  fs.writeFileSync(path.join(planted, 'server', 'extra.js'), 'evil()');
  assert.deepEqual(await verifyBundle(planted, { keys: KEYS }), { ok: false, reason: 'extra-file', detail: 'server/extra.js' });

  const missing = await bundle('1.0.0');
  fs.rmSync(path.join(missing, 'api', 'dist', 'x.js'));
  assert.equal((await verifyBundle(missing, { keys: KEYS })).reason, 'missing-file');

  const edited = await bundle('1.0.0');
  const manifest = JSON.parse(fs.readFileSync(path.join(edited, 'manifest.json'), 'utf8'));
  manifest.version = '9.9.9';
  fs.writeFileSync(path.join(edited, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  assert.equal((await verifyBundle(edited, { keys: KEYS })).reason, 'bad-signature');
});

test('an unsigned bundle is refused unless unsigned ones are allowed', async () => {
  const dir = await bundle('1.0.0', { sign: false });
  assert.equal((await verifyBundle(dir, { keys: KEYS })).reason, 'unsigned');
  assert.equal((await verifyBundle(dir, { keys: KEYS, allowUnsigned: true })).ok, true);
});

test('a manifest can name nothing outside its bundle', () => {
  for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:/Windows/x', 'a\\b', 'a//b', 'con', 'lab/nul.txt', 'a/b?']) assert.equal(safePath(bad), false, bad);
  for (const good of ['server/main.js', 'api/node_modules/@nestjs/core/index.js', 'lab/assets/i18n/ar.json']) assert.equal(safePath(good), true, good);
});

test('versions sit side by side; current is a junction; a different bundle cannot take a version’s name', async () => {
  const root = scratch();
  await installVersion(await bundle('1.0.0'), root, { keys: KEYS });
  switchTo(root, '1.0.0', 'first install');
  assert.equal(currentTarget(root), layout(root).version('1.0.0'));
  assert.equal(fs.readFileSync(path.join(layout(root).current, 'server', 'main.js'), 'utf8'), '// v1.0.0\n');

  const again = await installVersion(await bundle('1.0.0'), root, { keys: KEYS }).catch((error) => error);
  assert.equal(again.reason, 'version-clash', 'a rebuilt 1.0.0 is not the installed 1.0.0');

  await installVersion(await bundle('1.1.0'), root, { keys: KEYS });
  switchTo(root, '1.1.0', 'update');
  assert.equal(currentTarget(root), layout(root).version('1.1.0'));
  assert.equal(fs.readFileSync(path.join(layout(root).version('1.0.0'), 'server', 'main.js'), 'utf8'), '// v1.0.0\n', 'switching never touches the version left');
  assert.deepEqual([readState(root).current, readState(root).previous], ['1.1.0', '1.0.0']);

  const refused = await installVersion(await bundle('1.2.0', { sign: false }), root, { keys: KEYS }).catch((error) => error);
  assert.equal(refused.reason, 'unsigned');
  assert.equal(fs.existsSync(layout(root).version('1.2.0')), false, 'nothing of a refused bundle is left behind');
});

test('pruning keeps the current and the previous version', async () => {
  const root = scratch();
  for (const v of ['1.0.0', '1.1.0', '1.2.0']) await installVersion(await bundle(v), root, { keys: KEYS });
  switchTo(root, '1.1.0');
  switchTo(root, '1.2.0');
  assert.deepEqual(await pruneVersions(root, 2), ['1.0.0']);
  assert.deepEqual(fs.readdirSync(layout(root).versions).sort(), ['1.1.0', '1.2.0']);
  assert.ok(compareVersions('1.10.0', '1.9.0') > 0 && compareVersions('1.0.0-beta.1', '1.0.0') < 0);
});

/**
 * A stand-in for the server: start() reads the version `current` points at,
 * writes it to status.json as the supervisor does, and answers /health — 200,
 * or 503 when the version carries a `broken` marker.
 */
function fakeServer(root, dataDir, port) {
  let server = null;
  return {
    starts: [],
    async start() {
      const manifest = JSON.parse(fs.readFileSync(path.join(layout(root).current, 'manifest.json'), 'utf8'));
      const broken = fs.existsSync(path.join(layout(root).current, 'server', 'broken'));
      this.starts.push(manifest.version);
      fs.writeFileSync(paths(dataDir).status, JSON.stringify({ version: manifest.version, state: broken ? 'degraded' : 'running' }));
      server = http.createServer((req, res) => res.writeHead(broken ? 503 : 200).end());
      await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
    },
    async stop() {
      if (!server) return;
      await new Promise((resolve) => server.close(resolve));
      server = null;
      fs.rmSync(paths(dataDir).status, { force: true });
    },
  };
}

test('an update that comes up healthy is kept; one that does not is rolled back, and previous never names it', async () => {
  const root = scratch();
  const dataDir = scratch();
  const port = 5390 + Math.floor(Math.random() * 50);
  fs.writeFileSync(paths(dataDir).config, JSON.stringify({ api: { port } }));
  const server = fakeServer(root, dataDir, port);

  await installVersion(await bundle('1.0.0'), root, { keys: KEYS });
  switchTo(root, '1.0.0', 'first install');
  await server.start();

  const kept = await applyUpdate({ bundleDir: await bundle('1.1.0'), root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 5000, backup: false });
  assert.equal(kept.ok, true);
  assert.deepEqual([readState(root).current, readState(root).previous], ['1.1.0', '1.0.0']);

  const broken = await applyUpdate({ bundleDir: await bundle('1.2.0', { files: { 'server/broken': '' } }), root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 4000, backup: false });
  assert.equal(broken.ok, false);
  assert.equal(broken.rolledBack, true);
  assert.equal(broken.healthyAfterRollback, true);
  assert.equal(currentTarget(root), layout(root).version('1.1.0'));
  assert.deepEqual([readState(root).current, readState(root).previous], ['1.1.0', '1.0.0'], 'previous is still 1.0.0, not the version that failed');
  assert.deepEqual(server.starts, ['1.0.0', '1.1.0', '1.2.0', '1.1.0']);
  assert.ok(readState(root).history.some((h) => h.event === 'rolled-back' && h.version === '1.2.0'));

  const back = await rollback({ root, dataDir, controller: server, healthTimeoutMs: 5000 });
  assert.equal(back.ok, true);
  assert.equal(back.to, '1.0.0');
  await server.stop();
});

test('an update carrying MongoDB two releases ahead of the data is refused before anything stops; a rollback past a raise too', async () => {
  const root = scratch();
  const dataDir = scratch();
  // A port the OS hands out: a fixed range can fall on one Windows reserves (5357 is WSD's).
  const port = await new Promise((resolve) => {
    const probe = http.createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });
  const current = layout(root).current;
  // A server running its bundle's MongoDB, as install.js sets it up.
  fs.writeFileSync(paths(dataDir).config, JSON.stringify({ serverRoot: path.join(current, 'api'), api: { port }, mongod: { binary: path.join(current, 'mongodb', 'bin', 'mongod.exe') } }));
  const server = fakeServer(root, dataDir, port);
  const carrying = (version, mongodb, more = {}) => bundle(version, { files: { 'mongodb/bin/mongod.exe': `mongod ${mongodb}`, ...more }, extra: { mongodb } });

  await installVersion(await carrying('1.0.0', '6.0.20'), root, { keys: KEYS });
  switchTo(root, '1.0.0', 'first install');
  await server.start();

  await assert.rejects(
    applyUpdate({ bundleDir: await carrying('2.0.0', '8.0.4'), root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 2000, backup: false, fcv: async () => '6.0' }),
    /more than one release behind/,
  );
  assert.equal(readState(root).current, '1.0.0', 'nothing switched');
  assert.deepEqual(server.starts, ['1.0.0'], 'the server was never stopped');

  const checked = [];
  const mongodCheck = (options) => (checked.push(options), { version: '7.0.14', runtimeInstalled: false });
  const next = await applyUpdate({ bundleDir: await carrying('1.1.0', '7.0.14'), root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 5000, backup: false, fcv: async () => '6.0', mongodCheck });
  assert.equal(next.ok, true, 'one release ahead of the data: kept');
  assert.equal(checked.length, 1, 'the new version’s mongod was checked to start here first');
  assert.equal(checked[0].mongod, path.join(layout(root).version('1.1.0'), 'mongodb', 'bin', 'mongod.exe'));

  // The data raised to 7.0 afterwards (mongodb.js raise-fcv): 6.0 can no longer open it.
  await assert.rejects(rollback({ root, dataDir, controller: server, healthTimeoutMs: 2000, fcv: async () => '7.0' }), /raised to 7\.0/);
  assert.equal(readState(root).current, '1.1.0');
  await server.stop();
});

test('an update refuses to start without a backup when backups are not set up', async () => {
  const root = scratch();
  const dataDir = scratch();
  fs.writeFileSync(paths(dataDir).config, JSON.stringify({ api: { port: 5389 } }));
  const server = fakeServer(root, dataDir, 5389);
  await installVersion(await bundle('1.0.0'), root, { keys: KEYS });
  switchTo(root, '1.0.0', 'first install');
  await assert.rejects(
    applyUpdate({ bundleDir: await bundle('1.1.0'), root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 2000 }),
    /Backups are not set up/,
  );
  assert.equal(readState(root).current, '1.0.0', 'nothing switched');
});

test('no environment variable makes a key trusted, or relaxes anything, for code inside a bundle', async () => {
  const { runningFromBundle, trustedKeys } = require('../server/bundle');
  const dir = await bundle('1.0.0');
  process.env.SPACE_LAB_UPDATE_EXTRA_KEYS = JSON.stringify(KEYS);
  try {
    assert.deepEqual(trustedKeys(), require('../server/update-keys').UPDATE_PUBLIC_KEYS, 'only the built-in keys');
    assert.equal((await verifyBundle(dir)).reason, 'unknown-key', 'a key named in the environment is not trusted');
  } finally {
    delete process.env.SPACE_LAB_UPDATE_EXTRA_KEYS;
  }
  assert.equal(runningFromBundle(), false, 'the repository is not a bundle');
});

test('an installed server starts its API in production, with no test licence keys passed on', () => {
  const { Supervisor } = require('../server/supervisor');
  const { PLATFORM_API } = require('../src/shared/platform');
  const fake = (version) => ({
    version,
    inheritedEnv: Supervisor.prototype.inheritedEnv,
    config: { api: { port: 5000, bindHost: '127.0.0.1', corsOrigins: [] }, whatsapp: { port: 5103, database: 'whatsapp' } },
    mongo: { appUri: () => 'mongodb://x' },
    secrets: { jwtSecret: 's', whatsappApiKey: 'wak_0123456789ab_' + 'k'.repeat(43), whatsappWebhookSecret: 'w'.repeat(43) },
    paths: { uploads: 'u', exports: 'e', license: 'l', installationKey: 'k', backupKeys: 'b', backups: 'bk' },
  });
  process.env.SPACE_LAB_API_NODE_ENV = 'development';
  process.env.LICENSE_EXTRA_KEYS = '{"evil":"key"}';
  process.env.SPACE_LAB_PLATFORM_API = 'http://127.0.0.1:9';
  try {
    const installed = Supervisor.prototype.apiEnv.call(fake('1.4.0'));
    assert.equal(installed.NODE_ENV, 'production');
    assert.equal(installed.LICENSE_EXTRA_KEYS, undefined);
    assert.equal(installed.SPACE_LAB_VERSION, '1.4.0', 'the API is told its bundle version, to stamp on its answers (M1)');
    assert.equal(installed.WA_GATEWAY_URL, 'http://127.0.0.1:5103', 'its WhatsApp gateway, on this PC');
    assert.equal(installed.LICENSE_PLATFORM_URL, PLATFORM_API, 'an installed server asks the real platform for licences, whatever the environment says');
    const repository = Supervisor.prototype.apiEnv.call(fake(null));
    assert.equal(repository.NODE_ENV, 'development', 'a developer running from the repository still may');
    assert.equal(repository.LICENSE_PLATFORM_URL, 'http://127.0.0.1:9', 'and may point it at a test platform');
  } finally {
    delete process.env.SPACE_LAB_API_NODE_ENV;
    delete process.env.LICENSE_EXTRA_KEYS;
    delete process.env.SPACE_LAB_PLATFORM_API;
  }
});

test('a damaged installation is laid down again from its own bundle; another version or another build is refused before anything stops', async () => {
  const { repair } = require('../server/update');
  const root = scratch();
  const dataDir = scratch();
  const port = 5440 + Math.floor(Math.random() * 50);
  fs.writeFileSync(paths(dataDir).config, JSON.stringify({ api: { port } }));
  const server = fakeServer(root, dataDir, port);
  const original = await bundle('1.0.0');
  await installVersion(original, root, { keys: KEYS });
  switchTo(root, '1.0.0', 'first install');
  await server.start();

  // The program files are changed after installing: the server would refuse them.
  fs.writeFileSync(path.join(layout(root).current, 'server', 'main.js'), 'patched()\n');
  fs.writeFileSync(path.join(layout(root).current, 'server', 'added.js'), 'evil()\n');
  assert.equal((await verifyBundle(layout(root).current, { keys: KEYS })).ok, false);

  const other = await repair({ bundleDir: await bundle('1.1.0'), root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 5000 }).catch((error) => error);
  assert.match(other.message, /a repair lays the same version down again/);
  const rebuilt = await repair({ bundleDir: await bundle('1.0.0'), root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 5000 }).catch((error) => error);
  assert.match(rebuilt.message, /another build of 1\.0\.0/);
  assert.deepEqual(server.starts, ['1.0.0'], 'nothing stopped or started for a refused bundle');

  const repaired = await repair({ bundleDir: original, root, dataDir, controller: server, trust: { keys: KEYS }, healthTimeoutMs: 5000 });
  assert.deepEqual(repaired, { ok: true, version: '1.0.0' });
  assert.equal((await verifyBundle(layout(root).current, { keys: KEYS })).ok, true, 'every file as released, and nothing added');
  assert.equal(fs.readFileSync(path.join(layout(root).current, 'server', 'main.js'), 'utf8'), '// v1.0.0\n');
  assert.deepEqual(server.starts, ['1.0.0', '1.0.0']);
  assert.deepEqual(fs.readdirSync(layout(root).versions), ['1.0.0'], 'the damaged copy is gone once the repaired one is healthy');
  assert.ok(readState(root).history.some((h) => h.event === 'repaired' && h.version === '1.0.0'));
  await server.stop();
});

test('pruning removes a copy a repair set aside, and never counts it as a version', async () => {
  const root = scratch();
  for (const v of ['1.0.0', '1.1.0']) await installVersion(await bundle(v), root, { keys: KEYS });
  switchTo(root, '1.0.0', 'first install');
  switchTo(root, '1.1.0', 'update');
  fs.mkdirSync(path.join(layout(root).versions, '1.1.0.damaged-1730000000000'));
  assert.deepEqual(await pruneVersions(root), ['1.1.0.damaged-1730000000000']);
  assert.deepEqual(fs.readdirSync(layout(root).versions).sort(), ['1.0.0', '1.1.0']);
});

test('a failed backup before an update says why in words, not as the tool\'s JSON line', () => {
  const { scriptFailure } = require('../server/update');
  // Whole, `{"error":"…"}` reached the error log as `{"…":"…"}`: quoted values are scrubbed.
  assert.equal(scriptFailure({ status: 1, stdout: '', stderr: 'progress\n{"error":"No space left on device"}\n' }), 'No space left on device');
  assert.equal(scriptFailure({ status: 1, stdout: '', stderr: 'Error: Cannot find module x\r\n    at load (main.js:1:2)' }), 'at load (main.js:1:2)');
  assert.equal(scriptFailure({ status: null, stdout: null, stderr: null, error: new Error('spawn node ENOENT') }), 'spawn node ENOENT');
  assert.equal(scriptFailure({ status: 3, stdout: '', stderr: '' }), 'exit code 3');
});
