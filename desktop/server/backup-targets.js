// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/**
 * Where a laboratory's backups go BESIDES this PC's own folder (D34). The
 * server's nightly backup lives in the data folder's `backups` (data-location.js) —
 * on the same disk as the data, so a dead disk, a stolen PC or ransomware
 * takes both. A destination is a second place:
 *
 *   { id, kind: 'folder', path, keep }   a USB stick, another disk, any folder this PC can write
 *   { id, kind: 'gdrive', account, keep } the laboratory's own Google Drive (gdrive.js)
 *
 * Each gets a copy of the newest backup — the same encrypted file, which
 * nobody opens without the recovery passphrase — and keeps its own newest
 * `keep`.
 *
 * A USB stick comes back as another letter (E: today, F: tomorrow), so a
 * folder carries a marker naming its destination, and a folder not where it
 * was is looked for, with the same path, on every drive.
 */

/** In a destination folder: which destination it is. */
const MARKER = '.space-lab-backups.json';
/** The backups a destination holds and prunes: the nightly ones, as the server names them — never anything else in the folder. */
const BACKUP_NAME = /^space-lab-[0-9TZ-]+\.slbackup$/;
const MAX_DESTINATIONS = 5;
const ID = /^[a-z0-9-]{1,32}$/;

/** @typedef {{ id: string, kind: 'folder', path: string, keep: number }} FolderDestination */
/** @typedef {{ id: string, kind: 'gdrive', account: string, keep: number }} DriveDestination */
/** @typedef {FolderDestination | DriveDestination} Destination */
/** @typedef {{ name: string, file: string, size: number, at: string }} BackupFile */

/**
 * The backups in a folder, newest first (by name: it carries the time).
 *
 * @param {string} dir
 * @returns {BackupFile[]}
 */
function backupsIn(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  /** @type {BackupFile[]} */
  const out = [];
  for (const name of names.filter((n) => BACKUP_NAME.test(n))) {
    try {
      const file = path.join(dir, name);
      const stat = fs.statSync(file);
      if (stat.isFile()) out.push({ name, file, size: stat.size, at: stat.mtime.toISOString() });
    } catch {
      // Gone between the listing and the look: not there.
    }
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** This PC's drive roots that exist now: `C:\`, `E:\`… */
function driveRoots() {
  if (process.platform !== 'win32') return [];
  return 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => `${letter}:\\`).filter((root) => {
    try {
      return fs.existsSync(root);
    } catch {
      return false;
    }
  });
}

/** @param {string} dir @returns {string | null} the destination id its marker names */
function markerId(dir) {
  try {
    const marker = JSON.parse(fs.readFileSync(path.join(dir, MARKER), 'utf8'));
    return typeof marker.id === 'string' ? marker.id : null;
  } catch {
    return null;
  }
}

/**
 * Where a folder destination is today: its own path when the marker there
 * names it; otherwise the same path on another drive (a USB stick back under
 * another letter); null when it is not connected.
 *
 * @param {FolderDestination} destination
 * @param {{ roots?: () => string[] }} [io]
 */
function locateFolder(destination, { roots = driveRoots } = {}) {
  if (markerId(destination.path) === destination.id) return destination.path;
  const parsed = path.win32.parse(destination.path);
  if (!/^[A-Za-z]:\\$/.test(parsed.root)) return null;
  const rest = destination.path.slice(parsed.root.length);
  for (const root of roots()) {
    if (root.toUpperCase() === parsed.root.toUpperCase()) continue;
    const candidate = path.win32.join(root, rest);
    if (markerId(candidate) === destination.id) return candidate;
  }
  return null;
}

/**
 * Makes `dir` a destination: the folder, its marker, and — on NTFS — the
 * service's right to write there (LocalService, S-1-5-19, as install.js gives
 * it the data folder). A USB stick formatted FAT32 or exFAT keeps no
 * permissions at all, and anyone writes there already: `granted` is then
 * 'not-needed'. Run elevated (admin.js), since a folder the person chose may
 * not be theirs to share.
 *
 * @param {string} dir
 * @param {string} id
 * @param {{ grant?: boolean }} [options]
 * @returns {{ path: string, granted: 'granted' | 'not-needed' | 'skipped' | 'failed', why?: string }}
 */
function prepareFolder(dir, id, { grant = true } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ id, by: 'Space Lab', createdAt: new Date().toISOString() }, null, 2));
  if (!grant || process.platform !== 'win32') return { path: dir, granted: 'skipped' };
  const result = spawnSync('icacls', [dir, '/grant', '*S-1-5-19:(OI)(CI)M'], { encoding: 'utf8', windowsHide: true });
  if (result.status === 0) return { path: dir, granted: 'granted' };
  const why = (result.stderr || result.stdout || '').trim();
  // FAT32 / exFAT: "This operation is not supported" — no permissions to give, none needed.
  return /not supported|غير معتمد/i.test(why) ? { path: dir, granted: 'not-needed' } : { path: dir, granted: 'failed', why };
}

