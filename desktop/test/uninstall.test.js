'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { writeManifest } = require('../server/bundle');
const { installVersion, layout, switchTo } = require('../server/versions');
const { uninstall } = require('../server/uninstall');
const { paths } = require('../server/config');

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'space-uninstall-'));
const KEY = crypto.generateKeyPairSync('ed25519');
const KEYS = { 'test-1': KEY.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };

async function installed() {
  const bundle = scratch();
  fs.mkdirSync(path.join(bundle, 'server'), { recursive: true });
  fs.writeFileSync(path.join(bundle, 'server', 'main.js'), '//');
  await writeManifest(bundle, { version: '1.0.0', kid: 'test-1', privateKeyPem: KEY.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const root = path.join(scratch(), 'Server');
  await installVersion(bundle, root, { keys: KEYS });
  switchTo(root, '1.0.0', 'first install');
  const dataDir = scratch();
  for (const [name, text] of Object.entries({ 'server.json': '{}', 'db/collection-1.wt': 'data', 'uploads/result-images/a.png': 'png', 'backups/space-lab-x.slbackup': 'b', 'secrets/secrets.json': '{}', 'license.slic': 'l' })) {
    fs.mkdirSync(path.dirname(path.join(dataDir, name)), { recursive: true });
    fs.writeFileSync(path.join(dataDir, name), text);
  }
  return { root, dataDir };
}

test('removing the server takes the program and the service, and keeps every file of the laboratory', async () => {
  const { root, dataDir } = await installed();
  const before = fs.readdirSync(dataDir, { recursive: true }).sort();
  /** @type {string[][]} */
  const ran = [];
  let stopped = false;
  const result = await uninstall({
    argv: [`--install-root=${root}`, `--data-dir=${dataDir}`, '--no-backup'],
    log: () => undefined,
    exec: (file, args) => {
      ran.push([path.basename(file), ...args]);
      return { status: 0, stdout: '' };
    },
    controller: { start: async () => undefined, stop: async () => void (stopped = true) },
  });
  assert.equal(stopped, true, 'the service was stopped first');
  assert.deepEqual(ran[0], ['sc.exe', 'delete', 'SpaceLabServer'], 'then unregistered (no WinSW here, so through sc.exe)');
  assert.deepEqual(ran[1], ['netsh', 'advfirewall', 'firewall', 'delete', 'rule', 'name=Space Lab Server (LAN)']);
  assert.equal(result.removal, 'done');
  assert.equal(fs.existsSync(root), false, 'the program folder is gone');
  const after = fs.readdirSync(dataDir, { recursive: true }).filter((name) => name !== 'status.json').sort();
  assert.deepEqual(after, before, 'not one file of the data folder was removed or added — status.json aside');
  for (const name of before) {
    const full = path.join(dataDir, name);
    if (fs.statSync(full).isFile()) assert.ok(fs.readFileSync(full).length > 0, `${name} kept whole`);
  }
  assert.equal(JSON.parse(fs.readFileSync(paths(dataDir).status, 'utf8')).state, 'uninstalled');
});

test('nothing is removed when the last backup cannot be made', async () => {
  const { root, dataDir } = await installed();
  await assert.rejects(
    uninstall({ argv: [`--install-root=${root}`, `--data-dir=${dataDir}`, '--no-service'], log: () => undefined, exec: () => ({ status: 0 }) }),
    /last backup failed, so nothing was removed/,
  );
  assert.equal(fs.existsSync(layout(root).current), true);
});

test('there is nothing to remove where nothing was installed', async () => {
  await assert.rejects(uninstall({ argv: [`--install-root=${scratch()}`, `--data-dir=${scratch()}`, '--no-backup', '--no-service'], log: () => undefined, exec: () => ({ status: 0 }) }), /No laboratory server is installed/);
});

test('the deferred deletion handles a path with spaces, and goes through a junction without following it', { skip: process.platform !== 'win32' && 'cmd.exe' }, () => {
  const { spawnSync } = require('node:child_process');
  const { removalCommand } = require('../server/uninstall');
  const base = scratch();
  const keep = path.join(base, 'elsewhere');
  fs.mkdirSync(keep);
  fs.writeFileSync(path.join(keep, 'must-survive.txt'), 'x');
  const root = path.join(base, 'Program Files', 'SpaceLab', 'Server');
  fs.mkdirSync(path.join(root, 'versions', '1.0.0'), { recursive: true });
  fs.writeFileSync(path.join(root, 'versions', '1.0.0', 'file.txt'), 'x');
  fs.symlinkSync(keep, path.join(root, 'current'), 'junction');
  const result = spawnSync('cmd.exe', removalCommand(root, 0), { windowsVerbatimArguments: true, windowsHide: true });
  assert.equal(result.status, 0, String(result.stderr));
  assert.equal(fs.existsSync(root), false, 'the program folder is gone');
  assert.equal(fs.existsSync(path.join(keep, 'must-survive.txt')), true, 'what a junction pointed at is untouched');
});
