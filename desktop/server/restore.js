// @ts-check
'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { backupEntry, loadServerConfig, paths, writeServerConfig } = require('./config');

/**
 * Putting a backup back into service on the laboratory's server — elevated:
 *
 *   node restore.js list    [--data-dir=…]
 *   node restore.js restore --file=<backup> [--data-dir=…]          (OFFLINE_BACKUP_PASSPHRASE)
 *   node restore.js use     --restored=<name> [--data-dir=…]        (the service STOPPED)
 *
 * `restore` never touches the laboratory as it is: the backup goes into a NEW
 * database and a new folder (restored\<name>), and is checked collection by
 * collection and file by file before it says it worked — with the service
 * running, since it needs the server's MongoDB.
 *
 * `use` is the deliberate switch, with the service stopped: server.json names
 * the restored database (the supervisor gives the API's database user that
 * database, and only that, when it starts), the current files folder is set
 * aside as uploads.before-<name>, and the restored files take its place. The
 * previous database is left as it is: nothing here deletes a laboratory.
 */

const DEFAULT_DATA = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SpaceLab', 'server');

function flags(/** @type {string[]} */ argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('=') || 'true');
  }
  return values;
}

/** Every backup on this server, newest first: nightly, before an update, before moving online. */
function listBackups(/** @type {string} */ dataDir) {
  const where = paths(dataDir);
  /** @type {{ file: string, size: number, at: string }[]} */
  const out = [];
  const walk = (/** @type {string} */ dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.slbackup')) {
        const stat = fs.statSync(full);
        out.push({ file: full, size: stat.size, at: stat.mtime.toISOString() });
      }
    }
  };
  walk(where.backups);
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

function rootUri(/** @type {import('./config').ServerConfig} */ config, /** @type {string} */ dataDir) {
  const secrets = JSON.parse(fs.readFileSync(paths(dataDir).secretsFile, 'utf8'));
  return `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${config.mongod.port}/admin?replicaSet=${config.mongod.replSet}&authSource=admin`;
}

/** Whether something answers on this PC's port — the API, when the service runs. */
function portOpen(/** @type {number} */ port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port, timeout: 1500 });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

/** @param {string[]} argv */
async function restoreCommand(argv) {
  const [command, ...rest] = argv;
  const values = flags(rest);
  const dataDir = path.resolve(values.get('data-dir') ?? DEFAULT_DATA);
  const config = loadServerConfig(dataDir);
  const where = paths(dataDir);
  const restoredRoot = path.join(dataDir, 'restored');

  switch (command) {
    case 'list':
      return { database: config.database, backups: listBackups(dataDir) };

    case 'restore': {
      const file = values.get('file');
      if (!file || file === 'true' || !fs.existsSync(file)) throw new Error('Missing --file=<backup> (see: restore.js list).');
      if (!process.env.OFFLINE_BACKUP_PASSPHRASE) throw new Error('OFFLINE_BACKUP_PASSPHRASE must hold the recovery passphrase.');
      const name = `r${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
      const database = `${config.database}_${name}`;
      const filesDir = path.join(restoredRoot, name, 'uploads');
      const result = spawnSync(config.node, [backupEntry(config.serverRoot), 'restore', `--file=${path.resolve(file)}`, `--into=${database}`, `--files-into=${filesDir}`], {
        cwd: config.serverRoot,
        env: { ...process.env, MONGO_URI: rootUri(config, dataDir) },
        encoding: 'utf8',
        windowsHide: true,
      });
      const last = (result.status === 0 ? result.stdout : result.stderr || result.stdout).trim().split('\n').pop() ?? '{}';
      if (result.status !== 0) throw new Error(`The restore failed: ${JSON.parse(last).error ?? last}`);
      const report = JSON.parse(last);
      const record = { name, database, filesDir, from: path.resolve(file), at: new Date().toISOString(), laboratory: report.laboratory, documents: report.documents };
      fs.mkdirSync(path.join(restoredRoot, name), { recursive: true });
      fs.writeFileSync(path.join(restoredRoot, name, 'restore.json'), JSON.stringify(record, null, 2));
      return { ...record, next: `Stop the service, then: node restore.js use --restored=${name}` };
    }

    case 'use': {
      const name = values.get('restored');
      if (!name || !/^r\d{14}$/.test(name)) throw new Error('Missing --restored=<name> (as restore printed it).');
      const record = JSON.parse(fs.readFileSync(path.join(restoredRoot, name, 'restore.json'), 'utf8'));
      if (await portOpen(config.api.port)) throw new Error('The server is running: stop the service ("Space Lab Server") first.');
      const aside = `${where.uploads}.before-${name}`;
      if (fs.existsSync(where.uploads)) fs.renameSync(where.uploads, aside);
      if (fs.existsSync(record.filesDir)) fs.renameSync(record.filesDir, where.uploads);
      else fs.mkdirSync(where.uploads, { recursive: true });
      const previous = config.database;
      writeServerConfig(dataDir, { ...config, database: record.database });
      return { using: record.database, previous, filesSetAside: fs.existsSync(aside) ? aside : null, next: 'Start the service.' };
    }

    default:
      throw new Error('Usage: node restore.js list|restore|use …');
  }
}

if (require.main === module) {
  restoreCommand(process.argv.slice(2)).then(
    (result) => console.log(JSON.stringify(result, null, 2)),
    (error) => {
      console.error(JSON.stringify({ error: /** @type {Error} */ (error).message }));
      process.exit(1);
    },
  );
}

module.exports = { restoreCommand, listBackups };
