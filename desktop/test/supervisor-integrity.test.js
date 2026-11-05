'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const { DEFAULTS, apiEntry, paths } = require('../server/config');
const { Supervisor } = require('../server/supervisor');
const { EXIT_CODE, MARK } = require('../server/integrity');

// The supervisor and damaged program files: found by its start check, or by the
// API refusing a file as it loads. Either way it says so in status.json and
// does not start the same files again (integrity.js).

/** Every folder a test made, removed when the file is done. */
const folders = /** @type {string[]} */ ([]);
after(() => {
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true });
});

/** @param {string} apiSource @param {any} verify */
function supervisor(apiSource, verify) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-supervisor-integrity-'));
  folders.push(base);
  const serverRoot = path.join(base, 'api');
  fs.mkdirSync(path.dirname(apiEntry(serverRoot)), { recursive: true });
  fs.writeFileSync(apiEntry(serverRoot), apiSource);
  const dataDir = path.join(base, 'data');
  fs.mkdirSync(paths(dataDir).logs, { recursive: true });
  const config = { ...DEFAULTS, mongod: { ...DEFAULTS.mongod, managed: false }, api: { ...DEFAULTS.api, port: 47000 + Math.floor(Math.random() * 1000) }, serverRoot, node: process.execPath };
  const made = new Supervisor({ dataDir, config: /** @type {any} */ (config), driver: {}, verify });
  const status = () => JSON.parse(fs.readFileSync(paths(dataDir).status, 'utf8'));
  return { made, status, dataDir };
}

test('a start check that fails: the API is not started, now or later, and the status says why', async () => {
  let checks = 0;
  const { made, status, dataDir } = supervisor("require('node:fs').writeFileSync(process.argv[1] + '.ran', '');\n", async () => {
    checks++;
    return { ok: false, reason: 'changed-file', file: 'api/dist/apps/lab/apps/lab/src/main.js' };
  });
  await made.startApi();
  await made.startApi();
  assert.equal(made.api, null);
  assert.equal(checks, 1);
  assert.equal(fs.existsSync(`${apiEntry(made.config.serverRoot)}.ran`), false);
  const said = status();
  assert.equal(said.state, 'damaged');
  assert.deepEqual({ reason: said.damaged.reason, file: said.damaged.file }, { reason: 'changed-file', file: 'api/dist/apps/lab/apps/lab/src/main.js' });
  assert.match(fs.readFileSync(path.join(paths(dataDir).logs, 'server.log'), 'utf8'), /program files: changed-file .* not started until the installation is repaired/);
});

test('an API that refuses a file as it loads: damaged, with the file, and not restarted', async () => {
  const refusal = `process.stderr.write('refused\\n${MARK} ' + JSON.stringify({ reason: 'changed-file', file: 'api/node_modules/@nestjs/core/index.js' }) + '\\n'); process.exit(${EXIT_CODE});\n`;
  const { made, status } = supervisor(refusal, async () => ({ ok: true, checked: 1, ms: 1 }));
  await made.startApi();
  await new Promise((resolve) => {
    const wait = setInterval(() => {
      if (made.damaged) {
        clearInterval(wait);
        resolve(undefined);
      }
    }, 50);
  });
  assert.deepEqual({ reason: made.damaged?.reason, file: made.damaged?.file }, { reason: 'changed-file', file: 'api/node_modules/@nestjs/core/index.js' });
  assert.equal(made.api, null);
  assert.equal(status().state, 'damaged');
});

test('from a repository there is nothing to check', () => {
  const { made } = supervisor('', undefined);
  assert.equal(made.version, null);
  assert.equal(made.verify, null);
});
