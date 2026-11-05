// @ts-check
'use strict';

const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/**
 * Compiles a server bundle's own code to V8 bytecode (ARCHITECTURE.md D26).
 * build-server-bundle.js calls it after copying everything, before the manifest:
 *
 *   await compileBundle(out, { symbols, seal })
 *
 * Which files: every .js under api\dist (the lab API), server\ (the supervisor
 * and its tools) and src\ (what the shell shares with it), except
 * server\bytecode-runtime.js, which runs the rest. Not api\node_modules — other
 * people's code, some of which reads its own source; the load guard covers it
 * instead — and not lab\, which a browser runs.
 *
 * Each x.js becomes x.jsc plus a two-line x.js that runs it as that module
 * (bytecode-runtime.js). V8 accepts a code cache only from its own version, so
 * the compiling is done by the BUNDLE'S node.exe — the runtime that will run
 * them — and every file is then loaded once more, not run, to prove it.
 *
 * The seal (integrity.js) is stamped in before compiling, so it ends up inside
 * the bytecode: `{ signed: true, kid, key }` with the public half of the key the
 * bundle is signed with, or `{ signed: false }`.
 *
 * Source maps leave the bundle for `symbols`, a folder BESIDE it that never
 * ships: x.js.map (nest build's, JS → TypeScript) is folded into x.jsc.map
 * (bytecode → TypeScript). With them, tools/decode-stack.js turns
 * `main.jsc:1:620` in a laboratory's log back into a file and a line.
 */

const DESKTOP = path.join(__dirname, '..');
const RUNTIME = 'server/bytecode-runtime.js';
const COMPILED = ['api/dist', 'server', 'src'];
const SEAL_PLACEHOLDER = '/* @seal */ null /* @seal */';

/**
 * Every .js file the bundle compiles, relative to it (forward slashes).
 * @param {string} out
 */
function compiledFiles(out) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} rel */
  const walk = (rel) => {
    const at = path.join(out, rel);
    if (!fs.existsSync(at)) return;
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const name = `${rel}/${entry.name}`;
      if (entry.name === 'node_modules') continue;
      if (entry.isDirectory()) walk(name);
      else if (entry.isFile() && entry.name.endsWith('.js') && name !== RUNTIME) found.push(name);
    }
  };
  for (const dir of COMPILED) walk(dir);
  return found.sort();
}

