'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { BRANCH_PUSHED, NO_BRANCH, branchApiEnv, branchProblems, isBranch, preImageNames } = require('../server/branch');
const { COPY_PUSHED } = require('../server/copy');
const { DEFAULTS, loadServerConfig, validateServerConfig } = require('../server/config');
const { setup } = require('../server/setup');
const { Supervisor } = require('../server/supervisor');
const { branchMainApi } = require('../src/shared/platform');

/**
 * A BRANCH SERVER of an offline laboratory (D40) as this PC's side sees it:
 * its section of server.json, the API's environment, setup --branch-of's
 * refusals, its pre-images, and the one thing it never does — open a Space
 * Link of its own.
 */

const LAB = '6b105cf65ade3de3bc84399c';
const branch = { main: 'https://alnoor.link.spacea.dev/api', tenantId: LAB, code: 'alnoor', name: 'معمل النور' };

test('its main is reached through the main’s Space Link — a released app never anywhere else', () => {
  assert.equal(branchMainApi('AlNoor', { packaged: true, env: {} }), 'https://alnoor.link.spacea.dev/api');
  assert.equal(branchMainApi('alnoor', { packaged: true, env: { SPACE_LAB_BRANCH_MAIN: 'http://127.0.0.1:5010' } }), 'https://alnoor.link.spacea.dev/api');
  assert.equal(branchMainApi('alnoor', { packaged: false, env: { SPACE_LAB_BRANCH_MAIN: 'http://127.0.0.1:5010/' } }), 'http://127.0.0.1:5010');
  assert.equal(branchMainApi('not a host', { packaged: true, env: {} }), null);
});

test('the branch section: empty is no branch server; one names its laboratory and its main exactly', () => {
  assert.deepEqual(branchProblems(NO_BRANCH), []);
  assert.deepEqual(branchProblems(branch), []);
  assert.equal(isBranch({ branch: NO_BRANCH }), false);
  assert.equal(isBranch({ branch }), true);
  assert.equal(branchProblems({ ...branch, main: 'http://alnoor.link.spacea.dev/api' }).length, 1);
  assert.equal(branchProblems({ ...branch, tenantId: 'x' }).length, 1);
  assert.equal(branchProblems({ ...branch, code: 'Has Spaces' }).length, 1);
});

test('the API is told which laboratory, whose main is where — and nothing on any other server', () => {
  assert.deepEqual(branchApiEnv({ branch }), { BRANCH_MAIN_URL: branch.main, BRANCH_TENANT_ID: LAB, BRANCH_TENANT_CODE: 'alnoor', BRANCH_TENANT_NAME: 'معمل النور' });
  assert.deepEqual(branchApiEnv({ branch: NO_BRANCH }), {});
  assert.deepEqual(branchApiEnv({}), {});
});

test('a branch server serves its own PCs, keeps its backups — and is never a branch copy too', () => {
  const base = { ...DEFAULTS, serverRoot: 'x', node: 'y', mongod: { ...DEFAULTS.mongod, binary: 'z' }, branch, gateway: { ...DEFAULTS.gateway, enabled: true, labRoot: 'x' } };
  assert.deepEqual(validateServerConfig(base, { exists: () => true }), []);
  assert.equal(base.backup.enabled, true);
  const both = { ...base, copy: { cloud: 'https://lab.spacea.dev/api', tenantId: LAB, code: 'alnoor', name: 'x' } };
  assert.ok(validateServerConfig(both, { exists: () => true }).some((problem) => /never both/.test(problem)));
});

