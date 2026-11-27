// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { UPDATE_PUBLIC_KEYS } = require('./update-keys');

/**
 * A server bundle: ONE version of everything the laboratory server runs, as a
 * folder that is installed side by side with the others (server/versions.js):
 *
 *   node\        the Node runtime the service runs on (D6)
 *   api\         the lab API's build (dist\apps\lab) and its production modules
 *   lab\         the lab app's build, served on this PC and to the LAN
 *   server\      the supervisor, setup, gateway, updater… (this folder)
 *   src\shared\  what server\ shares with the desktop app (the lab's CSP)
 *   manifest.json   { product, version, createdAt, kid, files: { path: sha256 } }
 *   manifest.sig    Ed25519 over manifest.json's exact bytes, base64
 *
 * A bundle is trusted only if its manifest is signed by an update key this
 * server knows (`update-keys.js`; the private half stays on the machine that
 * builds releases) and every file matches it — no file missing, none changed,
 * none extra. That is what makes a bundle safe to carry on a USB stick to a
 * laboratory with no internet: whatever happens to it on the way is refused.
 *
 * Signing a bundle (tools/build-server-bundle.js) is a different thing from
 * Authenticode-signing the installers (Windows' publisher check, Q7): this
 * protects the server's own updates, offline, with no certificate authority.
 */

const PRODUCT = 'space-lab-server';
const MANIFEST = 'manifest.json';
const SIGNATURE = 'manifest.sig';

/** @param {string} file */
function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Every file under `dir`, as forward-slash paths relative to it, in a fixed
 * order. Links are refused: a bundle is plain files, and a link inside one
 * could point anywhere on the disk.
 *
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function listFiles(dir) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} at */
  const walk = async (at) => {
    for (const entry of (await fs.promises.readdir(at, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(at, entry.name);
      if (entry.isSymbolicLink()) throw Object.assign(new Error(`A link is not allowed in a bundle: ${path.relative(dir, full)}`), { reason: 'link' });
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) out.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  };
  await walk(dir);
  return out;
}

/**
 * Runs `work` over `items`, `width` at a time. A bundle is tens of thousands of
 * small files, and on Windows each one is opened, scanned by the antivirus and
 * closed: one after another, that alone takes minutes.
 *
 * @template T
 * @param {T[]} items
 * @param {(item: T) => Promise<void>} work
 * @param {number} [width]
 */
async function inPool(items, work, width = 16) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane));
}

/** Copies every file of a folder (as listFiles sees them) into another. */
async function copyTree(/** @type {string} */ from, /** @type {string} */ to) {
  const names = await listFiles(from);
  const dirs = new Set(names.map((name) => path.dirname(path.join(to, ...name.split('/')))));
  for (const dir of dirs) await fs.promises.mkdir(dir, { recursive: true });
  await inPool(names, (name) => fs.promises.copyFile(path.join(from, ...name.split('/')), path.join(to, ...name.split('/'))));
}

/**
 * A path a manifest may name: relative, forward slashes, no `..`, no drive,
 * no device names — so verifying or copying a bundle can never reach outside it.
 *
 * @param {unknown} name
 */
function safePath(name) {
  if (typeof name !== 'string' || !name || name.length > 400) return false;
  if (name.includes('\\') || name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.includes('\0')) return false;
  return name.split('/').every((part) => part && part !== '.' && part !== '..' && !/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(part) && !/[<>:"|?*]/.test(part));
}

/** Versions are what a person reads and what folders are named after: kept plain. */
const safeVersion = (/** @type {unknown} */ v) => typeof v === 'string' && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]{1,40})?$/.test(v);

/**
 * Writes manifest.json for a bundle folder (and manifest.sig when given a key).
 *
 * @param {string} dir
 * @param {{ version: string, kid?: string, privateKeyPem?: string, extra?: Record<string, unknown>, now?: Date }} options
 */
async function writeManifest(dir, options) {
  if (!safeVersion(options.version)) throw new Error(`"${options.version}" is not a version (1.2.3 or 1.2.3-beta.1).`);
  const names = (await listFiles(dir)).filter((name) => name !== MANIFEST && name !== SIGNATURE);
  for (const name of names) if (!safePath(name)) throw new Error(`A file name a bundle cannot carry: ${name}`);
  /** @type {Record<string, string>} */
  const hashes = {};
  await inPool(names, async (name) => {
    hashes[name] = /** @type {string} */ (await hashFile(path.join(dir, name)));
  });
  /** @type {Record<string, string>} */
  const files = {};
  for (const name of names) files[name] = hashes[name];
  const manifest = {
    product: PRODUCT,
    version: options.version,
    createdAt: (options.now ?? new Date()).toISOString(),
    ...(options.kid ? { kid: options.kid } : {}),
    ...(options.extra ?? {}),
    files,
  };
  const text = JSON.stringify(manifest, null, 2) + '\n';
  await fs.promises.writeFile(path.join(dir, MANIFEST), text);
  if (options.privateKeyPem) {
    if (!options.kid) throw new Error('A signed manifest names its key (kid).');
    const signature = crypto.sign(null, Buffer.from(text), crypto.createPrivateKey(options.privateKeyPem)).toString('base64');
    await fs.promises.writeFile(path.join(dir, SIGNATURE), signature + '\n');
  } else {
    await fs.promises.rm(path.join(dir, SIGNATURE), { force: true });
  }
  return manifest;
}

