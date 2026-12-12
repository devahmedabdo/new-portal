'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { DEFAULTS, apiEntry, loadServerConfig, paths, writeServerConfig } = require('../server/config');
const { admin, serveNetwork } = require('../server/admin');

/**
 * A server installed for ONE PC, laid out as install.js lays it: `<root>\current\{server,lab,api}`,
 * server.json naming them through `current`, and the status the supervisor writes.
 */
function installedForOnePc(/** @type {{ edition?: string, state?: string } | null} */ license) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-lan-'));
  const current = path.join(base, 'root', 'current');
  const dataDir = path.join(base, 'data');
  const touch = (file, text = '') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  touch(apiEntry(path.join(current, 'api')));
  touch(path.join(current, 'node', 'node.exe'));
  touch(path.join(current, 'mongodb', 'bin', 'mongod.exe'));
  touch(path.join(current, 'lab', 'index.html'), '<!doctype html><app-root></app-root>');
  fs.mkdirSync(path.join(current, 'server'), { recursive: true });
  writeServerConfig(dataDir, {
    ...DEFAULTS,
    serverRoot: path.join(current, 'api'),
    node: path.join(current, 'node', 'node.exe'),
    programDir: path.join(current, 'server'),
    mongod: { ...DEFAULTS.mongod, binary: path.join(current, 'mongodb', 'bin', 'mongod.exe') },
  });
  if (license) touch(paths(dataDir).status, JSON.stringify({ version: '1.1.3', state: 'running', license, gateway: { enabled: false } }));
  return { base, dataDir, current };
}

const quietly = ['--no-firewall', '--no-service'];

test('a branch server (D40, `offline-branch`) serves the PCs of its place as a host does', async () => {
  const { base, dataDir } = installedForOnePc({ edition: 'offline-branch', state: 'valid' });
  try {
    const result = await admin(['lan', `--data-dir=${dataDir}`, ...quietly]);
    assert.deepEqual(result, { enabled: true, port: 8443, firewall: 'skipped' });
    assert.equal(loadServerConfig(dataDir).gateway.enabled, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a server installed for one PC becomes the network’s: the gateway on, serving the installed lab build through current', async () => {
  const { base, dataDir, current } = installedForOnePc({ edition: 'offline-host', state: 'valid' });
  try {
    const before = loadServerConfig(dataDir);
    const result = await admin(['lan', `--data-dir=${dataDir}`, ...quietly]);
    assert.deepEqual(result, { enabled: true, port: 8443, firewall: 'skipped' });
    const after = loadServerConfig(dataDir);
    assert.equal(after.gateway.enabled, true);
    assert.equal(after.gateway.port, 8443);
    assert.equal(after.gateway.labRoot, path.join(current, 'lab'), 'through current, so an update moves it along');
    // Nothing but the gateway changed.
    assert.deepEqual({ ...after, gateway: before.gateway }, before);

    // Asked again: the configuration as it is — only the firewall rule is laid down again (skipped here).
    assert.deepEqual(await admin(['lan', `--data-dir=${dataDir}`, ...quietly]), { enabled: true, already: true, port: 8443, firewall: 'skipped' });
    assert.deepEqual(loadServerConfig(dataDir), after);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('refused, before anything changes, under a licence for one PC — or none that can be read', async () => {
  for (const license of [{ edition: 'offline-standalone', state: 'valid' }, { edition: 'offline-host', state: 'expired' }, null]) {
    const { base, dataDir } = installedForOnePc(license);
    try {
      await assert.rejects(serveNetwork({ dataDir, values: new Map(quietly.map((flag) => [flag.slice(2), 'true'])) }), (error) => error.reason === 'licence' && /licence/.test(error.message));
      assert.equal(loadServerConfig(dataDir).gateway.enabled, false, JSON.stringify(license));
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('the firewall rule lets the PORT in on private networks — never bound to a program path', () => {
  const { firewallRuleArgs, FIREWALL_RULE } = require('../server/setup');
  const { FIREWALL_RULE: removedByUninstall } = require('../server/uninstall');
  const args = firewallRuleArgs(8443);
  assert.deepEqual(args, ['advfirewall', 'firewall', 'add', 'rule', 'name=Space Lab Server (LAN)', 'dir=in', 'action=allow', 'protocol=TCP', 'localport=8443', 'profile=private']);
  // A program path through `current` is never what Windows sees running (it resolves the junction):
  // such a rule matched nothing, and every PC's connection was dropped unanswered.
  assert.ok(!args.some((arg) => arg.startsWith('program=')));
  assert.equal(FIREWALL_RULE, removedByUninstall, 'uninstall removes the rule by the same name');
});

test('the other commands still need a LAN host', async () => {
  const { base, dataDir } = installedForOnePc({ edition: 'offline-host', state: 'valid' });
  try {
    await assert.rejects(admin(['pair', `--data-dir=${dataDir}`]), /not set up as a LAN host/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a branch copy serves the branch’s other PCs with no licence at all (D37 step 3)', async () => {
  const { base, dataDir, current } = installedForOnePc(null);
  try {
    const config = loadServerConfig(dataDir);
    writeServerConfig(dataDir, { ...config, copy: { cloud: 'https://lab.spacea.dev/api', tenantId: '6b105cf65ade3de3bc84399c', code: 'alandalus', name: 'الأندلس' } });
    fs.writeFileSync(paths(dataDir).status, JSON.stringify({ version: '1.1.19', state: 'running', gateway: { enabled: false } }));
    const result = await admin(['lan', `--data-dir=${dataDir}`, ...quietly]);
    assert.deepEqual(result, { enabled: true, port: 8443, firewall: 'skipped' });
    const after = loadServerConfig(dataDir);
    assert.equal(after.gateway.enabled, true);
    assert.equal(after.gateway.labRoot, path.join(current, 'lab'));
    assert.equal(after.copy.code, 'alandalus', 'still a copy');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