/**
 * Copies a backup into a destination folder: to a `.partial` name first, so a
 * stick pulled out halfway never leaves a file that looks whole.
 *
 * @param {string} dir
 * @param {string} file
 */
async function copyInto(dir, file) {
  const target = path.join(dir, path.basename(file));
  const partial = `${target}.partial`;
  await fs.promises.copyFile(file, partial);
  await fs.promises.rename(partial, target);
  return target;
}

/**
 * Removes the oldest backups beyond `keep` from a folder — the server's own
 * names only, never another file.
 *
 * @param {string} dir
 * @param {number} keep
 * @returns {string[]} the names removed
 */
function pruneFolder(dir, keep) {
  const removed = [];
  for (const backup of backupsIn(dir).slice(keep)) {
    try {
      fs.rmSync(backup.file, { force: true });
      removed.push(backup.name);
    } catch {
      // Removed next time.
    }
  }
  return removed;
}

/**
 * Everything wrong with a list of destinations, as sentences.
 *
 * @param {unknown} destinations
 * @param {{ dataDir?: string }} [context] a folder inside the server's own data folder is no second place
 */
function destinationProblems(destinations, { dataDir } = {}) {
  /** @type {string[]} */
  const problems = [];
  if (!Array.isArray(destinations)) return ['backup.destinations must be a list'];
  if (destinations.length > MAX_DESTINATIONS) problems.push(`backup.destinations: at most ${MAX_DESTINATIONS}`);
  const ids = new Set();
  destinations.forEach((destination, i) => {
    const at = `backup.destinations[${i}]`;
    if (!destination || typeof destination !== 'object') return problems.push(`${at} must be an object`);
    if (typeof destination.id !== 'string' || !ID.test(destination.id)) problems.push(`${at}.id must be lowercase letters, digits or -`);
    else if (ids.has(destination.id)) problems.push(`${at}.id is used twice`);
    else ids.add(destination.id);
    if (!Number.isInteger(destination.keep) || destination.keep < 1 || destination.keep > 365) problems.push(`${at}.keep must be 1 to 365`);
    if (destination.kind === 'folder') {
      const dir = destination.path;
      // A drive letter, never \\server\share: the service runs as LocalService, which reaches no network share.
      if (typeof dir !== 'string' || !/^[A-Za-z]:\\/.test(dir) || dir.length > 240 || /[":*?<>|\p{Cc}]/u.test(dir.slice(2))) problems.push(`${at}.path must be a folder on one of this PC's drives`);
      else if (dataDir && path.win32.resolve(dir).toLowerCase().startsWith(path.win32.resolve(dataDir).toLowerCase())) problems.push(`${at}.path is inside the server's own data folder: that is no second place`);
    } else if (destination.kind === 'gdrive') {
      if (typeof destination.account !== 'string' || destination.account.length > 200) problems.push(`${at}.account must be the Google account`);
    } else {
      problems.push(`${at}.kind must be folder or gdrive`);
    }
  });
  if (destinations.filter((d) => d?.kind === 'gdrive').length > 1) problems.push('backup.destinations: one Google Drive');
  return problems;
}

module.exports = { MARKER, BACKUP_NAME, MAX_DESTINATIONS, backupsIn, driveRoots, locateFolder, prepareFolder, copyInto, pruneFolder, destinationProblems };
