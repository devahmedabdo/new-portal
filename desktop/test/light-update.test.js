'use strict';

/**
 * LIGHT server updates: a release's own signed manifest with only the files
 * that changed (tools/light-bundle.js); the server takes the rest from what it
 * has installed (server/versions.js fillFromInstalled). The point of these
 * tests is that NOTHING about trust moves: an installed file is used only if
 * its bytes are the signed ones, the assembled version is verified in full, a
 * first install never comes from a light bundle, and a server whose updater
 * predates them refuses one before anything stops.
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { MANIFEST, SIGNATURE, verifyBundle, writeManifest } = require('../server/bundle');
const { ASSEMBLES, canApply, installVersion, layout, relayVersion, switchTo } = require('../server/versions');
const { makeLight, isLight } = require('../tools/light-bundle');

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'space-light-'));
const KEY = crypto.generateKeyPairSync('ed25519');
const PEM = KEY.privateKey.export({ type: 'pkcs8', format: 'pem' });
const KEYS = { 'test-1': KEY.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
const trust = { keys: KEYS };

/** A release: the big files that seldom change, and our own that do. */
async function release(version, { files = {}, assembles = true } = {}) {
  const dir = scratch();
  const content = {
    'node/node.exe': 'NODE-24.2.0 '.repeat(1000),
    'mongodb/bin/mongod.exe': 'MONGOD-8.0.34 '.repeat(1000),
    'api/node_modules/bcrypt/index.js': 'module.exports = "bcrypt";\n',
    'api/dist/main.jsc': `bytecode of ${version}`,
    'server/main.js': `// v${version}\n`,
    'lab/index.html': `<!doctype html><title>${version}</title>`,
    ...files,
  };
  for (const [name, text] of Object.entries(content)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  await writeManifest(dir, { version, kid: 'test-1', privateKeyPem: PEM, extra: assembles ? { assembles: ASSEMBLES } : {} });
  return dir;
}

/** A server with `version` installed and running. */
async function serverOn(full) {
  const root = scratch();
  const { version } = await installVersion(full, root, trust);
  switchTo(root, version, 'first install');
  return root;
}

const light = async (full, base) => {
  const out = path.join(scratch(), 'light');
  return { dir: out, report: await makeLight({ full, base, out, keys: KEYS }) };
};

test('a light bundle carries only what changed, under the release’s own signature, byte for byte', async () => {
  const base = await release('1.2.0');
  const full = await release('1.3.0');
  const { dir, report } = await light(full, base);
  assert.deepEqual(
    { version: report.version, base: report.base, carried: report.carried, left: report.left, baseAssembles: report.baseAssembles },
    { version: '1.3.0', base: '1.2.0', carried: 3, left: 3, baseAssembles: true },
  );
  assert.ok(!fs.existsSync(path.join(dir, 'node', 'node.exe')) && !fs.existsSync(path.join(dir, 'mongodb')));
  assert.ok(fs.existsSync(path.join(dir, 'server', 'main.js')));
  for (const name of [MANIFEST, SIGNATURE]) {
    assert.deepEqual(fs.readFileSync(path.join(dir, name)), fs.readFileSync(path.join(full, name)), `${name} is the release's own`);
  }
  assert.equal(await isLight(dir), true);
  assert.equal(await isLight(full), false);
  // As a bundle it is not whole; as a light one every file it carries is checked.
  assert.equal((await verifyBundle(dir, trust)).reason, 'missing-file');
  const checked = await verifyBundle(dir, { ...trust, allowMissing: true });
  assert.equal(checked.ok, true);
  assert.deepEqual(checked.missing?.sort(), ['api/node_modules/bcrypt/index.js', 'mongodb/bin/mongod.exe', 'node/node.exe']);
});

test('the app recognises a light bundle inside its installer — what it looks for travels even unchanged', async () => {
  // 1.0.11-light and 1.0.12-light shipped without `server/install.js` (it had
  // not changed), so the app found no server in its installer and This PC →
  // Updates called the laboratory's server up to date.
  const { findBundle } = require('../src/main/server-install');
  const stub = { 'server/install.js': "require('./bytecode-runtime').run('install');\n" };
  const base = await release('1.2.0', { files: stub });
  const full = await release('1.3.0', { files: stub });
  const { dir } = await light(full, base);
  assert.ok(fs.existsSync(path.join(dir, 'server', 'install.js')), 'carried although unchanged');
  assert.deepEqual(findBundle(dir), { bundle: dir, winsw: null });
  // Carried as the signed bytes, like everything else it carries.
  assert.equal((await verifyBundle(dir, { ...trust, allowMissing: true })).ok, true);
});

test('the server assembles it from the version installed — and what it installs is the release, verified in full', async () => {
  const base = await release('1.2.0');
  const full = await release('1.3.0');
  const root = await serverOn(base);
  const { dir } = await light(full, base);

  assert.deepEqual(await installVersion(dir, root, trust), { version: '1.3.0', installed: true });
  const installed = layout(root).version('1.3.0');
  assert.equal((await verifyBundle(installed, trust)).ok, true, 'no file missing, none changed, none extra');
  for (const name of ['node/node.exe', 'mongodb/bin/mongod.exe', 'server/main.js']) {
    assert.deepEqual(fs.readFileSync(path.join(installed, name)), fs.readFileSync(path.join(full, name)));
  }
  assert.ok(!fs.existsSync(`${installed}.partial`));
});

test('an installed file is used only if its BYTES are the signed ones: a doctored one is never taken', async () => {
  const base = await release('1.2.0');
  const full = await release('1.3.0');
  const root = await serverOn(base);
  // Somebody with access to the program folder changes the installed runtime.
  fs.writeFileSync(path.join(layout(root).version('1.2.0'), 'node', 'node.exe'), 'a node.exe that does something else');
  const { dir } = await light(full, base);

  const refused = await installVersion(dir, root, trust).catch((error) => error);
  assert.equal(refused.reason, 'needs-full');
  assert.match(refused.message, /node\/node\.exe/);
  assert.ok(!fs.existsSync(layout(root).version('1.3.0')), 'nothing installed');
  assert.ok(!fs.existsSync(`${layout(root).version('1.3.0')}.partial`), 'nothing left half-done');

  // The full release still installs: it brings its own node.exe.
  assert.deepEqual(await installVersion(full, root, trust), { version: '1.3.0', installed: true });
});

test('a doctored file in the previous version is passed over for an intact one elsewhere', async () => {
  const v1 = await release('1.1.0');
  const v2 = await release('1.2.0');
  const full = await release('1.3.0');
  const root = await serverOn(v1);
  await installVersion(v2, root, trust);
  switchTo(root, '1.2.0', 'update');
  fs.writeFileSync(path.join(layout(root).version('1.2.0'), 'mongodb', 'bin', 'mongod.exe'), 'not the released mongod');
  const { dir } = await light(full, v2);

  await installVersion(dir, root, trust);
  const mongod = path.join(layout(root).version('1.3.0'), 'mongodb', 'bin', 'mongod.exe');
  assert.deepEqual(fs.readFileSync(mongod), fs.readFileSync(path.join(full, 'mongodb', 'bin', 'mongod.exe')));
});

test('a light bundle never installs a server where there is none', async () => {
  const { dir } = await light(await release('1.3.0'), await release('1.2.0'));
  const root = scratch();
  const refused = await installVersion(dir, root, trust).catch((error) => error);
  assert.equal(refused.reason, 'needs-full');
  assert.deepEqual(fs.existsSync(layout(root).versions) ? fs.readdirSync(layout(root).versions) : [], []);
});

test('a file the light bundle carries, changed or added on the way, is refused before it is installed', async () => {
  const base = await release('1.2.0');
  const full = await release('1.3.0');
  const root = await serverOn(base);

  const changed = await light(full, base);
  fs.writeFileSync(path.join(changed.dir, 'server', 'main.js'), 'evil()\n');
  assert.equal((await verifyBundle(changed.dir, { ...trust, allowMissing: true })).reason, 'changed-file');
  assert.equal((await installVersion(changed.dir, root, trust).catch((error) => error)).message.includes('changed-file'), true);

  const planted = await light(full, base);
  fs.writeFileSync(path.join(planted.dir, 'server', 'extra.js'), 'evil()\n');
  assert.equal((await verifyBundle(planted.dir, { ...trust, allowMissing: true })).reason, 'extra-file');
  assert.equal((await installVersion(planted.dir, root, trust).catch((error) => error)).message.includes('extra-file'), true);

  // And a manifest edited to name other bytes is no longer the signed one.
  const forged = await light(full, base);
  const manifest = JSON.parse(fs.readFileSync(path.join(forged.dir, MANIFEST), 'utf8'));
  manifest.files['node/node.exe'] = crypto.createHash('sha256').update('another node').digest('hex');
  fs.writeFileSync(path.join(forged.dir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
  assert.equal((await installVersion(forged.dir, root, trust).catch((error) => error)).reason, 'bad-signature');
  assert.ok(!fs.existsSync(layout(root).version('1.3.0')));
});

test('a light bundle is offered only where it can be applied', async () => {
  const old = await release('1.1.0', { assembles: false });
  const base = await release('1.2.0');
  const full = await release('1.3.0');
  const { dir } = await light(full, base);
  const manifestOf = (d) => JSON.parse(fs.readFileSync(path.join(d, MANIFEST), 'utf8'));

  // A full bundle: always.
  assert.deepEqual(await canApply(full, manifestOf(full), await serverOn(old)), { light: false, ok: true });
  // A server whose updater predates light bundles.
  assert.equal((await canApply(dir, manifestOf(dir), await serverOn(old))).reason, 'updater-too-old');
  // One that assembles, with the files it leaves out.
  assert.deepEqual(await canApply(dir, manifestOf(dir), await serverOn(base)), { light: true, ok: true });
  // One that assembles, without them (another Node in the release): the full one.
  const newNode = await release('1.4.0', { files: { 'node/node.exe': 'NODE-26 '.repeat(1000) } });
  const lighter = await light(newNode, full);
  const fit = await canApply(lighter.dir, manifestOf(lighter.dir), await serverOn(base));
  assert.equal(fit.ok, true, 'node.exe changed, so the light bundle carries it');
  const tooLight = await light(newNode, base);
  fs.rmSync(path.join(tooLight.dir, 'node'), { recursive: true });
  assert.equal((await canApply(tooLight.dir, manifestOf(tooLight.dir), await serverOn(base))).reason, 'needs-full');
});

test('an updater from before light bundles refuses one safely: nothing installed', async () => {
  // What the OLD installVersion did: copy the bundle, verify the copy in full.
  const base = await release('1.2.0');
  const { dir } = await light(await release('1.3.0'), base);
  assert.equal((await verifyBundle(dir, trust)).reason, 'missing-file');
});

test('a repair from a light bundle keeps the damaged copy’s intact files, and only those', async () => {
  const base = await release('1.2.0');
  const full = await release('1.3.0');
  const root = await serverOn(base);
  await installVersion(full, root, trust);
  switchTo(root, '1.3.0', 'update');
  const { dir } = await light(full, base);
  const current = layout(root).version('1.3.0');

  // Our own file damaged: the light bundle carries it, so the repair lays it down.
  fs.writeFileSync(path.join(current, 'server', 'main.js'), 'patched()\n');
  const repaired = await relayVersion(dir, root, trust);
  assert.equal((await verifyBundle(current, trust)).ok, true);
  fs.rmSync(repaired.aside, { recursive: true, force: true });

  // The runtime damaged, in every installed copy: a light bundle cannot repair that.
  for (const v of ['1.2.0', '1.3.0']) fs.writeFileSync(path.join(layout(root).version(v), 'node', 'node.exe'), 'tampered');
  const refused = await relayVersion(dir, root, trust).catch((error) => error);
  assert.equal(refused.reason, 'needs-full');
  assert.ok(fs.existsSync(current), 'the installed version is left where it was');
  // The full release repairs it.
  await relayVersion(full, root, trust);
  assert.equal((await verifyBundle(current, trust)).ok, true);
});
