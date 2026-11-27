// @ts-check
'use strict';

const fs = require('node:fs');

const { loadServerConfig, paths, writeAtomic, writeServerConfig } = require('./config');
const { EVERY, scheduleProblems } = require('./backup-schedule');
const { destinationProblems, prepareFolder } = require('./backup-targets');
const { readLink } = require('./gdrive');

/**
 * The laboratory's backup settings, changed from This PC → Backups (D34) —
 * elevated, through admin.js, because server.json and the secrets folder are
 * an administrator's:
 *
 *   admin.js backup-settings --settings=<file> [--now] [--no-acl]
 *   admin.js backup-now
 *   admin.js backup-drive-link --link=<file>
 *   admin.js backup-drive-unlink
 *
 * The files the app hands over (`--settings`, `--link`) are read and deleted
 * here. The supervisor takes new settings within a minute, with no restart
 * (it watches server.json), and a "back up now" the same way (a request file).
 */

const DEFAULT_KEEP = 14;

class Refused extends Error {
  /** @param {string} reason @param {string} message */
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

/** Reads a JSON file the app handed over, then deletes it — it may hold a token. @param {string | undefined} file */
function takeJson(file) {
  if (!file || file === 'true') throw new Refused('bad-input', 'Missing the file to read.');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Refused('bad-input', `Could not read ${file}: ${/** @type {Error} */ (error).message}`);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/**
 * The settings as the app sent them, made into server.json's `backup` — only
 * the fields it knows, each checked; a Google Drive destination only while the
 * Drive is linked, with the account it is linked to.
 *
 * @param {any} input
 * @param {import('./config').ServerConfig['backup']} current
 * @param {{ dataDir: string, linkedAccount: string | null }} context
 */
function settingsFrom(input, current, { dataDir, linkedAccount }) {
  const next = {
    enabled: input?.enabled === undefined ? current.enabled : input.enabled,
    every: input?.every ?? current.every,
    time: input?.time ?? current.time,
    weekday: input?.weekday ?? current.weekday,
    keep: input?.keep ?? current.keep,
    destinations: (Array.isArray(input?.destinations) ? input.destinations : current.destinations).map((/** @type {any} */ d) =>
      d?.kind === 'gdrive'
        ? { id: 'gdrive', kind: 'gdrive', account: linkedAccount ?? '', keep: d.keep ?? DEFAULT_KEEP }
        : { id: String(d?.id ?? ''), kind: d?.kind, path: d?.path, keep: d?.keep ?? DEFAULT_KEEP },
    ),
  };
  const problems = [...scheduleProblems(next), ...destinationProblems(next.destinations, { dataDir })];
  if (next.destinations.some((d) => d.kind === 'gdrive') && !linkedAccount) problems.push('Google Drive is not linked on this server');
  if (problems.length) throw new Refused('invalid', problems.join('; '));
  return /** @type {import('./config').ServerConfig['backup']} */ (next);
}

/**
 * @param {string} command
 * @param {{ dataDir: string, values: Map<string, string> }} input
 */
async function backupAdmin(command, { dataDir, values }) {
  const where = paths(dataDir);
  const config = loadServerConfig(dataDir);

  switch (command) {
    case 'backup-settings': {
      const linked = readLink(where.backupDrive);
      const backup = settingsFrom(takeJson(values.get('settings')), config.backup, { dataDir, linkedAccount: linked ? linked.account : null });
      // Each folder made a destination: its marker, and the service's right to write there.
      const folders = backup.destinations.flatMap((d) => (d.kind === 'folder' ? [{ id: d.id, ...prepareFolder(d.path, d.id, { grant: !values.has('no-acl') }) }] : []));
      writeServerConfig(dataDir, { ...config, backup });
      if (values.has('now')) writeAtomic(where.backupRequest, new Date().toISOString());
      return { backup, folders, requested: values.has('now') };
    }

    case 'backup-now':
      writeAtomic(where.backupRequest, new Date().toISOString());
      return { requested: true };

    case 'backup-drive-link': {
      const link = takeJson(values.get('link'));
      for (const name of ['clientId', 'clientSecret', 'refreshToken']) {
        if (typeof link?.[name] !== 'string' || !link[name] || link[name].length > 4096) throw new Refused('bad-input', `The link has no ${name}.`);
      }
      const account = typeof link.account === 'string' ? link.account.slice(0, 200) : '';
      // In the secrets folder, whose permissions it takes: Administrators, SYSTEM and the service only.
      writeAtomic(where.backupDrive, JSON.stringify({ clientId: link.clientId, clientSecret: link.clientSecret, refreshToken: link.refreshToken, account, linkedAt: new Date().toISOString() }));
      const others = config.backup.destinations.filter((d) => d.kind !== 'gdrive');
      const keep = config.backup.destinations.find((d) => d.kind === 'gdrive')?.keep ?? DEFAULT_KEEP;
      const backup = { ...config.backup, destinations: [...others, { id: 'gdrive', kind: /** @type {const} */ ('gdrive'), account, keep }] };
      writeServerConfig(dataDir, { ...config, backup });
      // A copy goes up at once: a link is checked by using it.
      writeAtomic(where.backupRequest, new Date().toISOString());
      return { account, backup };
    }

    case 'backup-drive-unlink': {
      fs.rmSync(where.backupDrive, { force: true });
      const backup = { ...config.backup, destinations: config.backup.destinations.filter((d) => d.kind !== 'gdrive') };
      writeServerConfig(dataDir, { ...config, backup });
      return { unlinked: true, backup };
    }

    default:
      throw new Refused('bad-command', `Unknown command ${command}`);
  }
}

const BACKUP_COMMANDS = ['backup-settings', 'backup-now', 'backup-drive-link', 'backup-drive-unlink'];

module.exports = { BACKUP_COMMANDS, EVERY, backupAdmin, settingsFrom };
