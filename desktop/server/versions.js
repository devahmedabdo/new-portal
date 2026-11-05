// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { MANIFEST, copyTree, verifyBundle, hashFile } = require('./bundle');
const { writeAtomic } = require('./config');

/**
 * The server's program folder, one version beside the other:
 *
 *   <install root>\
 *     versions\1.4.0\    a whole bundle (server/bundle.js)
 *     versions\1.5.0\
 *     current            a JUNCTION to the version that runs
 *     install.json       { current, previous, history }
 *     SpaceLabServer.exe / .xml   the service (WinSW), which runs current\
 *
 * The service only ever names `current\…`, and so does server.json (the API's
 * folder, the lab build, the Node runtime), so switching versions — forward on
 * an update, back on a rollback — is repointing one junction while the
 * service is stopped. The data folder is elsewhere (%ProgramData%) and no
 * version touches another's files.
 *
 * Junctions, not symbolic links: they need no special privilege on Windows,
 * and they only ever point at a folder on the same machine.
 */

const CURRENT = 'current';
const VERSIONS = 'versions';
const STATE = 'install.json';

/** @param {string} root */
const layout = (root) => ({
  root,
  current: path.join(root, CURRENT),
  versions: path.join(root, VERSIONS),
  state: path.join(root, STATE),
  version: (/** @type {string} */ v) => path.join(root, VERSIONS, v),
});

/**
 * @typedef {{ current: string | null, previous: string | null, history: { at: string, event: string, version: string, from?: string | null, note?: string }[] }} InstallState
 */

/** @param {string} root @returns {InstallState} */
function readState(root) {
  try {
    const state = JSON.parse(fs.readFileSync(layout(root).state, 'utf8'));
    return { current: state.current ?? null, previous: state.previous ?? null, history: Array.isArray(state.history) ? state.history : [] };
  } catch {
    return { current: null, previous: null, history: [] };
  }
}

/** @param {string} root @param {InstallState} state */
function writeState(root, state) {
  writeAtomic(layout(root).state, JSON.stringify({ ...state, history: state.history.slice(-50) }, null, 2) + '\n');
}

/**
 * Installs a bundle as a version beside the others — without touching the one
 * that runs. Refused unless its manifest is signed by a trusted key; copied
 * into a `.partial` folder and verified there, file by file (what is on THIS
 * disk is what was signed — a damaged or doctored medium fails here), and only
 * then given its version's name. Installing the same version twice is a
 * no-op; a different bundle under a version already installed is refused.
 *
 * @param {string} bundleDir
 * @param {string} root
 * @param {{ keys?: Record<string, string>, allowUnsigned?: boolean }} [trust]
 * @returns {Promise<{ version: string, installed: boolean }>}
 */
async function installVersion(bundleDir, root, trust = {}) {
  const checked = await verifyBundle(bundleDir, { ...trust, contents: false });
  if (!checked.ok) throw Object.assign(new Error(`The bundle is refused: ${checked.reason}${checked.detail ? ` (${checked.detail})` : ''}.`), { reason: checked.reason });
  const version = checked.manifest.version;
  const where = layout(root);
  const target = where.version(version);
  if (fs.existsSync(target)) {
    const there = await hashFile(path.join(target, MANIFEST)).catch(() => null);
    const here = await hashFile(path.join(bundleDir, MANIFEST));
    if (there !== here) throw Object.assign(new Error(`Version ${version} is already installed from a different bundle.`), { reason: 'version-clash' });
    return { version, installed: false };
  }
  const partial = `${target}.partial`;
  await fs.promises.rm(partial, { recursive: true, force: true });
  await fs.promises.mkdir(partial, { recursive: true });
  await copyTree(bundleDir, partial);
  const copied = await verifyBundle(partial, trust);
  if (!copied.ok) {
    await fs.promises.rm(partial, { recursive: true, force: true });
    throw Object.assign(new Error(`The copy of the bundle on this disk does not verify: ${copied.reason}.`), { reason: copied.reason });
  }
  await fs.promises.rename(partial, target);
  const state = readState(root);
  state.history.push({ at: new Date().toISOString(), event: 'installed', version });
  writeState(root, state);
  return { version, installed: true };
}

/**
 * An installed version laid down again from its bundle: the repair for program
 * files that no longer match their release (integrity.js). The same version
 * only — another one is an update. The service must be stopped: the folder is
 * swapped whole, never edited in place, and the damaged copy is set aside
 * (returned) for the caller to remove once the repaired one is healthy.
 *
 * @param {string} bundleDir
 * @param {string} root
 * @param {{ keys?: Record<string, string>, allowUnsigned?: boolean }} [trust]
 * @returns {Promise<{ version: string, aside: string }>}
 */