/** @param {string} from @param {string} to */
function requirePath(from, to) {
  const relative = path.relative(path.dirname(from), to).split(path.sep).join('/');
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/**
 * The two lines that stand where x.js was.
 * @param {string} out @param {string} rel
 * @param {number[]} [classes] where `class ` stands in the module's source (see `classOffsets`)
 */
function stub(out, rel, classes = []) {
  const runtime = requirePath(path.join(out, rel), path.join(out, RUNTIME));
  const where = classes.length ? `, ${JSON.stringify(classes)}` : '';
  return `'use strict';\nrequire(${JSON.stringify(runtime)}).run(module, require, __filename, __dirname${where});\n`;
}

/**
 * Where the word `class` and a space stand in a module's source as V8 compiles
 * it (wrapped as a CommonJS module, shebang removed).
 *
 * Bytecode keeps no source, so a function's text (`Function#toString`) is cut
 * out of the blank stand-in the runtime gives V8 — and some libraries read a
 * class's text to know it IS a class: NestJS calls a middleware without `new`
 * unless its text starts with `class` (every request then failed, in the live
 * test), and @nestjs/mongoose reads `/^class\s/` to tell a nested schema from a
 * plain type, which would change a schema without a word. The runtime writes
 * `class ` at these offsets in the stand-in, and nothing else of the source.
 *
 * @param {string} source the .js file's text
 */
function classOffsets(source) {
  const wrapped = Module.wrap(source.replace(/^#!.*/, ''));
  return [...wrapped.matchAll(/\bclass\s/g)].map((match) => /** @type {number} */ (match.index));
}

/**
 * @param {string} node @param {string} mode @param {string[]} files
 */
function inNode(node, mode, files) {
  const list = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'space-bytecode-')), 'files.json');
  fs.writeFileSync(list, JSON.stringify(files));
  try {
    const result = spawnSync(node, [__filename, mode, list], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
    if (result.status !== 0) throw new Error(`${mode} in ${node} failed: ${(result.stderr || result.stdout || `exit ${result.status}`).trim().split('\n').slice(-5).join('\n')}`);
    return result.stdout;
  } finally {
    fs.rmSync(path.dirname(list), { recursive: true, force: true });
  }
}

/**
 * @param {string} out the bundle being built (node\node.exe already in it)
 * @param {{ symbols: string, seal: { signed: true, kid: string, key: string } | { signed: false }, node?: string, log?: (line: string) => void }} options
 *   `node`: the runtime to compile with — the bundle's own unless a test says otherwise.
 * @returns {Promise<{ files: number, ms: number }>}
 */
async function compileBundle(out, { symbols, seal, node = path.join(out, 'node', 'node.exe'), log = () => undefined }) {
  const started = Date.now();
  if (!fs.existsSync(node)) throw new Error(`No node.exe in ${out}: the bundle's own runtime compiles it.`);
  if (!fs.existsSync(path.join(out, RUNTIME))) throw new Error(`No ${RUNTIME} in ${out}.`);
  if (fs.existsSync(symbols)) throw new Error(`${symbols} exists: symbols are written into a new folder.`);

  const integrity = path.join(out, 'server', 'integrity.js');
  const text = fs.readFileSync(integrity, 'utf8');
  if (text.split(SEAL_PLACEHOLDER).length !== 2) throw new Error(`${integrity} must hold the seal placeholder exactly once.`);
  fs.writeFileSync(integrity, text.replace(SEAL_PLACEHOLDER, `/* @seal */ ${JSON.stringify(seal)} /* @seal */`));

  const files = compiledFiles(out);
  log(`bytecode: ${files.length} files, compiled by ${node}`);
  // The offsets come from the Node that compiled, whose wrapper the bytecode was made with.
  const offsets = /** @type {Record<string, number[]>} */ (JSON.parse(inNode(node, '--compile', files.map((rel) => path.join(out, rel)))));

  for (const rel of files) {
    const file = path.join(out, rel);
    const classes = offsets[file] ?? [];
    const map = `${file.slice(0, -3)}.jsc.map`;
    const target = path.join(symbols, `${rel.slice(0, -3)}.jsc.map`);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.rename(map, target);
    await fs.promises.rm(`${file}.map`, { force: true });
    await fs.promises.writeFile(file, stub(out, rel, classes));
  }
  // Any map left (one without its .js) leaves the bundle too.
  for (const dir of COMPILED) {
    /** @param {string} at */
    const sweep = (at) => {
      if (!fs.existsSync(at)) return;
      for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
        const full = path.join(at, entry.name);
        if (entry.isDirectory() && entry.name !== 'node_modules') sweep(full);
        else if (entry.isFile() && entry.name.endsWith('.map')) fs.rmSync(full);
      }
    };
    sweep(path.join(out, dir));
  }
  await fs.promises.writeFile(path.join(symbols, 'README.txt'), `Source maps for the laboratory server bundle built at ${out}.\nNever ship this folder. Decode a log: node tools/decode-stack.js --symbols=<this folder> <log file>\n`);

  inNode(node, '--verify', files.map((rel) => path.join(out, `${rel.slice(0, -3)}.jsc`)));
  return { files: files.length, ms: Date.now() - started };
}

// ---- run inside the bundle's node.exe --------------------------------------

async function child() {
  const [mode, list] = process.argv.slice(2);
  const files = /** @type {string[]} */ (JSON.parse(fs.readFileSync(list, 'utf8')));
  if (mode === '--compile') {
    const bytenode = require(path.join(DESKTOP, 'node_modules', 'bytenode'));
    /** @type {Record<string, number[]>} */
    const offsets = {};
    for (const filename of files) {
      offsets[filename] = classOffsets(fs.readFileSync(filename, 'utf8'));
      await bytenode.compileFile({ filename, output: `${filename.slice(0, -3)}.jsc`, sourceMap: true });
    }
    process.stdout.write(JSON.stringify(offsets));
  } else if (mode === '--verify') {
    const { load } = require(path.join(DESKTOP, RUNTIME));
    for (const file of files) load(file);
  } else {
    throw new Error(`Unknown mode ${mode}`);
  }
}

if (require.main === module) {
  child().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}

module.exports = { compileBundle, compiledFiles, stub, classOffsets, SEAL_PLACEHOLDER };