test('a configuration from before branch servers reads as none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-branch-config-'));
  try {
    const { branch: _ignored, ...older } = { ...DEFAULTS, serverRoot: 'x', node: 'y' };
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify(older));
    const loaded = loadServerConfig(dir);
    assert.deepEqual(loaded.branch, NO_BRANCH);
    assert.equal(isBranch(loaded), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('setup --branch-of refuses a main over plain HTTP, no passphrase, a copy too, and a PC with another server', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-branch-setup-'));
  const base = [`--data-dir=${dir}`, '--server-root=x', '--mongod=y', `--tenant-id=${LAB}`, '--code=alnoor', '--name-ar=أ', '--name-en=A'];
  const main = '--branch-of=https://alnoor.link.spacea.dev/api';
  try {
    await assert.rejects(setup(['--branch-of=http://alnoor.link.spacea.dev/api', ...base], () => {}), /HTTPS/);
    await assert.rejects(setup([main, '--copy-of=https://lab.spacea.dev/api', ...base], () => {}), /never both/);
    await assert.rejects(setup([main, '--existing', ...base], () => {}), /leave --branch-of out/);
    // No owner is asked — but the passphrase that opens its backups is.
    await assert.rejects(setup([main, ...base], () => {}), /OFFLINE_BACKUP_PASSPHRASE/);
    process.env.OFFLINE_BACKUP_PASSPHRASE = 'a long recovery passphrase';
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ ...DEFAULTS, serverRoot: 'x', node: 'y' }));
    await assert.rejects(setup([main, ...base], () => {}), /of its own/);
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ ...DEFAULTS, serverRoot: 'x', node: 'y', copy: { cloud: 'https://lab.spacea.dev/api', tenantId: LAB, code: 'alnoor', name: 'x' } }));
    await assert.rejects(setup([main, ...base], () => {}), /branch copy of alnoor/);
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ ...DEFAULTS, serverRoot: 'x', node: 'y', branch: { ...branch, tenantId: '0'.repeat(24), code: 'other' } }));
    await assert.rejects(setup([main, ...base], () => {}), /already a branch server of other/);
    // And a branch server is never turned into a laboratory server of its own, nor into a copy.
    process.env.OFFLINE_OWNER_PASSWORD = 'owner-password';
    await assert.rejects(setup([...base, '--username=owner'], () => {}), /branch server of other/);
    await assert.rejects(setup(['--copy-of=https://lab.spacea.dev/api', ...base], () => {}), /branch server of other/);
  } finally {
    delete process.env.OFFLINE_OWNER_PASSWORD;
    delete process.env.OFFLINE_BACKUP_PASSPHRASE;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('its pre-images: the day’s work and the days closed at a start; only names this product makes after', () => {
  assert.deepEqual([...BRANCH_PUSHED], [...COPY_PUSHED, 'daily_closings']);
  assert.deepEqual(preImageNames(['patients', 'tests', 'tests', '$cmd', 'system.views', 42, 'Bad']), ['patients', 'tests']);
  assert.deepEqual(preImageNames(undefined), []);
});

test('a branch server never opens a Space Link of its own: its tunnel would take its main’s place', () => {
  const reason = (/** @type {any} */ self) => Supervisor.prototype.linkOffReason.call(self);
  const licensed = { state: 'valid', license: { edition: 'offline-host', features: 'all' } };
  const config = { ...DEFAULTS, link: { enabled: true }, gateway: { ...DEFAULTS.gateway, labRoot: __dirname } };
  assert.equal(reason({ config: { ...config, branch }, license: licensed, damaged: null, migration: null }), 'branch');
  // Nor a server holding a branch licence, whatever its configuration says.
  assert.equal(reason({ config, license: { ...licensed, license: { ...licensed.license, edition: 'offline-branch' } }, damaged: null, migration: null }), 'branch');
  // The main itself does, as before.
  assert.notEqual(reason({ config, license: licensed, damaged: null, migration: null, linkLabRoot: () => __dirname }), 'branch');
});

test('the collections a branch server sends are the backend’s BRANCH_PUSHED (when the backend is beside this repository)', (t) => {
  const source = path.resolve(process.env.SPACE_SASS_DIR ?? path.join(__dirname, '..', '..', '..', '..', 'Back-End', 'space-sass'), 'apps', 'lab', 'src', 'copy', 'copy-format.ts');
  if (!fs.existsSync(source)) return t.skip(`no backend at ${source}`);
  const text = fs.readFileSync(source, 'utf8');
  const block = /export const BRANCH_PUSHED[^=]*=\s*new Set\(\[\.\.\.PUSHED,([\s\S]*?)\]\)/.exec(text);
  assert.ok(block, 'BRANCH_PUSHED not found in copy-format.ts, or no longer PUSHED and more');
  const extra = [...block[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  assert.deepEqual(BRANCH_PUSHED.slice(COPY_PUSHED.length), extra);
});
