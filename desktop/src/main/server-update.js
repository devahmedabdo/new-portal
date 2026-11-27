// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { compareVersions } = require('./updates');

/**
 * Updating the laboratory server on THIS PC from the server the app carries
 * (D29). The installer carries a signed server bundle (`resources\server-media`)
 * so a laboratory has nothing else to download — but until now only the FIRST
 * installation used it: the app updated itself (D27) and the server it ran
 * stayed on the version it was installed with, and with it the screens, which
 * an offline laboratory gets from its server. A PC set up on 1.0.0 still showed
 * 1.0.0's sign-in after the app had moved on twice.
 *
 * So once the app is newer, it offers the server it carries — a click, then
 * Windows' own question — and runs the INSTALLED server's `update.js apply`
 * against it: the code that runs elevated is the copy in Program Files, which
 * only an administrator can change, never the media, which sits in this user's
 * own folder. That updater copies the bundle in beside the running version and
 * checks every file of the COPY against the signed manifest before anything
 * stops (versions.js `installVersion`), so media altered after it was offered
 * is refused, not installed. Then the steps it always took: a backup, the
 * switch, a health check, and the previous version back if the new one does not
 * come up.
 *
 * Pure apart from the files it is pointed at; test/server-update.test.js.
 */

/**
 * The server installed here, through its configuration: the version `current`
 * points at, and the node and program folder an update runs from. Null when
 * there is none (or it cannot be read — then there is nothing to offer).
 *
 * @param {string} dataDir the server's data folder (`server.json`)
 * @returns {{ version: string, node: string, programDir: string } | null}
 */
function installedServer(dataDir) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
    if (typeof config.programDir !== 'string' || typeof config.node !== 'string') return null;
    // programDir is `<root>\current\server`; the version's manifest is beside it.
    const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(config.programDir), 'manifest.json'), 'utf8'));
    return typeof manifest.version === 'string' ? { version: manifest.version, node: config.node, programDir: config.programDir } : null;
  } catch {
    return null;
  }
}

/**
 * Whether the server the app carries is newer than the one installed. Never
 * an older one: an app that was rolled back by hand does not take its server
 * with it.
 *
 * @param {string | null | undefined} installed
 * @param {string | null | undefined} bundled
 */
function serverUpdateAvailable(installed, bundled) {
  return !!installed && !!bundled && compareVersions(bundled, installed) > 0;
}

/**
 * What runs elevated: the installed version's own updater, given the bundle.
 *
 * @param {{ node: string, programDir: string, bundle: string, out: string, log: string }} input
 * @returns {{ file: string, args: string[] }}
 */
function serverUpdateCommand({ node, programDir, bundle, out, log }) {
  return { file: node, args: [path.join(programDir, 'update.js'), 'apply', `--bundle=${bundle}`, `--out=${out}`, `--log=${log}`] };
}

/**
 * @typedef {{ ok: true, from: string | null, to: string, backup: string | null }
 *   | { ok: false, reason: 'cancelled' | 'rolled-back' | 'failed', message?: string }} ServerUpdateOutcome
 */

/**
 * The outcome, from what the updater left. Its `--out` says it all. An updater
 * from before `--out` (1.1.0 and older) writes nothing — and its exit code is
 * not to be believed either: it aborted AFTER a successful update
 * (server/local-http.js) — so then the version installed afterwards decides.
 * 1223 is Windows' "the person said no".
 *
 * @param {{ written: any, code: number, installedAfter: string | null, from: string | null, to: string }} input
 * @returns {ServerUpdateOutcome}
 */
function serverUpdateOutcome({ written, code, installedAfter, from, to }) {
  if (written && typeof written === 'object') {
    if (typeof written.error === 'string') return { ok: false, reason: 'failed', message: written.error };
    if (written.ok === true) return { ok: true, from: typeof written.from === 'string' ? written.from : from, to: typeof written.to === 'string' ? written.to : to, backup: typeof written.backup === 'string' ? written.backup : null };
    return { ok: false, reason: written.rolledBack ? 'rolled-back' : 'failed', ...(written.reason ? { message: String(written.reason) } : {}) };
  }
  if (installedAfter === to) return { ok: true, from, to, backup: null };
  if (code === 1223) return { ok: false, reason: 'cancelled' };
  return { ok: false, reason: 'failed' };
}

/**
 * The last line the updater logged — what it was doing when it stopped — or ''.
 *
 * @param {string} file
 */
function lastLogLine(file) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).pop() ?? '';
  } catch {
    return '';
  }
}

module.exports = { installedServer, serverUpdateAvailable, serverUpdateCommand, serverUpdateOutcome, lastLogLine };
