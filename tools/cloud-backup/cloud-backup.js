#!/usr/bin/env node
// @ts-check
'use strict';

/**
 * The PLATFORM's own backups — the cloud's databases, every night, to the
 * owner's Google Drive (the owner, 2026-11-26: "the backup on Google Drive like
 * the offline one"). Until then the cloud had none at all: the laboratories'
 * database, WhatsApp's and the factory's lived on one disk with no copy anywhere.
 *
 * Runs ON THE SERVER, from ~/cloud-backup (tools/deploy-cloud-backup.sh puts it
 * there with gdrive.js — the same Drive client an offline laboratory's server uses):
 *
 *   node cloud-backup.js run                      what cron runs at 01:00 UTC (03:00 Cairo)
 *   node cloud-backup.js list                     the copies on the Drive
 *   node cloud-backup.js fetch <name> [--out=…]   one downloaded and decrypted → a mongorestore archive
 *   node cloud-backup.js decrypt <file> [--out=…] a copy already downloaded, decrypted
 *   node cloud-backup.js forget <database>        every copy of one database removed, on the Drive and here
 *
 * Each database is dumped on its own (`mongodump --archive --gzip`), ENCRYPTED
 * (AES-256-GCM, the key from `secret/passphrase` by scrypt) and uploaded into
 * the Drive folder "Space Lab cloud backups"; the newest 14 of each are kept
 * there and the newest 3 in ~/db-backups. Google holds files nobody opens
 * without the passphrase — so the passphrase must ALSO be kept away from this
 * server (the owner's password manager): with the server gone, it is the only key.
 *
 * secret/ (0700): passphrase, drive.json (the Drive link: tools/cloud-backup/link-drive.cjs
 * on the owner's PC writes it). state.json and backup.log beside this file.
 *
 * A restore is deliberate and by hand, never into the live database blind:
 *   mongorestore --gzip --archive=<file> --nsFrom='space.*' --nsTo='space_restored.*'
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createCipheriv, createDecipheriv, randomBytes, scryptSync } = require('node:crypto');

const { ENDPOINTS, accessToken, downloadBackup, ensureFolder, listBackups, readLink, removeFile, uploadBackup } = require('./gdrive');

// The laboratories' and WhatsApp's. NOT the factory's (`erp`): the owner, 2026-11-26 — "even if I run it again, no backup for it".
const DATABASES = (process.env.CLOUD_BACKUP_DBS || 'space,whatsapp').split(',').map((d) => d.trim()).filter(Boolean);
const HERE = __dirname;
const SECRET = path.join(HERE, 'secret');
const LOCAL = process.env.CLOUD_BACKUP_DIR || path.join(os.homedir(), 'db-backups');
const STATE = path.join(HERE, 'state.json');
const FOLDER = 'Space Lab cloud backups';
const KEEP_DRIVE = Number(process.env.CLOUD_BACKUP_KEEP_DRIVE || 14);
const KEEP_LOCAL = Number(process.env.CLOUD_BACKUP_KEEP_LOCAL || 3);
const NAME = /^cloud-[a-z0-9_-]+-[0-9TZ-]+\.archive\.gz\.enc$/;

/** The file's first bytes: what it is, and its version. */
const MAGIC = Buffer.from('SLCB1\n');
const SALT = 16;
const IV = 12;
const TAG = 16;
const HEADER = MAGIC.length + SALT + IV;

const log = (/** @type {string} */ line) => console.log(`${new Date().toISOString()} ${line}`);

function passphrase() {
  const text = fs.readFileSync(path.join(SECRET, 'passphrase'), 'utf8').trim();
  if (text.length < 16) throw new Error('secret/passphrase is missing or too short');
  return text;
}

