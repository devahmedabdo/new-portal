// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

/**
 * An installed server's program files, held to the signed manifest of the
 * bundle they came from — at every start, and every time Node loads a file.
 *
 * Two checks (ARCHITECTURE.md D26):
 *
 *  - `verifyInstalled`, before the supervisor starts the API: the signature,
 *    then every file of our own — the API's compiled code, the supervisor,
 *    node.exe — and no file added among them. About 1,400 files, under half a
 *    second. Other people's code (api\node_modules, 20,000 files) would take
 *    40 s on a cold disk, so it is left to the second check.
 *  - `installLoadGuard`, in every process of the server (bytecode-runtime.js
 *    installs it before anything of ours runs): every file Node loads — ours,
 *    a package's, a native addon — must be in the manifest with that content,
 *    and nothing is loaded from outside the bundle. What is never loaded never
 *    runs, so this covers all the code that does, at the cost of hashing what
 *    Node reads anyway.
 *
 * A file that fails either is never run: the process says which and exits
 * with EXIT_CODE, and the supervisor reports the server `damaged` (repair:
 * update.js repair). The data is never involved.
 *
 * Which key, and whether to check at all, is the SEAL the build stamps into
 * this file before compiling it (tools/bytecode.js), so it lives inside the
 * bytecode rather than in a file beside it. No environment variable and no
 * setting changes it (M3). Self-contained on purpose: it loads before the
 * guard exists, so it requires nothing of ours.
 *
 * What it does not do: stop someone who rewrites the two lines that start it
 * (the stubs and bytecode-runtime.js stay plain JavaScript — something has to
 * run first) or node.exe itself. It turns editing a text file into
 * reverse-engineering bytecode in several places, which is the aim.
 */

/**
 * Stamped by the build: `{ signed: true, kid, key }` (the public half of the key
 * that signed the bundle, SPKI DER in base64), `{ signed: false }` for a
 * developer's unsigned bundle (damage is caught, not tampering), or null from a
 * repository — nothing to check.
 * @typedef {{ signed: true, kid: string, key: string } | { signed: false }} Seal
 * @type {Seal | null}
 */
const SEAL = /* @seal */ null /* @seal */;

/** What a process that refused its files exits with. */
const EXIT_CODE = 78;
/** The line it writes last, for the supervisor: `MARK {"reason":…,"file":…}`. */
const MARK = 'SPACE-LAB-INTEGRITY';

/** Not checked at start (the load guard covers what of them runs): other people's code, the browser app, MongoDB. */
const LATER = ['api/node_modules', 'lab', 'mongodb'];
const MANIFEST = 'manifest.json';
const SIGNATURE = 'manifest.sig';

class Refusal extends Error {
  /** @param {string} reason @param {string} [file] */
  constructor(reason, file) {
    super(`${reason}${file ? `: ${file}` : ''}`);
    this.reason = reason;
    this.file = file ?? null;
  }
}

/** @param {string} name */
const own = (name) => !LATER.some((dir) => name === dir || name.startsWith(`${dir}/`));

/**
 * The manifest, its signature checked against the seal's key.
 * @param {string} root
 * @param {Seal} seal
 * @returns {{ files: Record<string, string>, [key: string]: any }}
 */
function readManifest(root, seal) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, MANIFEST), 'utf8');
  } catch {
    throw new Refusal('no-manifest');
  }
  if (seal.signed) {
    let signature;
    try {
      signature = fs.readFileSync(path.join(root, SIGNATURE), 'utf8');
    } catch {
      throw new Refusal('unsigned');
    }
    let good = false;
    try {
      const key = crypto.createPublicKey({ key: Buffer.from(seal.key, 'base64'), format: 'der', type: 'spki' });
      good = crypto.verify(null, Buffer.from(text), key, Buffer.from(signature.trim(), 'base64'));
    } catch {
      good = false;
    }
    if (!good) throw new Refusal('bad-signature');
  }
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Refusal('malformed');
  }
  if (!manifest || typeof manifest.files !== 'object' || !manifest.files) throw new Refusal('malformed');
  if (seal.signed && manifest.kid !== seal.kid) throw new Refusal('other-key', String(manifest.kid));
  return manifest;
}

/** @param {Buffer} content */
const sha256 = (content) => crypto.createHash('sha256').update(content).digest('hex');

/**
 * Our own files under `root`, as the manifest names them (forward slashes).
 * A link is refused, as a bundle never carries one.
 * @param {string} root
 */
async function ownFiles(root) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} at @param {string} prefix */
  const walk = async (at, prefix) => {
    for (const entry of await fs.promises.readdir(at, { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!own(name)) continue;
      if (entry.isSymbolicLink()) throw new Refusal('link', name);
      if (entry.isDirectory()) await walk(path.join(at, entry.name), name);
      else if (name !== MANIFEST && name !== SIGNATURE) out.push(name);
    }
  };
  await walk(root, '');
  return out;
}

/**
 * The start-up check. Never throws for a bundle that fails it: says why.
 * @param {string} root the bundle (the folder holding manifest.json)
 * @param {{ seal?: Seal | null }} [options]
 * @returns {Promise<{ ok: true, checked: number, ms: number } | { ok: false, reason: string, file: string | null }>}
 */