/**
 * The update keys this server trusts: the built-in ones, and nothing else. No
 * environment variable adds one — a process that can set a variable for the
 * person installing must not be able to make a bundle of its own trusted.
 * Tests and the release tools pass their keys explicitly (`keys`).
 */
function trustedKeys() {
  return { ...UPDATE_PUBLIC_KEYS };
}

/**
 * Whether this code runs from an installed bundle (its manifest beside
 * server), rather than from a repository. Inside a bundle nothing may be
 * relaxed: no unsigned bundles, no test keys, no non-production API.
 */
function runningFromBundle() {
  return fs.existsSync(path.join(__dirname, '..', MANIFEST));
}

/**
 * Checks a bundle folder. Never throws: says why it is refused.
 *
 * reasons: no-manifest · malformed · wrong-product · bad-version · unsigned ·
 * unknown-key · bad-signature · bad-path · missing-file · changed-file ·
 * extra-file · link
 *
 * `contents: false` checks the manifest and its signature only — enough to
 * refuse a foreign bundle before copying it; what is installed is then
 * verified in full where it landed.
 *
 * `allowMissing: true` is for a LIGHT bundle (tools/light-bundle.js): the same
 * signed manifest, carrying only the files that changed since an earlier
 * release. Every file it does carry must match, nothing extra is allowed, and
 * the ones it leaves out are returned as `missing`. Never what an install
 * trusts: an installed version is assembled (versions.js) and then verified in
 * full — no file missing — like any other.
 *
 * @param {string} dir
 * @param {{ keys?: Record<string, string>, allowUnsigned?: boolean, contents?: boolean, allowMissing?: boolean }} [options]
 * @returns {Promise<{ ok: true, manifest: any, signed: boolean, missing?: string[] } | { ok: false, reason: string, detail?: string }>}
 */
async function verifyBundle(dir, options = {}) {
  let text;
  try {
    text = await fs.promises.readFile(path.join(dir, MANIFEST), 'utf8');
  } catch {
    return { ok: false, reason: 'no-manifest' };
  }
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!manifest || typeof manifest !== 'object' || typeof manifest.files !== 'object' || !manifest.files) return { ok: false, reason: 'malformed' };
  if (manifest.product !== PRODUCT) return { ok: false, reason: 'wrong-product', detail: String(manifest.product) };
  if (!safeVersion(manifest.version)) return { ok: false, reason: 'bad-version', detail: String(manifest.version) };

  let signed = false;
  const signature = await fs.promises.readFile(path.join(dir, SIGNATURE), 'utf8').catch(() => null);
  if (signature === null) {
    if (!options.allowUnsigned) return { ok: false, reason: 'unsigned' };
  } else {
    const keys = options.keys ?? trustedKeys();
    const spki = typeof manifest.kid === 'string' ? keys[manifest.kid] : undefined;
    if (!spki) return { ok: false, reason: 'unknown-key', detail: String(manifest.kid) };
    let good = false;
    try {
      const key = crypto.createPublicKey({ key: Buffer.from(spki, 'base64'), format: 'der', type: 'spki' });
      good = crypto.verify(null, Buffer.from(text), key, Buffer.from(signature.trim(), 'base64'));
    } catch {
      good = false;
    }
    if (!good) return { ok: false, reason: 'bad-signature' };
    signed = true;
  }

  const expected = Object.keys(manifest.files);
  for (const name of expected) if (!safePath(name)) return { ok: false, reason: 'bad-path', detail: name };
  if (options.contents === false) return { ok: true, manifest, signed };
  let present;
  try {
    present = new Set((await listFiles(dir)).filter((name) => name !== MANIFEST && name !== SIGNATURE));
  } catch (error) {
    return { ok: false, reason: /** @type {any} */ (error).reason ?? 'malformed', detail: /** @type {Error} */ (error).message };
  }
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const carried = [];
  for (const name of expected) {
    if (!present.has(name)) {
      if (!options.allowMissing) return { ok: false, reason: 'missing-file', detail: name };
      missing.push(name);
      continue;
    }
    carried.push(name);
    present.delete(name);
  }
  if (present.size) return { ok: false, reason: 'extra-file', detail: [...present][0] };
  /** @type {string | null} */
  let changed = null;
  await inPool(carried, async (name) => {
    if (changed === null && (await hashFile(path.join(dir, name))) !== manifest.files[name]) changed = name;
  });
  if (changed !== null) return { ok: false, reason: 'changed-file', detail: changed };
  return options.allowMissing ? { ok: true, manifest, signed, missing } : { ok: true, manifest, signed };
}

module.exports = { PRODUCT, MANIFEST, SIGNATURE, hashFile, listFiles, copyTree, inPool, safePath, safeVersion, writeManifest, verifyBundle, trustedKeys, runningFromBundle };
