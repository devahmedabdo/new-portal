'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { after, test } = require('node:test');

const { writeManifest } = require('../server/bundle');
const { verifyInstalled, readRefusal, EXIT_CODE } = require('../server/integrity');
const { compileBundle } = require('../tools/bytecode');
const { decode } = require('../tools/decode-stack');

// A small bundle laid out like the real one, compiled by the real step and
// signed: what runs, what the start check sees, what the load guard refuses.

const KEY = crypto.generateKeyPairSync('ed25519');
const PEM = KEY.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const SEAL = { signed: true, kid: 'test-1', key: KEY.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
const SERVER = path.join(__dirname, '..', 'server');

/** @param {string} root @param {Record<string, string>} files */
function lay(root, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
}

const SOURCES = {
  'server/cli.js': [
    "'use strict';",
    "const path = require('node:path');",
    "const { Worker } = require('node:worker_threads');",
    "const { answer } = require('./lib');",
    "const pkg = require(path.join(__dirname, '..', 'api', 'node_modules', 'pkg'));",
    "const esm = require(path.join(__dirname, '..', 'api', 'node_modules', 'esm'));",
    // How libraries tell a class from a function by its text: NestJS (middleware), @nestjs/mongoose (@Prop types).
    'class Plain {}',
    'let Decorated = class Decorated { use() {} };',
    "const nestSays = (m) => m.toString().substring(0, 5) === 'class';",
    'const mongooseSays = (m) => /^class\\s/.test(Function.prototype.toString.call(m));',
    'async function main() {',
    "  const worker = await new Promise((resolve) => {",
    "    const w = new Worker(path.join(__dirname, 'worker.js'), { workerData: 21 });",
    "    let got = null;",
    "    w.on('message', (m) => (got = m));",
    "    w.on('error', (e) => resolve({ error: e.message }));",
    "    w.on('exit', (code) => resolve({ got, code }));",
    '  });',
    "  const classes = [nestSays(Plain), mongooseSays(Plain), nestSays(Decorated), mongooseSays(Decorated), nestSays(main), mongooseSays(main)];",
    "  console.log(JSON.stringify({ main: require.main === module, file: path.basename(__filename), answer, pkg: pkg.name, esm: esm.value, worker, classes, source: String(main).length }));",
    '}',
    'if (require.main === module) void main();',
  ].join('\n'),
  'server/lib.js': "'use strict';\nclass Answer { #n = 42; get n() { return this.#n; } }\nmodule.exports = { answer: new Answer().n };\n",
  'server/worker.js': "'use strict';\nconst { parentPort, workerData } = require('node:worker_threads');\nconst path = require('node:path');\nrequire(path.join(__dirname, '..', 'api', 'node_modules', 'other'));\nparentPort.postMessage(workerData * 2);\n",
  'server/boom.js': "'use strict';\n\nfunction explode() {\n  throw new Error('boom');\n}\n\nexplode();\n",
  // The function lives in a module that has finished loading, as a service's handlers do.
  'server/rarely.js': "'use strict';\nfunction rarely(a, b) { const list = []; for (let i = 0; i < a; i++) list.push(i * b); return list.reduce((x, y) => x + y, 0); }\nmodule.exports = { rarely };\n",
  'server/idle.js': [
    "'use strict';",
    "const { rarely } = require('./rarely');",
    'const first = rarely(10, 2);',
    'for (let i = 0; i < 30; i++) { const junk = []; for (let j = 0; j < 2e5; j++) junk.push({ j }); global.gc(); }',
    'console.log(JSON.stringify({ first, after: rarely(10, 2) }));',
  ].join('\n'),
  'api/dist/app.js': "'use strict';\nexports.app = 'lab';\n//# sourceMappingURL=app.js.map\n",
  'api/dist/app.js.map': '{"version":3,"file":"app.js","sources":["app.ts"],"names":[],"mappings":"AAAA;AACA"}',
  'api/node_modules/pkg/index.js': "exports.name = 'pkg';\n",
  'api/node_modules/other/index.js': "exports.name = 'other';\n",
  // An ES module package, as mdb-reader is: its entry imports a file of its own.
  'api/node_modules/esm/package.json': '{ "name": "esm", "type": "module" }',
  'api/node_modules/esm/index.js': "import { inner } from './lib/inner.js';\nexport const value = inner * 2;\n",
  'api/node_modules/esm/lib/inner.js': 'export const inner = 21;\n',
  'lab/index.html': '<!doctype html>',
};

/** Every folder a test made, removed when the file is done. */
const made = /** @type {string[]} */ ([]);
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/** A compiled, signed bundle in a new folder, and its symbols beside it. */
async function bundle({ seal = SEAL, sign = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-bytecode-test-'));
  made.push(base);
  const root = path.join(base, 'bundle');
  lay(root, SOURCES);
  for (const name of ['bytecode-runtime.js', 'integrity.js']) fs.copyFileSync(path.join(SERVER, name), path.join(root, 'server', name));
  const symbols = path.join(base, 'bundle-symbols');
  await compileBundle(root, { symbols, seal, node: process.execPath });
  await writeManifest(root, { version: '1.0.0', ...(sign ? { kid: 'test-1', privateKeyPem: PEM } : {}) });
  return { base, root, symbols };
}

/** @param {string} root @param {string} script */
const runIn = (root, script) => spawnSync(process.execPath, [path.join(root, 'server', script)], { encoding: 'utf8', timeout: 30_000 });

test('compiled code runs as the module it replaces: require.main, __filename, workers, private fields', async () => {
  const { root, symbols } = await bundle();
  const run = runIn(root, 'cli.js');
  assert.equal(run.status, 0, run.stderr);
  const said = JSON.parse(run.stdout);
  // A class still reads as one — NestJS calls a middleware without `new` otherwise — and a function does not.
  assert.deepEqual(said, { main: true, file: 'cli.js', answer: 42, pkg: 'pkg', esm: 42, worker: { got: 42, code: 0 }, classes: [true, true, true, true, false, false], source: said.source });

  // The source is gone: from the stub (which says only where `class` stands), from the bytecode, from the function's own text.
  assert.match(fs.readFileSync(path.join(root, 'server', 'cli.js'), 'utf8'), /^'use strict';\nrequire\("\.\/bytecode-runtime\.js"\)\.run\(module, require, __filename, __dirname, \[\d+,\d+\]\);\n$/);
  assert.match(fs.readFileSync(path.join(root, 'server', 'lib.js'), 'utf8'), /^'use strict';\nrequire\("\.\/bytecode-runtime\.js"\)\.run\(module, require, __filename, __dirname, \[\d+\]\);\n$/);
  assert.match(fs.readFileSync(path.join(root, 'server', 'boom.js'), 'utf8'), /__dirname\);\n$/, 'no class, nothing carried');
  assert.ok(!fs.readFileSync(path.join(root, 'server', 'cli.jsc')).includes('const pkg = require'));
  assert.ok(!/\bfunction main\b/.test(fs.readFileSync(path.join(root, 'server', 'cli.jsc'), 'latin1')));
  // Other people's code stays as it was; the runtime stays plain (it runs the rest).
  assert.equal(fs.readFileSync(path.join(root, 'api', 'node_modules', 'pkg', 'index.js'), 'utf8'), "exports.name = 'pkg';\n");
  assert.ok(fs.readFileSync(path.join(root, 'server', 'bytecode-runtime.js'), 'utf8').includes('function run('));
  assert.ok(!fs.existsSync(path.join(root, 'server', 'bytecode-runtime.jsc')));

  // No map stays in the bundle; they are all beside it.
  assert.ok(!fs.existsSync(path.join(root, 'api', 'dist', 'app.js.map')));
  assert.ok(!fs.existsSync(path.join(root, 'server', 'cli.jsc.map')));
  assert.ok(fs.existsSync(path.join(symbols, 'server', 'cli.jsc.map')));
  assert.ok(fs.existsSync(path.join(symbols, 'api', 'dist', 'app.jsc.map')));
  // The seal is inside the bytecode, not in a file someone could edit.
  assert.ok(!fs.readFileSync(path.join(root, 'server', 'integrity.js'), 'utf8').includes('signed'));
});

test('compiled code survives V8 dropping the bytecode of idle functions — a server runs for weeks', async () => {
  // --stress-flush-code makes V8 drop it at every collection rather than after
  // hours. Without --no-flush-bytecode in the runtime, the second call is
  // recompiled from the blank placeholder and throws a SyntaxError.
  const { root } = await bundle();
  const run = spawnSync(process.execPath, ['--expose-gc', '--stress-flush-code', path.join(root, 'server', 'idle.js')], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { first: 90, after: 90 });
});

test('the start check: every file of our own, the signature, and nothing added', async () => {
  const { root } = await bundle();
  const good = await verifyInstalled(root, { seal: SEAL });
  assert.equal(good.ok, true);
  assert.equal(/** @type {any} */ (good).checked, 17); // 8 stubs + 8 .jsc + the runtime (node_modules and lab: not at start)

  fs.appendFileSync(path.join(root, 'server', 'lib.js'), '\n');
  assert.deepEqual(await verifyInstalled(root, { seal: SEAL }), { ok: false, reason: 'changed-file', file: 'server/lib.js' });
});

test('the start check refuses an added file, a missing one, a manifest re-signed by another key', async () => {
  const added = await bundle();
  fs.writeFileSync(path.join(added.root, 'server', 'patch.js'), 'module.exports = 1;\n');
  assert.deepEqual(await verifyInstalled(added.root, { seal: SEAL }), { ok: false, reason: 'extra-file', file: 'server/patch.js' });

  const missing = await bundle();
  fs.rmSync(path.join(missing.root, 'server', 'boom.jsc'));
  assert.deepEqual(await verifyInstalled(missing.root, { seal: SEAL }), { ok: false, reason: 'missing-file', file: 'server/boom.jsc' });

  // Someone edits a file and writes a manifest that agrees, signed with a key of their own.
  const resigned = await bundle();
  fs.writeFileSync(path.join(resigned.root, 'server', 'lib.js'), 'module.exports = { answer: 7 };\n');
  const theirs = crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  await writeManifest(resigned.root, { version: '1.0.0', kid: 'test-1', privateKeyPem: theirs });
  assert.deepEqual(await verifyInstalled(resigned.root, { seal: SEAL }), { ok: false, reason: 'bad-signature', file: null });
  const run = runIn(resigned.root, 'cli.js');
  assert.equal(run.status, EXIT_CODE);
  assert.deepEqual(readRefusal(run.stderr), { reason: 'bad-signature', file: null });

  // And with no signature at all.
  fs.rmSync(path.join(resigned.root, 'manifest.sig'));
  assert.equal(/** @type {any} */ (await verifyInstalled(resigned.root, { seal: SEAL })).reason, 'unsigned');
});

test('the load guard refuses a changed package at the moment it would load — in a worker too', async () => {
  const { root } = await bundle();
  // Not seen at start: other people's code is checked as it loads.
  fs.writeFileSync(path.join(root, 'api', 'node_modules', 'pkg', 'index.js'), "exports.name = 'patched';\n");
  assert.equal((await verifyInstalled(root, { seal: SEAL })).ok, true);
  const run = runIn(root, 'cli.js');
  assert.equal(run.status, EXIT_CODE, run.stdout);
  assert.deepEqual(readRefusal(run.stderr), { reason: 'changed-file', file: 'api/node_modules/pkg/index.js' });
  assert.match(run.stderr, /will not run them/);
  assert.equal(run.stdout, '');

  // A file an ES module imports loads through the ES loader, not require: refused all the same.
  const esm = await bundle();
  fs.writeFileSync(path.join(esm.root, 'api', 'node_modules', 'esm', 'lib', 'inner.js'), 'export const inner = 7;\n');
  const imported = runIn(esm.root, 'cli.js');
  assert.equal(imported.status, EXIT_CODE, imported.stdout);
  assert.deepEqual(readRefusal(imported.stderr), { reason: 'changed-file', file: 'api/node_modules/esm/lib/inner.js' });

  // Only the worker loads `other`: the worker is refused, the process goes on.
  const second = await bundle();
  fs.writeFileSync(path.join(second.root, 'api', 'node_modules', 'other', 'index.js'), "exports.name = 'patched';\n");
  const worker = runIn(second.root, 'cli.js');
  assert.equal(worker.status, 0, worker.stderr);
  assert.deepEqual(JSON.parse(worker.stdout).worker, { got: null, code: EXIT_CODE });
  assert.deepEqual(readRefusal(worker.stderr), { reason: 'changed-file', file: 'api/node_modules/other/index.js' });
});

test('the load guard refuses a file the manifest does not list, and code from outside the bundle', async () => {
  const { root, base } = await bundle();
  // Nothing listed is changed: a package.json (which Node reads to resolve, not
  // to run) points the package at a file dropped in beside it.
  lay(root, { 'api/node_modules/pkg/package.json': '{ "main": "extra.js" }', 'api/node_modules/pkg/extra.js': "exports.name = 'extra';\n" });
  const added = runIn(root, 'cli.js');
  assert.equal(added.status, EXIT_CODE, added.stdout);
  assert.deepEqual(readRefusal(added.stderr), { reason: 'extra-file', file: 'api/node_modules/pkg/extra.js' });

  const outside = path.join(base, 'outside.js');
  fs.writeFileSync(outside, "process.stdout.write('ran');\n");
  const second = await bundle();
  const preloaded = spawnSync(process.execPath, ['--require', outside, path.join(second.root, 'server', 'cli.js')], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(preloaded.status, EXIT_CODE);
  assert.equal(readRefusal(preloaded.stderr)?.reason, 'outside-bundle');
});

test('an unsigned (developer) bundle still catches damage', async () => {
  const { root } = await bundle({ seal: { signed: false }, sign: false });
  assert.equal(runIn(root, 'cli.js').status, 0);
  fs.appendFileSync(path.join(root, 'server', 'lib.jsc'), Buffer.from([0]));
  const run = runIn(root, 'cli.js');
  assert.equal(run.status, EXIT_CODE);
  assert.deepEqual(readRefusal(run.stderr), { reason: 'changed-file', file: 'server/lib.jsc' });
});

test('a stack trace from the bytecode decodes back to the line, with the symbols beside the bundle', async () => {
  const { root, symbols } = await bundle();
  const run = runIn(root, 'boom.js');
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /boom\.jsc:1:\d+/);
  // As a laboratory would send it: another folder, another drive.
  const sent = run.stderr.replaceAll(root, 'C:\\Program Files\\SpaceLab\\Server\\versions\\1.0.0');
  const decoded = decode(sent, symbols);
  assert.match(decoded, /boom\.jsc:1:\d+ \[[^\]]*boom\.js:4:\d+\]/, decoded);
});

test('bytecode another Node made is refused with a reason, not run', async () => {
  const { root } = await bundle({ seal: { signed: false }, sign: false });
  const file = path.join(root, 'server', 'lib.jsc');
  const bytes = fs.readFileSync(file);
  bytes.writeUInt32LE((bytes.readUInt32LE(4) ^ 0xffffffff) >>> 0, 4); // the V8 version hash
  fs.writeFileSync(file, bytes);
  const { load } = require('../server/bytecode-runtime');
  assert.throws(() => load(file), /compiled for another Node\.js/);
});