/** @param {string} pass @param {Buffer} salt */
const keyOf = (pass, salt) => scryptSync(pass, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

/** `src` encrypted into `dst`: MAGIC, salt, iv, the ciphertext, the GCM tag. */
async function encryptFile(/** @type {string} */ src, /** @type {string} */ dst, /** @type {string} */ pass) {
  const salt = randomBytes(SALT);
  const iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', keyOf(pass, salt), iv);
  const out = await fs.promises.open(dst, 'w');
  try {
    await out.write(Buffer.concat([MAGIC, salt, iv]));
    for await (const chunk of fs.createReadStream(src).pipe(cipher)) await out.write(chunk);
    await out.write(cipher.getAuthTag());
  } finally {
    await out.close();
  }
}

/** `src` decrypted into `dst` — refused, and nothing left behind, on a wrong passphrase or one changed byte. */
async function decryptFile(/** @type {string} */ src, /** @type {string} */ dst, /** @type {string} */ pass) {
  const size = fs.statSync(src).size;
  const fd = fs.openSync(src, 'r');
  const head = Buffer.alloc(HEADER);
  const tag = Buffer.alloc(TAG);
  try {
    fs.readSync(fd, head, 0, HEADER, 0);
    fs.readSync(fd, tag, 0, TAG, size - TAG);
  } finally {
    fs.closeSync(fd);
  }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${src} is not a Space Lab cloud backup`);
  const salt = head.subarray(MAGIC.length, MAGIC.length + SALT);
  const iv = head.subarray(MAGIC.length + SALT, HEADER);
  const decipher = createDecipheriv('aes-256-gcm', keyOf(pass, salt), iv);
  decipher.setAuthTag(tag);
  const partial = `${dst}.partial`;
  const out = await fs.promises.open(partial, 'w');
  try {
    for await (const chunk of fs.createReadStream(src, { start: HEADER, end: size - TAG - 1 }).pipe(decipher)) await out.write(chunk);
  } catch (error) {
    await out.close();
    fs.rmSync(partial, { force: true });
    throw new Error(`could not decrypt ${path.basename(src)}: the passphrase is not this backup's, or the file was changed (${/** @type {Error} */ (error).message})`);
  }
  await out.close();
  fs.renameSync(partial, dst);
  return dst;
}

/** One database dumped to `file` (gzip archive). */
function dump(/** @type {string} */ db, /** @type {string} */ file) {
  return new Promise((resolve, reject) => {
    let said = '';
    const child = spawn('mongodump', ['--host=127.0.0.1', '--port=27017', `--db=${db}`, `--archive=${file}`, '--gzip', '--quiet'], { stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.on('data', (chunk) => (said = (said + chunk).slice(-2000)));
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve(file) : reject(new Error(`mongodump ${db} exited ${code}: ${said.trim()}`))));
  });
}

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE, 'utf8'));
  } catch {
    return {};
  }
};
const writeState = (/** @type {object} */ changes) => fs.writeFileSync(STATE, JSON.stringify({ ...readState(), ...changes }, null, 2));

function driveLink() {
  const link = readLink(path.join(SECRET, 'drive.json'));
  if (!link) throw new Error('Google Drive is not linked: run tools/cloud-backup/link-drive.cjs on the owner’s PC');
  return link;
}

