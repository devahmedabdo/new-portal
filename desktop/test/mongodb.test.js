'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { canOpen, ensureMongodRuns, mongoChangeProblem, needsVcRuntime, runsBundledMongo, series } = require('../server/mongodb');
const { DEFAULTS, paths } = require('../server/config');

test('a MongoDB release opens data at its own compatibility version or the one before, nothing else', () => {
  assert.equal(series('8.0.4'), '8.0');
  assert.equal(series('nonsense'), null);
  const table = [
    ['8.0.4', '8.0', true],
    ['8.0.4', '7.0', true],
    ['8.0.4', '6.0', false], // two releases behind: install 7.0 first
    ['7.0.12', '8.0', false], // after a raise, the older binary cannot open the data
    ['5.0.9', '4.4', true],
    ['5.0.9', '5.0', true],
    ['8.0.4', '', false],
  ];
  for (const [binary, fcv, expected] of table) assert.equal(canOpen(binary, fcv), expected, `${binary} on ${fcv}`);
});

/** An installed server's data folder, its MongoDB either its bundle's own or one installed apart. */
function server({ bundled }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'space-mongo-'));
  const current = path.join(root, 'current');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const binary = bundled ? path.join(current, 'mongodb', 'bin', 'mongod.exe') : 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
  fs.writeFileSync(paths(dataDir).config, JSON.stringify({ ...DEFAULTS, serverRoot: path.join(current, 'api'), mongod: { ...DEFAULTS.mongod, binary } }));
  return { root, current, dataDir };
}

/** A version's folder: its manifest naming the MongoDB it carries, and the binary. */
function version(root, name, mongodb) {
  const dir = path.join(root, 'versions', name);
  fs.mkdirSync(path.join(dir, 'mongodb', 'bin'), { recursive: true });
  if (mongodb) fs.writeFileSync(path.join(dir, 'mongodb', 'bin', 'mongod.exe'), '');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ version: name, ...(mongodb ? { mongodb } : {}) }));
  return dir;
}

const unread = () => Promise.reject(new Error('the data was read when nothing about MongoDB changes'));

test('an update moves MongoDB one release at most, and never back past a raise of the data', async () => {
  const { root, dataDir } = server({ bundled: true });
  const v7 = version(root, '1.0.0', '7.0.12');
  const v7b = version(root, '1.0.1', '7.0.14');
  const v8 = version(root, '1.1.0', '8.0.4');
  const none = version(root, '1.2.0', null);

  assert.equal(await mongoChangeProblem({ dataDir, currentDir: v7, targetDir: v7b, fcv: unread }), null, 'the same release: the data is not even asked');
  assert.equal(await mongoChangeProblem({ dataDir, currentDir: v7, targetDir: v8, fcv: async () => '7.0' }), null, '7.0 → 8.0 on data at 7.0');
  assert.match(await mongoChangeProblem({ dataDir, currentDir: v7, targetDir: v8, fcv: async () => '6.0' }), /more than one release behind/);
  assert.match(await mongoChangeProblem({ dataDir, currentDir: v8, targetDir: v7, fcv: async () => '8.0' }), /raised to 8\.0/, 'back to 7.0 after the data was raised');
  assert.equal(await mongoChangeProblem({ dataDir, currentDir: v8, targetDir: v7, fcv: async () => '7.0' }), null, 'back to 7.0 while the data was not raised');
  assert.match(await mongoChangeProblem({ dataDir, currentDir: v7, targetDir: none, fcv: unread }), /carries none/);
  const down = () => Promise.reject(new Error('connect ECONNREFUSED'));
  assert.match(await mongoChangeProblem({ dataDir, currentDir: v7, targetDir: v8, fcv: down }), /must be running/, 'an update waits for a running server');
  assert.equal(await mongoChangeProblem({ dataDir, currentDir: v8, targetDir: v7, fcv: down, unreadable: 'allow' }), null, 'a rollback by hand does not: it is wanted most when the server is down');
});

test('a mongod that does not start for want of the Visual C++ runtime gets it from the bundle, and only then', () => {
  const runs = { version: '8.0.34' };
  const ran = [];
  const install = (redist) => (ran.push(redist), 0);

  // A PC that has the runtime: nothing is installed.
  assert.deepEqual(ensureMongodRuns({ mongod: 'm.exe', redist: 'vc.exe', probe: () => runs, install }), { version: '8.0.34', runtimeInstalled: false });
  assert.deepEqual(ran, []);

  // A clean PC: installed quietly, then it starts.
  let present = false;
  const probe = () => (present ? runs : null);
  const installing = (redist) => (ran.push(redist), (present = true), 0);
  assert.deepEqual(ensureMongodRuns({ mongod: 'm.exe', redist: 'vc.exe', probe, install: installing }), { version: '8.0.34', runtimeInstalled: true });
  assert.deepEqual(ran, ['vc.exe']);

  // "A newer runtime is already installed" and "restart pending" are not failures.
  for (const code of [1638, 3010]) {
    present = false;
    assert.equal(ensureMongodRuns({ mongod: 'm.exe', redist: 'vc.exe', probe, install: () => ((present = true), code) }).runtimeInstalled, true);
  }

  // What cannot be fixed is said plainly, before anything relies on it.
  assert.throws(() => ensureMongodRuns({ mongod: 'm.exe', redist: null, probe: () => null, install }), /carries no Visual C\+\+ runtime installer/);
  assert.throws(() => ensureMongodRuns({ mongod: 'm.exe', redist: 'vc.exe', probe: () => null, install: () => 1603 }), /did not install \(exit 1603\)/);
  assert.throws(() => ensureMongodRuns({ mongod: 'm.exe', redist: 'vc.exe', probe: () => null, install: () => 0 }), /still does not start/);
});

test('a mongod that imports the Visual C++ runtime is recognised from its file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-vcrt-'));
  fs.writeFileSync(path.join(dir, 'needs.exe'), Buffer.concat([Buffer.from('MZ…'), Buffer.from('KERNEL32.dll\0MSVCP140.dll\0VCRUNTIME140.dll\0', 'latin1')]));
  fs.writeFileSync(path.join(dir, 'static.exe'), Buffer.from('MZ… KERNEL32.dll\0', 'latin1'));
  assert.equal(needsVcRuntime(path.join(dir, 'needs.exe')), true);
  assert.equal(needsVcRuntime(path.join(dir, 'static.exe')), false);
});

test('a MongoDB installed apart is never changed by an update, so nothing about it is checked', async () => {
  const { root, dataDir } = server({ bundled: false });
  assert.equal(runsBundledMongo(JSON.parse(fs.readFileSync(paths(dataDir).config, 'utf8'))), false);
  const target = version(root, '1.1.0', '8.0.4');
  assert.equal(await mongoChangeProblem({ dataDir, currentDir: version(root, '1.0.0', null), targetDir: target, fcv: unread }), null);
});
