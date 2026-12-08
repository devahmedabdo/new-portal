// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * WHERE the laboratory server keeps its data (D39). Everything a laboratory is
 * — its database, uploads, backups, licence, installation key, paired PCs,
 * WhatsApp — lives under ONE folder (config.js `paths`), and the program
 * beside it is only a program: an update or a reinstall replaces it.
 *
 * Before D39 that folder was always `%ProgramData%\SpaceLab\server`, on
 * Windows' own drive — so a Windows reinstalled over a format of C: took the
 * laboratory with it. Now the installer puts it on ANOTHER local drive when the
 * PC has one (`D:\SpaceLab\server`), and a Windows reinstalled later finds it
 * there and carries on with it (the setup's *Continue with this laboratory*).
 *
 * Which folder this PC's server uses is written once by install.js (elevated)
 * into `%ProgramData%\SpaceLab\data-location.json`, and every script that is
 * not handed `--data-dir` reads it from there. That file goes with Windows; the
 * folder it names does not, and is found again by looking (`laboratoryIn`).
 */

const programData = () => process.env.ProgramData ?? 'C:\\ProgramData';

/** The data folder on Windows' own drive — where every server before D39 keeps it, and still the place when there is no other drive. */
const classicDataDir = () => path.join(programData(), 'SpaceLab', 'server');

/** What install.js writes: the data folder this PC's server uses. */
const locationFile = () => path.join(programData(), 'SpaceLab', 'data-location.json');

/**
 * This PC's data folder: the one install.js recorded, else the classic one.
 * What every script takes when it is not given `--data-dir`, and what the
 * desktop app reads.
 *
 * @returns {string}
 */
function defaultDataDir() {
  try {
    const { dataDir } = JSON.parse(fs.readFileSync(locationFile(), 'utf8'));
    if (typeof dataDir === 'string' && path.isAbsolute(dataDir)) return path.normalize(dataDir);
  } catch {
    // No record: a server from before D39, or none installed yet.
  }
  return classicDataDir();
}

/**
 * Records the data folder this PC's server uses — install.js, elevated, once
 * the server is in. Kept by an uninstall: the data stays, and an installation
 * after it finds the same folder.
 *
 * @param {string} dataDir
 */
function rememberDataDir(dataDir) {
  const file = locationFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ dataDir: path.resolve(dataDir), at: new Date().toISOString() }, null, 2));
  fs.renameSync(temporary, file);
}

/**
 * The data folder on a drive: the classic one on Windows' own drive, and
 * `<X>:\SpaceLab\server` on any other — a name to find again by hand.
 *
 * @param {string} letter `D`, `D:` or `d:\`
 * @param {string} [systemDrive] Windows' drive, `C:`
 */
function dataDirOnDrive(letter, systemDrive = process.env.SystemDrive ?? 'C:') {
  const drive = `${String(letter).trim().charAt(0).toUpperCase()}:`;
  return drive === systemDrive.trim().slice(0, 2).toUpperCase() ? classicDataDir() : path.win32.join(`${drive}\\`, 'SpaceLab', 'server');
}

/** Whether a folder is the classic data folder, or inside it: it then keeps the permissions %ProgramData% gives it. */
function isClassic(/** @type {string} */ dataDir) {
  const relative = path.relative(classicDataDir().toLowerCase(), path.resolve(dataDir).toLowerCase());
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * @typedef {{
 *   folder: string,
 *   id: string | null,
 *   code: string | null,
 *   lastSeen: string | null,
 * }} FoundLaboratory
 */

/**
 * The laboratory a data folder holds, as its server last saw it
 * (`status.json`, written at every health check) — or null when it holds none.
 * A BRANCH COPY (D37) is not one: the cloud holds that laboratory, and a copy
 * is installed again from it, never continued.
 *
 * @param {string} dataDir
 * @returns {FoundLaboratory | null}
 */
function laboratoryIn(dataDir) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!config || typeof config !== 'object' || config.copy?.cloud) return null;
  /** @type {any} */
  let status = null;
  try {
    status = JSON.parse(fs.readFileSync(path.join(dataDir, 'status.json'), 'utf8'));
  } catch {
    // Set up but never run: still this laboratory's folder.
  }
  const lab = status?.api?.health?.laboratory;
  const text = (/** @type {unknown} */ value) => (typeof value === 'string' && value ? value : null);
  return {
    folder: path.resolve(dataDir),
    id: text(lab?.id),
    code: text(lab?.code),
    lastSeen: text(status?.api?.health?.at) ?? text(status?.at),
  };
}

/**
 * The service's definition with this PC's data folder in place of the classic
 * one (winsw/SpaceLabServer.xml names `%ProgramData%\SpaceLab\server` for its
 * argument and its logs). install.js writes it once; no update rewrites it.
 *
 * @param {string} xml
 * @param {string} dataDir
 */
function serviceDefinition(xml, dataDir) {
  const escaped = path.resolve(dataDir).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return xml.split('%ProgramData%\\SpaceLab\\server').join(escaped);
}

module.exports = { classicDataDir, dataDirOnDrive, defaultDataDir, isClassic, laboratoryIn, locationFile, rememberDataDir, serviceDefinition };