async function run() {
  const pass = passphrase();
  const link = driveLink();
  fs.mkdirSync(LOCAL, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  /** @type {string[]} */
  const made = [];
  for (const db of DATABASES) {
    const plain = path.join(LOCAL, `.dump-${db}-${stamp}.archive.gz`);
    const enc = path.join(LOCAL, `cloud-${db}-${stamp}.archive.gz.enc`);
    try {
      await dump(db, plain);
      await encryptFile(plain, enc, pass);
    } finally {
      fs.rmSync(plain, { force: true });
    }
    made.push(enc);
    log(`${db}: dumped and encrypted, ${(fs.statSync(enc).size / 1048576).toFixed(1)} MB`);
  }

  const token = await accessToken(link);
  const folderId = await ensureFolder(token, readState().folderId ?? null, ENDPOINTS, FOLDER);
  writeState({ folderId, account: link.account });
  for (const file of made) {
    await uploadBackup(token, folderId, file);
    log(`${path.basename(file)} uploaded to Google Drive (${link.account})`);
  }

  const there = await listBackups(token, folderId, ENDPOINTS, NAME);
  for (const db of DATABASES) {
    const mine = there.filter((f) => f.name.startsWith(`cloud-${db}-`)).sort((a, b) => b.name.localeCompare(a.name));
    for (const old of mine.slice(KEEP_DRIVE)) {
      await removeFile(token, old.id);
      log(`removed ${old.name} from Google Drive (keeping the newest ${KEEP_DRIVE})`);
    }
    const local = fs.readdirSync(LOCAL).filter((n) => n.startsWith(`cloud-${db}-`) && NAME.test(n)).sort().reverse();
    for (const old of local.slice(KEEP_LOCAL)) fs.rmSync(path.join(LOCAL, old), { force: true });
  }
  writeState({ last: { at: new Date().toISOString(), ok: true, files: made.map((f) => path.basename(f)) } });
  log('done');
}

async function list() {
  const token = await accessToken(driveLink());
  const folderId = await ensureFolder(token, readState().folderId ?? null, ENDPOINTS, FOLDER);
  for (const f of await listBackups(token, folderId, ENDPOINTS, NAME)) console.log(`${f.name}  ${(f.size / 1048576).toFixed(1)} MB  ${f.at}`);
}

/** Every copy of one database, on the Drive and here, removed — a database no longer backed up. */
async function forget(/** @type {string} */ db) {
  if (!/^[a-z0-9_-]+$/.test(db)) throw new Error('forget <database>');
  const token = await accessToken(driveLink());
  const folderId = await ensureFolder(token, readState().folderId ?? null, ENDPOINTS, FOLDER);
  for (const f of (await listBackups(token, folderId, ENDPOINTS, NAME)).filter((f) => f.name.startsWith(`cloud-${db}-`))) {
    await removeFile(token, f.id);
    log(`removed ${f.name} from Google Drive`);
  }
  for (const n of fs.existsSync(LOCAL) ? fs.readdirSync(LOCAL).filter((n) => n.startsWith(`cloud-${db}-`)) : []) {
    fs.rmSync(path.join(LOCAL, n), { force: true });
    log(`removed ${n} from ${LOCAL}`);
  }
}

async function fetch(/** @type {string} */ name, /** @type {string | undefined} */ out) {
  const token = await accessToken(driveLink());
  const folderId = await ensureFolder(token, readState().folderId ?? null, ENDPOINTS, FOLDER);
  const file = (await listBackups(token, folderId, ENDPOINTS, NAME)).find((f) => f.name === name);
  if (!file) throw new Error(`${name} is not on the Drive (see: list)`);
  fs.mkdirSync(LOCAL, { recursive: true, mode: 0o700 });
  const enc = path.join(LOCAL, name);
  await downloadBackup(token, file.id, enc);
  const archive = await decryptFile(enc, out || enc.replace(/\.enc$/, ''), passphrase());
  console.log(`decrypted: ${archive}\nrestore it beside the live data, then look before switching anything:\n  mongorestore --gzip --archive=${archive} --nsFrom='<db>.*' --nsTo='<db>_restored.*'`);
}

if (require.main === module) {
  const [command, arg] = process.argv.slice(2);
  const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
  const job =
    command === 'run' ? run() : command === 'list' ? list() : command === 'forget' && arg ? forget(arg) : command === 'fetch' && arg ? fetch(arg, out) : command === 'decrypt' && arg ? decryptFile(arg, out || arg.replace(/\.enc$/, ''), passphrase()).then((f) => console.log(`decrypted: ${f}`)) : Promise.reject(new Error('usage: cloud-backup.js run | list | fetch <name> | decrypt <file>'));
  job.catch((error) => {
    log(`FAILED — ${error.message}`);
    if (command === 'run') writeState({ last: { at: new Date().toISOString(), ok: false, error: error.message, reason: error.reason ?? null } });
    process.exitCode = 1;
  });
}

module.exports = { encryptFile, decryptFile };
