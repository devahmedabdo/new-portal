// @ts-check
'use strict';

const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Setting this PC up as the laboratory's server, from the installation media
 * (tools/build-media.js) — the parts of it that are plain checks, kept apart
 * from main.js so they can be tested without Electron.
 */

/**
 * The server setup key the portal shows for a laboratory reserved for its own
 * server: base64url of `{ v: 1, id, code, name: { ar, en } }`. No secret in it
 * — it saves typing a 24-character id and gets the code right.
 *
 * @param {unknown} text
 * @returns {{ id: string, code: string, name: { ar: string, en: string } } | null}
 */
function decodeSetupKey(text) {
  try {
    const value = JSON.parse(Buffer.from(String(text ?? '').trim(), 'base64url').toString('utf8'));
    if (value?.v !== 1 || !/^[0-9a-f]{24}$/.test(value.id) || typeof value.code !== 'string' || !/^[a-z0-9-]+$/.test(value.code)) return null;
    const name = { ar: String(value.name?.ar ?? '').trim(), en: String(value.name?.en ?? '').trim() };
    if (!name.ar && !name.en) return null;
    return { id: value.id, code: value.code, name: { ar: name.ar || name.en, en: name.en || name.ar } };
  } catch {
    return null;
  }
}

/**
 * Where the bundle is, given the folder the person chose: the media's root
 * (holding `server\`) or the bundle itself. The service wrapper sits on the
 * media beside it.
 *
 * @param {string} folder
 * @returns {{ bundle: string, winsw: string | null } | null}
 */
function findBundle(folder) {
  for (const bundle of [folder, path.join(folder, 'server')]) {
    if (!fs.existsSync(path.join(bundle, 'manifest.json')) || !fs.existsSync(path.join(bundle, 'server', 'install.js'))) continue;
    const winsw = [path.join(path.dirname(bundle), 'SpaceLabServer-WinSW.exe'), path.join(bundle, '..', 'SpaceLabServer-WinSW.exe')].find((file) => fs.existsSync(file)) ?? null;
    return { bundle, winsw };
  }
  return null;
}

/**
 * Whether a bundle is LIGHT (tools/light-bundle.js): files its signed manifest
 * names are not in the folder — the ones an update takes from the server
 * already installed. Such a bundle updates a server and can never install one;
 * an installer from the update channel carries one.
 *
 * @param {string} bundle
 * @param {{ files?: Record<string, string> }} manifest
 */
function isLightBundle(bundle, manifest) {
  return Object.keys(manifest?.files ?? {}).some((name) => !fs.existsSync(path.join(bundle, ...name.split('/'))));
}

/**
 * The MongoDB servers installed in the usual place, newest first.
 *
 * @param {string} [programFiles]
 * @returns {{ version: string, binary: string }[]}
 */
function installedMongods(programFiles = process.env.ProgramFiles ?? 'C:\\Program Files') {
  const base = path.join(programFiles, 'MongoDB', 'Server');
  let names = [];
  try {
    names = fs.readdirSync(base);
  } catch {
    return [];
  }
  return names
    .map((version) => ({ version, binary: path.join(base, version, 'bin', 'mongod.exe') }))
    .filter((found) => /^\d+\.\d+$/.test(found.version) && fs.existsSync(found.binary))
    .sort((a, b) => Number(b.version.split('.')[0]) - Number(a.version.split('.')[0]) || Number(b.version.split('.')[1]) - Number(a.version.split('.')[1]));
}

/**
 * Everything the installation needs, checked before Windows is asked for
 * administrator rights. Returns the problems by field (empty when sound).
 *
 * A backup administrator is required: the platform cannot reset an offline
 * laboratory's passwords, so a second account is the way in when the owner's
 * is lost (and server/accounts.js, on the server PC, the way after that).
 *
 * @param {{ setupKey?: unknown, username?: unknown, ownerPassword?: unknown, ownerPasswordAgain?: unknown,
 *           backupUsername?: unknown, backupPassword?: unknown, backupPasswordAgain?: unknown,
 *           passphrase?: unknown, passphraseAgain?: unknown, mongod?: unknown }} input
 * @param {{ bundledMongo?: boolean }} [media] the media carries its own MongoDB: none is chosen
 */
