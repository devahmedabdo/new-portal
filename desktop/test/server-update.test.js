'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const { installedServer, lastLogLine, serverUpdateAvailable, serverUpdateCommand, serverUpdateOutcome } = require('../src/main/server-update');

/** A server installed the way install.js lays it out: server.json naming `<root>\current\…`, the manifest in `current`. */
function fakeInstall(/** @type {string | null} */ version) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-server-update-'));
  const dataDir = path.join(base, 'data');
  const current = path.join(base, 'root', 'current');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(current, 'server'), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'server.json'),
    JSON.stringify({ node: path.join(current, 'node', 'node.exe'), programDir: path.join(current, 'server'), serverRoot: path.join(current, 'api') }),
  );
  if (version) fs.writeFileSync(path.join(current, 'manifest.json'), JSON.stringify({ version, files: {} }));
  return { base, dataDir, current };
}

test('installedServer: the version current points at, and the node and programs an update runs from', () => {
  const { base, dataDir, current } = fakeInstall('1.1.0');
  try {
    assert.deepEqual(installedServer(dataDir), { version: '1.1.0', node: path.join(current, 'node', 'node.exe'), programDir: path.join(current, 'server') });
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('installedServer: nothing to offer without a server, or one whose manifest cannot be read', () => {
  const missing = path.join(os.tmpdir(), `space-lab-no-server-${Date.now()}`);
  assert.equal(installedServer(missing), null);
  const { base, dataDir } = fakeInstall(null);
  try {
    assert.equal(installedServer(dataDir), null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('serverUpdateAvailable: only a NEWER carried server, and only where one is installed', () => {
  assert.equal(serverUpdateAvailable('1.1.0', '1.1.1'), true);
  assert.equal(serverUpdateAvailable('1.0.0', '1.1.0'), true);
  assert.equal(serverUpdateAvailable('1.1.1', '1.1.1'), false);
  // An app rolled back by hand does not take its server back with it.
  assert.equal(serverUpdateAvailable('1.2.0', '1.1.1'), false);
  assert.equal(serverUpdateAvailable(null, '1.1.1'), false);
  assert.equal(serverUpdateAvailable('1.1.0', null), false);
});

test('serverUpdateCommand: the INSTALLED updater runs, given the carried bundle — never the media’s own code', () => {
  const programDir = 'C:\\Program Files\\SpaceLab\\Server\\current\\server';
  const node = 'C:\\Program Files\\SpaceLab\\Server\\current\\node\\node.exe';
  const bundle = 'C:\\Users\\x\\AppData\\Local\\Programs\\space-lab\\resources\\server-media\\server';
  const command = serverUpdateCommand({ node, programDir, bundle, out: 'o.json', log: 'l.log' });
  assert.equal(command.file, node);
  assert.deepEqual(command.args, [path.join(programDir, 'update.js'), 'apply', `--bundle=${bundle}`, '--out=o.json', '--log=l.log']);
  assert.ok(!command.args.some((arg) => arg.startsWith(bundle) && arg.endsWith('.js')), 'nothing from the media is run');
});

test('serverUpdateOutcome: what an updater with --out wrote', () => {
  const base = { code: 0, installedAfter: '1.1.1', from: '1.1.0', to: '1.1.1' };
  assert.deepEqual(serverUpdateOutcome({ ...base, written: { ok: true, from: '1.1.0', to: '1.1.1', backup: 'C:\\b.slbackup' } }), { ok: true, from: '1.1.0', to: '1.1.1', backup: 'C:\\b.slbackup' });
  assert.deepEqual(serverUpdateOutcome({ ...base, code: 3, installedAfter: '1.1.0', written: { ok: false, rolledBack: true, reason: 'no answer' } }), { ok: false, reason: 'rolled-back', message: 'no answer' });
  assert.deepEqual(serverUpdateOutcome({ ...base, code: 3, installedAfter: '1.1.0', written: { ok: false, rolledBack: false } }), { ok: false, reason: 'failed' });
  assert.deepEqual(serverUpdateOutcome({ ...base, code: 1, installedAfter: '1.1.0', written: { error: 'The bundle is refused: bad-signature.' } }), { ok: false, reason: 'failed', message: 'The bundle is refused: bad-signature.' });
});

test('serverUpdateOutcome: an updater from before --out — the version installed afterwards decides, not the exit code', () => {
  // 1.1.0's updater aborted after a successful update (local-http.js): a non-zero code, the new version in place.
  assert.deepEqual(serverUpdateOutcome({ written: null, code: 3, installedAfter: '1.1.1', from: '1.1.0', to: '1.1.1' }), { ok: true, from: '1.1.0', to: '1.1.1', backup: null });
  assert.deepEqual(serverUpdateOutcome({ written: null, code: 1223, installedAfter: '1.1.0', from: '1.1.0', to: '1.1.1' }), { ok: false, reason: 'cancelled' });
  assert.deepEqual(serverUpdateOutcome({ written: null, code: 0, installedAfter: '1.1.0', from: '1.1.0', to: '1.1.1' }), { ok: false, reason: 'failed' });
});

test('lastLogLine: what the updater was doing when it stopped', () => {
  const file = path.join(os.tmpdir(), `space-lab-update-log-${Date.now()}.log`);
  try {
    fs.writeFileSync(file, 'installed 1.1.1 beside 1.1.0\r\nbacked up: x\r\nswitched to 1.1.1; starting\r\n');
    assert.equal(lastLogLine(file), 'switched to 1.1.1; starting');
  } finally {
    fs.rmSync(file, { force: true });
  }
  assert.equal(lastLogLine(file), '');
});

test('update.js writes its outcome to --out — an error as { error }, a status as the state', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-update-cli-'));
  try {
    const script = path.join(__dirname, '..', 'server', 'update.js');
    const failed = path.join(dir, 'failed.json');
    const run = spawnSync(process.execPath, [script, 'apply', `--out=${failed}`], { encoding: 'utf8', windowsHide: true });
    assert.equal(run.status, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(failed, 'utf8')), { error: 'Missing --bundle=<folder>.' });

    const status = path.join(dir, 'status.json');
    const root = path.join(dir, 'root');
    const shown = spawnSync(process.execPath, [script, 'status', `--install-root=${root}`, `--out=${status}`], { encoding: 'utf8', windowsHide: true });
    assert.equal(shown.status, 0);
    const state = JSON.parse(fs.readFileSync(status, 'utf8'));
    assert.ok(state && typeof state === 'object' && Array.isArray(state.history), JSON.stringify(state));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