async function verifyInstalled(root, { seal = SEAL } = {}) {
  const started = Date.now();
  if (!seal) return { ok: true, checked: 0, ms: 0 };
  try {
    const { files } = readManifest(root, seal);
    const present = await ownFiles(root);
    const listed = new Set(Object.keys(files).filter(own));
    for (const name of present) if (!listed.has(name)) throw new Refusal('extra-file', name);
    const there = new Set(present);
    for (const name of listed) if (!there.has(name)) throw new Refusal('missing-file', name);
    // A few at a time: the disk, not the hashing, is what it waits on.
    const queue = [...listed];
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
          if (sha256(await fs.promises.readFile(path.join(root, name))) !== files[name]) throw new Refusal('changed-file', name);
        }
      }),
    );
    return { ok: true, checked: listed.size, ms: Date.now() - started };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason, file: error.file };
    return { ok: false, reason: 'unreadable', file: /** @type {Error} */ (error).message };
  }
}

/**
 * Writes why, and exits — from a worker thread, ends that thread. Synchronous
 * writes: the message must be out before the process is.
 * @param {string} reason @param {string | null} file
 */
function refuseAndExit(reason, file) {
  const said =
    `The laboratory server's program files do not match the release they were installed from ` +
    `(${reason}${file ? `: ${file}` : ''}), so it will not run them. Repair the installation ` +
    `(update.js repair, OPERATIONS.md); the laboratory's data is not touched.\n` +
    `${MARK} ${JSON.stringify({ reason, file })}\n`;
  try {
    fs.writeSync(2, said);
  } catch {
    // No stderr: the exit code still says it.
  }
  process.exit(EXIT_CODE);
}

/**
 * Installs the load guard in this process (or thread), and checks what loaded
 * before it. Returns null when there is nothing to guard (no seal).
 * @param {string} root
 * @param {{ seal?: Seal | null, refuse?: (reason: string, file: string | null) => never }} [options]
 * @returns {{ check(file: string, content?: Buffer): void } | null}
 */
function installLoadGuard(root, { seal = SEAL, refuse = refuseAndExit } = {}) {
  if (!seal) return null;
  let base;
  let files;
  try {
    base = fs.realpathSync(root);
    files = readManifest(base, seal).files;
  } catch (error) {
    return refuse(error instanceof Refusal ? error.reason : 'unreadable', error instanceof Refusal ? error.file : /** @type {Error} */ (error).message);
  }

  /** Files read from disk and found as released: each is hashed once, whichever loader sees it first. */
  const passed = new Set();
  /** @param {string} file @param {Buffer} [content] what the caller read, when it read it itself */
  const check = (file, content) => {
    // The path as Node's loaders hand it over — already resolved, links and the
    // `current` junction followed, so a link that leads out of the bundle arrives
    // as the outside path and is refused below. Resolving it again cost 8 of the
    // guard's 10 seconds at the API's start (thousands of files, every folder of
    // each looked up again), and found nothing the loaders had not.
    const real = path.resolve(file);
    if (!content && passed.has(real)) return;
    const relative = path.relative(base, real);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return refuse('outside-bundle', real);
    const name = relative.split(path.sep).join('/');
    const want = files[name];
    if (!want) return refuse('extra-file', name);
    let got;
    try {
      got = sha256(content ?? fs.readFileSync(real));
    } catch {
      return refuse('missing-file', name);
    }
    if (got !== want) return refuse('changed-file', name);
    if (!content) passed.add(real);
  };

  // Every kind of file Node loads by itself: .js, .json, .node (and whatever else is registered).
  const extensions = /** @type {Record<string, Function>} */ (/** @type {any} */ (Module)._extensions);
  for (const extension of Object.keys(extensions)) {
    const original = extensions[extension];
    extensions[extension] = function guarded(/** @type {any} */ module, /** @type {string} */ filename) {
      check(filename);
      return original.call(this, module, filename);
    };
  }
  // And what the loaders above never see: the files an ES module imports. Forty-odd
  // of the API's packages are ES modules (mdb-reader, which reads a restore, among
  // them); `require` hands their entry to `.js` above, and the rest of them load
  // through the ES loader. This hook sees every load, before the file is read.
  const registerHooks = /** @type {any} */ (Module).registerHooks;
  if (typeof registerHooks === 'function') {
    registerHooks({
      load(/** @type {string} */ url, /** @type {any} */ context, /** @type {Function} */ nextLoad) {
        if (url.startsWith('file:')) check(fileURLToPath(url));
        return nextLoad(url, context);
      },
    });
  }
  // What loaded before the guard: the first stub, the runtime, this module's stub.
  for (const file of Object.keys(/** @type {any} */ (Module)._cache)) check(file);
  return { check };
}

/**
 * The refusal a process wrote on its way out (refuseAndExit), from its output.
 * @param {string} text
 * @returns {{ reason: string, file: string | null } | null}
 */
function readRefusal(text) {
  const at = text.lastIndexOf(`${MARK} `);
  if (at < 0) return null;
  try {
    const { reason, file } = JSON.parse(text.slice(at + MARK.length + 1).split(/\r?\n/)[0]);
    return typeof reason === 'string' ? { reason, file: typeof file === 'string' ? file : null } : null;
  } catch {
    return null;
  }
}

module.exports = { SEAL, EXIT_CODE, MARK, verifyInstalled, installLoadGuard, readRefusal, readManifest, Refusal };
