#!/usr/bin/env node
// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { MANIFEST, SIGNATURE, listFiles, trustedKeys, verifyBundle } = require('../server/bundle');
const { ASSEMBLES } = require('../server/versions');

/**
 * A LIGHT server bundle: a release's own signed manifest, and only the files
 * that changed since an earlier release — Node, MongoDB and the API's modules
 * seldom do, so an update need not carry (or the PC copy) them again.
 *
 *   node tools/light-bundle.js --full=<the release, full> --base=<an earlier release, full> --out=<new folder>
 *
 * Nothing is re-signed and nothing new is trusted: manifest.json and
 * manifest.sig are the release's, byte for byte. The server assembles the
 * version from the files the light bundle carries plus the ones already
 * installed whose bytes hash to the SIGNED values, then verifies the whole
 * folder as for any bundle (server/versions.js, fillFromInstalled).
 *
 * It updates a server whose updater assembles (`assembles` in its manifest,
 * from the first release that had it) and which has the base release's
 * unchanged files installed — the base itself, or a version that shares them.
 * Anything else refuses it before stopping anything, and takes the full
 * release. A first install always needs the full one.
 */

/**
 * Files a light bundle carries even when they did not change: what the app
 * recognises its server by (`findBundle` in src/main/server-install.js —
 * `manifest.json`, always copied, and `server/install.js`). Without them the
 * app finds no server inside its own installer, and This PC → Updates says the
 * laboratory's server is up to date: 1.0.11-light and 1.0.12-light shipped so.
 */
const ALWAYS_CARRIED = ['server/install.js'];

/**
 * @param {{ full: string, base: string, out: string, keys?: Record<string, string> }} options
 * @returns {Promise<{ version: string, base: string, carried: number, left: number, carriedBytes: number, leftBytes: number, baseAssembles: boolean }>}
 */
async function makeLight({ full, base, out, keys = trustedKeys() }) {
  const release = await verifyBundle(full, { keys });
  if (!release.ok) throw new Error(`The release does not verify (${release.reason}${release.detail ? `: ${release.detail}` : ''}).`);
  const earlier = await verifyBundle(base, { keys, contents: false });
  if (!earlier.ok) throw new Error(`The base does not verify (${earlier.reason}${earlier.detail ? `: ${earlier.detail}` : ''}).`);
  if (earlier.manifest.version === release.manifest.version) throw new Error('The base is the release itself.');
  if (fs.existsSync(out)) throw new Error(`${out} exists: a light bundle is made in a new folder.`);

  /** @type {Record<string, string>} */
  const files = release.manifest.files;
  /** @type {Record<string, string>} */
  const before = earlier.manifest.files;
  // What tells the app that the folder IS a server bundle travels whether it
  // changed or not (`ALWAYS_CARRIED`): without it the app finds no server in
  // its installer and calls the laboratory's server up to date.
  const carried = Object.keys(files).filter((name) => before[name] !== files[name] || ALWAYS_CARRIED.includes(name));
  const left = Object.keys(files).filter((name) => !carried.includes(name));

  await fs.promises.mkdir(out, { recursive: true });
  try {
    // The release's own manifest and signature, byte for byte.
    await fs.promises.copyFile(path.join(full, MANIFEST), path.join(out, MANIFEST));
    await fs.promises.copyFile(path.join(full, SIGNATURE), path.join(out, SIGNATURE));
    for (const name of carried) {
      const to = path.join(out, ...name.split('/'));
      await fs.promises.mkdir(path.dirname(to), { recursive: true });
      await fs.promises.copyFile(path.join(full, ...name.split('/')), to);
    }
    const checked = await verifyBundle(out, { keys, allowMissing: true });
    if (!checked.ok) throw new Error(`The light bundle does not verify (${checked.reason}).`);
    if ((checked.missing ?? []).length !== left.length) throw new Error('The light bundle leaves out other files than meant.');
  } catch (error) {
    await fs.promises.rm(out, { recursive: true, force: true });
    throw error;
  }

  const size = (/** @type {string[]} */ names) =>
    names.reduce((sum, name) => sum + fs.statSync(path.join(full, ...name.split('/'))).size, 0);
  return {
    version: release.manifest.version,
    base: earlier.manifest.version,
    carried: carried.length,
    left: left.length,
    carriedBytes: size(carried),
    leftBytes: size(left),
    baseAssembles: Number(earlier.manifest.assembles) >= ASSEMBLES,
  };
}

/** Whether a folder is a light bundle: files its manifest names are not in it. */
async function isLight(/** @type {string} */ dir) {
  const manifest = JSON.parse(await fs.promises.readFile(path.join(dir, MANIFEST), 'utf8'));
  const present = new Set(await listFiles(dir));
  return Object.keys(manifest.files ?? {}).some((name) => !present.has(name));
}

module.exports = { makeLight, isLight };

if (require.main === module) {
  const values = new Map(
    process.argv.slice(2).map((arg) => {
      const [flag, ...rest] = arg.replace(/^--/, '').split('=');
      return [flag, rest.join('=') || 'true'];
    }),
  );
  const [full, base, out] = ['full', 'base', 'out'].map((flag) => values.get(flag));
  if (!full || !base || !out) {
    console.error('Usage: node tools/light-bundle.js --full=<release, full> --base=<earlier release, full> --out=<new folder>');
    process.exit(1);
  }
  const mb = (/** @type {number} */ bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  makeLight({ full: path.resolve(full), base: path.resolve(base), out: path.resolve(out) })
    .then((r) => {
      console.log(`light ${r.version} over ${r.base}: carries ${r.carried} files (${mb(r.carriedBytes)}), leaves out ${r.left} (${mb(r.leftBytes)}) for the server to take from what it has installed`);
      if (!r.baseAssembles) {
        console.log(`NOTE: ${r.base}'s updater cannot assemble a light bundle — a server on ${r.base} needs the FULL ${r.version}; a light one updates servers from the first release that assembles.`);
      }
    })
    .catch((error) => {
      console.error(`light-bundle: ${error.message}`);
      process.exit(1);
    });
}
