'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { COPY_PUSHED, NO_COPY, cloudAddress, copyApiEnv, copyProblems, enablePreImages, isCopy } = require('../server/copy');
const { DEFAULTS, loadServerConfig, validateServerConfig } = require('../server/config');
const { setup } = require('../server/setup');

const LAB = '6b105cf65ade3de3bc84399c';
const copy = { cloud: 'https://lab.spacea.dev/api', tenantId: LAB, code: 'alandalus', name: 'معمل الأندلس' };

test('a branch copy reads its cloud over HTTPS, or plain HTTP on this PC only', () => {
  assert.equal(cloudAddress('https://lab.spacea.dev/api/'), 'https://lab.spacea.dev/api');
  assert.equal(cloudAddress('http://127.0.0.1:5010'), 'http://127.0.0.1:5010');
  assert.equal(cloudAddress('http://lab.spacea.dev/api'), null);
  assert.equal(cloudAddress('https://user:pass@lab.spacea.dev/api'), null);
  assert.equal(cloudAddress('https://lab.spacea.dev/api?x=1'), null);
  assert.equal(cloudAddress('not a url'), null);
  assert.equal(cloudAddress(''), null);
});

test('the copy section: empty is no copy; a copy names its laboratory exactly', () => {
  assert.deepEqual(copyProblems(NO_COPY), []);
  assert.deepEqual(copyProblems(copy), []);
  assert.equal(isCopy({ copy: NO_COPY }), false);
  assert.equal(isCopy({ copy }), true);
  assert.equal(copyProblems({ ...copy, cloud: 'http://lab.spacea.dev' }).length, 1);
  assert.equal(copyProblems({ ...copy, tenantId: 'x' }).length, 1);
  assert.equal(copyProblems({ ...copy, code: 'Has Spaces' }).length, 1);
});

test('the API is told which laboratory it copies, and from where — and nothing on any other server', () => {
  assert.deepEqual(copyApiEnv({ copy }), { COPY_CLOUD_URL: copy.cloud, COPY_TENANT_ID: LAB, COPY_TENANT_CODE: 'alandalus', COPY_TENANT_NAME: 'معمل الأندلس' });
  assert.deepEqual(copyApiEnv({ copy: NO_COPY }), {});
  assert.deepEqual(copyApiEnv({}), {});
});

test('a copy may serve the branch’s other PCs through its gateway (step 3)', () => {
  const config = { ...DEFAULTS, serverRoot: 'x', node: 'y', mongod: { ...DEFAULTS.mongod, binary: 'z' }, copy, gateway: { ...DEFAULTS.gateway, enabled: true, labRoot: 'x' } };
  assert.deepEqual(validateServerConfig(config, { exists: () => true }), []);
});

test('a configuration from before copies reads as no copy', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-copy-config-'));
  try {
    const { copy: _ignored, ...older } = { ...DEFAULTS, serverRoot: 'x', node: 'y' };
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify(older));
    const loaded = loadServerConfig(dir);
    assert.deepEqual(loaded.copy, NO_COPY);
    assert.equal(isCopy(loaded), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('setup --copy-of refuses a cloud over plain HTTP, the network, and a PC with a laboratory of its own', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-copy-setup-'));
  const base = [`--data-dir=${dir}`, '--server-root=x', '--mongod=y', `--tenant-id=${LAB}`, '--code=alandalus', '--name-ar=أ', '--name-en=A'];
  try {
    await assert.rejects(setup(['--copy-of=http://lab.spacea.dev/api', ...base], () => {}), /HTTPS/);
    await assert.rejects(setup(['--copy-of=https://lab.spacea.dev/api', '--lan', ...base], () => {}), /network/);
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ ...DEFAULTS, serverRoot: 'x', node: 'y' }));
    await assert.rejects(setup(['--copy-of=https://lab.spacea.dev/api', ...base], () => {}), /of its own/);
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ ...DEFAULTS, serverRoot: 'x', node: 'y', copy: { ...copy, tenantId: '0'.repeat(24), code: 'other' } }));
    await assert.rejects(setup(['--copy-of=https://lab.spacea.dev/api', ...base], () => {}), /already a branch copy of other/);
    // And a copy is never turned into a laboratory server of its own.
    process.env.OFFLINE_OWNER_PASSWORD = 'owner-password';
    process.env.OFFLINE_BACKUP_PASSPHRASE = 'a long recovery passphrase';
    await assert.rejects(setup([...base, '--username=owner'], () => {}), /branch copy of other/);
  } finally {
    delete process.env.OFFLINE_OWNER_PASSWORD;
    delete process.env.OFFLINE_BACKUP_PASSPHRASE;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pre-images are turned on for every collection the copy sends, a missing one made with them', async () => {
  /** @type {string[]} */
  const said = [];
  const client = {
    db: () => ({
      command: async (command) => {
        said.push(`collMod ${command.collMod}`);
        if (command.collMod === 'expenses') throw Object.assign(new Error('ns does not exist'), { code: 26 });
        if (command.collMod === 'doctors') throw Object.assign(new Error('not authorized'), { code: 13 });
      },
      createCollection: async (name) => said.push(`create ${name}`),
    }),
  };
  const failed = await enablePreImages(client, 'spacelab');
  assert.equal(said.filter((line) => line.startsWith('collMod')).length, COPY_PUSHED.length);
  assert.ok(said.includes('create expenses'));
  assert.deepEqual(failed, ['doctors: not authorized']);
});

test('the collections a copy sends are the backend’s PUSHED (when the backend is beside this repository)', (t) => {
  const source = path.resolve(process.env.SPACE_SASS_DIR ?? path.join(__dirname, '..', '..', '..', '..', 'Back-End', 'space-sass'), 'apps', 'lab', 'src', 'copy', 'copy-format.ts');
  if (!fs.existsSync(source)) return t.skip(`no backend at ${source}`);
  const block = /export const PUSHED[^=]*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(fs.readFileSync(source, 'utf8'));
  assert.ok(block, 'PUSHED not found in copy-format.ts');
  const names = [...block[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  assert.deepEqual([...COPY_PUSHED].sort(), names.sort());
});