async function relayVersion(bundleDir, root, trust = {}) {
  const checked = await verifyBundle(bundleDir, { ...trust, contents: false });
  if (!checked.ok) throw Object.assign(new Error(`The bundle is refused: ${checked.reason}${checked.detail ? ` (${checked.detail})` : ''}.`), { reason: checked.reason });
  const version = checked.manifest.version;
  const target = layout(root).version(version);
  if (!fs.existsSync(target)) throw Object.assign(new Error(`Version ${version} is not installed here: there is nothing of it to repair.`), { reason: 'not-installed' });
  const partial = `${target}.partial`;
  await fs.promises.rm(partial, { recursive: true, force: true });
  await fs.promises.mkdir(partial, { recursive: true });
  await copyTree(bundleDir, partial);
  const copied = await verifyBundle(partial, trust);
  if (!copied.ok) {
    await fs.promises.rm(partial, { recursive: true, force: true });
    throw Object.assign(new Error(`The copy of the bundle on this disk does not verify: ${copied.reason}.`), { reason: copied.reason });
  }
  const aside = `${target}.damaged-${Date.now()}`;
  await fs.promises.rename(target, aside);
  try {
    await fs.promises.rename(partial, target);
  } catch (error) {
    await fs.promises.rename(aside, target);
    throw error;
  }
  return { version, aside };
}

/** Where `current` points now, or null. */
function currentTarget(/** @type {string} */ root) {
  try {
    return path.resolve(fs.readlinkSync(layout(root).current));
  } catch {
    return null;
  }
}

/**
 * Points `current` at an installed version. The junction itself is removed
 * with unlink — never a recursive delete, which would follow it into the
 * version it points at.
 *
 * @param {string} root
 * @param {string} version
 * @param {string} [event]
 * @param {{ previous?: string | null }} [options] what `previous` becomes — after a failed update it stays
 *   what it was before, never the version that failed
 */
function switchTo(root, version, event = 'switched', options = {}) {
  const where = layout(root);
  const target = where.version(version);
  if (!fs.existsSync(path.join(target, MANIFEST))) throw new Error(`Version ${version} is not installed.`);
  const state = readState(root);
  const from = state.current;
  if (fs.existsSync(where.current) || isLink(where.current)) {
    if (!isLink(where.current)) throw new Error(`${where.current} is a real folder, not the junction this expects; refusing to touch it.`);
    fs.unlinkSync(where.current);
  }
  fs.symlinkSync(target, where.current, 'junction');
  state.previous = options.previous !== undefined ? options.previous : from && from !== version ? from : state.previous;
  state.current = version;
  state.history.push({ at: new Date().toISOString(), event, version, from });
  writeState(root, state);
  return { from, to: version };
}

function isLink(/** @type {string} */ file) {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Notes an event in the install history (an update kept or rolled back). */
function record(/** @type {string} */ root, /** @type {InstallState['history'][number]} */ entry) {
  const state = readState(root);
  state.history.push(entry);
  writeState(root, state);
}

/**
 * Removes versions that are neither current nor previous, beyond `keep` in
 * all. The previous one stays: it is what a rollback goes back to.
 *
 * @param {string} root
 * @param {number} [keep]
 */
async function pruneVersions(root, keep = 2) {
  const where = layout(root);
  const state = readState(root);
  const protectedVersions = new Set([state.current, state.previous].filter(Boolean));
  let entries;
  try {
    entries = (await fs.promises.readdir(where.versions, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.endsWith('.partial')).map((e) => e.name);
  } catch {
    return [];
  }
  // A copy a repair set aside (relayVersion) is no version: never counted, always removed.
  const leftovers = entries.filter((name) => /\.damaged-\d+$/.test(name));
  const names = entries.filter((name) => !leftovers.includes(name));
  const removable = names.filter((name) => !protectedVersions.has(name)).sort(compareVersions);
  const excess = Math.max(0, names.length - keep);
  const removed = [...removable.slice(0, excess), ...leftovers];
  for (const name of removed) await fs.promises.rm(where.version(name), { recursive: true, force: true });
  return removed;
}

/** Semver-ish ordering, enough for X.Y.Z[-pre]. */
function compareVersions(/** @type {string} */ a, /** @type {string} */ b) {
  const parse = (/** @type {string} */ v) => {
    const [core, pre] = v.split('-', 2);
    return { nums: core.split('.').map(Number), pre: pre ?? null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] - y.nums[i];
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre.localeCompare(y.pre);
}

module.exports = { layout, readState, installVersion, relayVersion, switchTo, currentTarget, record, pruneVersions, compareVersions };