function installProblems(input, media = {}) {
  /** @type {Record<string, string>} */
  const problems = {};
  const username = (/** @type {unknown} */ value) => (typeof value === 'string' && /^[a-z0-9._-]{3,40}$/i.test(value.trim()) ? value.trim().toLowerCase() : null);
  if (!decodeSetupKey(input.setupKey)) problems.setupKey = 'invalid';
  if (!username(input.username)) problems.username = 'invalid';
  if (typeof input.ownerPassword !== 'string' || input.ownerPassword.length < 8) problems.ownerPassword = 'too-short';
  else if (input.ownerPassword !== input.ownerPasswordAgain) problems.ownerPasswordAgain = 'mismatch';
  if (!username(input.backupUsername)) problems.backupUsername = 'invalid';
  else if (username(input.backupUsername) === username(input.username)) problems.backupUsername = 'same-as-owner';
  if (typeof input.backupPassword !== 'string' || input.backupPassword.length < 8) problems.backupPassword = 'too-short';
  else if (input.backupPassword !== input.backupPasswordAgain) problems.backupPasswordAgain = 'mismatch';
  if (typeof input.passphrase !== 'string' || input.passphrase.length < 12) problems.passphrase = 'too-short';
  else if (input.passphrase !== input.passphraseAgain) problems.passphraseAgain = 'mismatch';
  if (!media.bundledMongo && (typeof input.mongod !== 'string' || !/mongod\.exe$/i.test(input.mongod) || !fs.existsSync(input.mongod))) problems.mongod = 'missing';
  return problems;
}

/** Crockford's base32: no I, L, O or U — nothing to misread on paper. */
const PAPER_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * `groups` groups of four characters, 5 random bits each (a byte's low five
 * bits: 256 is a multiple of 32, so every character is equally likely).
 *
 * @param {number} groups
 */
function paperCode(groups) {
  const bytes = randomBytes(groups * 4);
  const text = Array.from(bytes, (byte) => PAPER_ALPHABET[byte & 31]).join('');
  return text.match(/.{4}/g)?.join('-') ?? text;
}

/**
 * The two recovery secrets the installation makes itself rather than asking
 * for (D24 — the setup asks for the owner's password alone): the backup
 * administrator, another way in when the owner's password is lost, and the
 * recovery passphrase that opens the backups. Shown once, on the recovery
 * sheet, to print or save away from this PC; nothing on the PC keeps them.
 *
 * 80 bits for the password, 120 for the passphrase: both well past the
 * installer's minimums (8 and 12 characters).
 *
 * @param {string} ownerUsername the owner's, lower-cased: the backup administrator is never the same account
 * @returns {{ backupUsername: string, backupPassword: string, passphrase: string }}
 */
function recoveryCredentials(ownerUsername) {
  return { backupUsername: ownerUsername === 'backup' ? 'recovery' : 'backup', backupPassword: paperCode(4), passphrase: paperCode(6) };
}

/**
 * The recovery passphrase alone, for a BRANCH SERVER (D40): it has no owner and
 * no backup administrator of its own — its users are the main's — but keeps
 * its own backups, which this passphrase opens. Shown once, like the rest.
 */
const recoveryPassphrase = () => paperCode(6);

/**
 * The lab build that belongs to the server installed on this PC: the one in
 * its own bundle (`<install root>\current\lab`, beside `current\api`), so the
 * server PC's window shows exactly the screens of the API behind it — as the
 * PCs on the network already do through the gateway. Null when this PC has no
 * server, or its server carries no lab build (a developer's).
 *
 * @param {string} dataDir the server's data folder
 * @returns {string | null}
 */
function serverLabBuild(dataDir) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
  } catch {
    return null;
  }
  const candidates = [config.gateway?.labRoot, typeof config.serverRoot === 'string' ? path.join(path.dirname(config.serverRoot), 'lab') : null];
  return candidates.find((dir) => typeof dir === 'string' && dir && fs.existsSync(path.join(dir, 'index.html'))) ?? null;
}

module.exports = { decodeSetupKey, findBundle, installedMongods, installProblems, isLightBundle, recoveryCredentials, recoveryPassphrase, serverLabBuild };
