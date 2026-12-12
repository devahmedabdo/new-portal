// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { scheduleProblems } = require('./backup-schedule');
const { destinationProblems } = require('./backup-targets');
const { NO_BRANCH, branchProblems } = require('./branch');
const { NO_COPY, copyProblems } = require('./copy');

/**
 * The offline laboratory server's configuration: `server.json` in its data
 * folder (`D:\SpaceLab\server` on a PC with another drive than Windows', else
 * `%ProgramData%\SpaceLab\server` — data-location.js).
 *
 * Nothing secret is in it — the secrets are generated beside it, in
 * `secrets\` (see secrets.js) — so the desktop app and support staff may read
 * it. It changes only through the setup, never by the server itself.
 *
 * @typedef {{
 *   schemaVersion: 1,
 *   serverRoot: string,
 *   node: string,
 *   mongod: { managed: boolean, binary: string, port: number, replSet: string },
 *   api: { port: number, bindHost: string, corsOrigins: string[] },
 *   database: string,
 *   backup: { enabled: boolean, every: import('./backup-schedule').Every, time: string, weekday: number, keep: number, destinations: import('./backup-targets').Destination[] },
 *   gateway: { enabled: boolean, port: number, bindHost: string, labRoot: string, maxDevices: number | null },
 *   whatsapp: { port: number, database: string },
 *   link: { enabled: boolean },
 *   copy: import('./copy').CopySettings,
 *   branch: import('./branch').BranchSettings,
 *   programDir?: string,
 * }} ServerConfig
 */

/** @type {Omit<ServerConfig, 'serverRoot' | 'node'> } */
const DEFAULTS = {
  schemaVersion: 1,
  // 27117, not 27017: a PC may already run a MongoDB of its own, and this one
  // must neither collide with it nor be mistaken for it.
  mongod: { managed: true, binary: '', port: 27117, replSet: 'spacelab' },
  // 5000 on 127.0.0.1: where the bundled lab app looks for its API.
  api: { port: 5000, bindHost: '127.0.0.1', corsOrigins: ['http://127.0.0.1:4310'] },
  database: 'spacelab',
  // When and where it backs itself up (D34): every day at 02:30 on this PC unless
  // the laboratory chose otherwise on This PC → Backups. `weekday` counts for
  // `weekly` only (0 = Sunday … 5 = Friday); `destinations` are the second
  // places (backup-targets.js) — none until someone adds one.
  backup: { enabled: true, every: 'daily', time: '02:30', weekday: 5, keep: 14, destinations: [] },
  // Off until the PC is set up as a LAN host (setup --lan): a standalone PC
  // has nothing listening on the network at all.
  gateway: { enabled: false, port: 8443, bindHost: '0.0.0.0', labRoot: '', maxDevices: null },
  // The WhatsApp gateway (whatsapp.js), run only while the licence includes
  // WhatsApp. 5103, not the cloud's 5003, for the same reason as MongoDB's port;
  // always on 127.0.0.1. Its database is its own, never the laboratory's, and
  // keeps its name when a restore puts another laboratory database into service.
  whatsapp: { port: 5103, database: 'whatsapp' },
  // Space Link (D38, space-link.js): the laboratory reachable from phones and
  // branches through the platform's relay. OFF until the laboratory switches it
  // on (This PC → Space Link, elevated): reachable from outside is its decision.
  // It runs only while the licence includes it, too.
  link: { enabled: false },
  // A branch copy of an ONLINE laboratory (D37, copy.js): the cloud it copies
  // and which laboratory. Empty on every other server; written by setup
  // --copy-of only. A copy has no licence, no owner of its own and no backups:
  // the laboratory is the cloud's, and the cloud keeps it.
  copy: { ...NO_COPY },
  // An offline laboratory's BRANCH SERVER (D40, branch.js): which laboratory,
  // and its main server's address (through the main's Space Link). Empty on
  // every other server; written by setup --branch-of only. Unlike a copy it
  // holds its own licence and backs itself up.
  branch: { ...NO_BRANCH },
};

/** Where everything lives under the data folder. Data never sits beside the program: an update replaces the program only. */
function paths(dataDir) {
  return {
    dataDir,
    config: path.join(dataDir, 'server.json'),
    db: path.join(dataDir, 'db'),
    uploads: path.join(dataDir, 'uploads'),
    exports: path.join(dataDir, 'exports'),
    backups: path.join(dataDir, 'backups'),
    // Written by admin.js (elevated) for "back up now"; the supervisor takes it within a minute (D34).
    backupRequest: path.join(dataDir, 'backup-now.request'),
    logs: path.join(dataDir, 'logs'),
    scratch: path.join(dataDir, 'scratch'),
    secrets: path.join(dataDir, 'secrets'),
    secretsFile: path.join(dataDir, 'secrets', 'secrets.json'),
    keyFile: path.join(dataDir, 'secrets', 'mongod.key'),
    backupKeys: path.join(dataDir, 'secrets', 'backup-keys.json'),
    // The laboratory's Google Drive, linked from the desktop app (D34, gdrive.js): what keeps it uploading.
    backupDrive: path.join(dataDir, 'secrets', 'backup-drive.json'),
    state: path.join(dataDir, 'state.json'),
    status: path.join(dataDir, 'status.json'),
    gatewayKey: path.join(dataDir, 'secrets', 'gateway-key.pem'),
    // The certificate is public — it is what clients pin.
    gatewayCert: path.join(dataDir, 'gateway-cert.pem'),
    pairing: path.join(dataDir, 'secrets', 'pairing'),
    // The phones and other devices linked through Space Link (D38): apart from the LAN's PCs.
    linkDevices: path.join(dataDir, 'secrets', 'link-devices'),
    // This installation's own key: what a licence is bound to.
    installationKey: path.join(dataDir, 'secrets', 'installation-key.pem'),
    license: path.join(dataDir, 'license.slic'),
    // What the WhatsApp gateway keeps on disk (media it receives), apart from the laboratory's uploads.
    whatsapp: path.join(dataDir, 'whatsapp'),
  };
}

/** The API's entry point inside the server bundle. */
const apiEntry = (serverRoot) => path.join(serverRoot, 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'main.js');
const initEntry = (serverRoot) => path.join(serverRoot, 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'offline', 'init.js');
const backupEntry = (serverRoot) => path.join(serverRoot, 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'offline', 'backup', 'cli.js');
const accountsEntry = (serverRoot) => path.join(serverRoot, 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'offline', 'accounts.js');
/** The WhatsApp gateway's entry point inside the server bundle (absent from bundles made before it). */
const whatsappEntry = (serverRoot) => path.join(serverRoot, 'dist', 'apps', 'whatsapp', 'apps', 'whatsapp', 'src', 'main.js');

/**
 * Everything wrong with a configuration, as readable sentences; empty when it
 * is sound. The server refuses to start on any — it never guesses a port or a
 * folder.
 *
 * @param {ServerConfig} config
 * @param {{ exists?: (file: string) => boolean }} [io]
 */
function validateServerConfig(config, io = {}) {
  const exists = io.exists ?? fs.existsSync;
  /** @type {string[]} */
  const problems = [];
  const port = (/** @type {unknown} */ value) => Number.isInteger(value) && Number(value) > 0 && Number(value) < 65536;

  if (config.schemaVersion !== 1) problems.push(`schemaVersion ${config.schemaVersion} is not one this version reads`);
  if (!config.serverRoot || !exists(apiEntry(config.serverRoot))) problems.push(`serverRoot does not hold the laboratory server (${config.serverRoot})`);
  if (!config.node || !exists(config.node)) problems.push(`node is not a Node.js executable (${config.node})`);
  if (config.mongod.managed && (!config.mongod.binary || !exists(config.mongod.binary))) problems.push(`mongod.binary is not a mongod executable (${config.mongod.binary})`);
  if (!port(config.mongod.port)) problems.push('mongod.port is not a port');
  if (!port(config.api.port)) problems.push('api.port is not a port');
  if (config.mongod.port === config.api.port) problems.push('mongod.port and api.port are the same');
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(config.mongod.replSet)) problems.push('mongod.replSet must be letters, digits, _ or -');
  if (!/^[A-Za-z0-9_-]{1,38}$/.test(config.database)) problems.push('database must be letters, digits, _ or -, at most 38');
  if (config.api.bindHost !== '127.0.0.1' && config.api.bindHost !== 'localhost') {
    // LAN access arrives with the host gateway; until then the API stays on this PC.
    problems.push('api.bindHost must be 127.0.0.1: the API is never on the network itself');
  }
  if (!port(config.whatsapp.port)) problems.push('whatsapp.port is not a port');
  else if ([config.api.port, config.mongod.port].includes(config.whatsapp.port) || (config.gateway.enabled && config.gateway.port === config.whatsapp.port)) {
    problems.push('whatsapp.port is already another part of the server’s');
  }
  if (!/^[A-Za-z0-9_-]{1,38}$/.test(config.whatsapp.database) || config.whatsapp.database === config.database) {
    problems.push('whatsapp.database must be letters, digits, _ or -, at most 38, and not the laboratory’s database');
  }
  problems.push(...scheduleProblems(config.backup), ...destinationProblems(config.backup.destinations));
  if (typeof config.link?.enabled !== 'boolean') problems.push('link.enabled must be true or false');
  problems.push(...copyProblems(config.copy), ...branchProblems(config.branch));
  if (config.copy?.cloud && config.branch?.main) problems.push('copy and branch: a server is a branch copy or a branch server, never both');
  if (config.gateway.enabled) {
    if (!port(config.gateway.port)) problems.push('gateway.port is not a port');
    if ([config.api.port, config.mongod.port].includes(config.gateway.port)) problems.push('gateway.port is already the API’s or MongoDB’s');
    if (!config.gateway.labRoot || !exists(path.join(config.gateway.labRoot, 'index.html'))) problems.push(`gateway.labRoot does not hold the lab app's build (${config.gateway.labRoot})`);
    if (config.gateway.maxDevices !== null && !(Number.isInteger(config.gateway.maxDevices) && config.gateway.maxDevices >= 0)) problems.push('gateway.maxDevices must be a whole number or null');
  }
  return problems;
}

/**
 * @param {string} dataDir
 * @returns {ServerConfig}
 */
function loadServerConfig(dataDir) {
  const stored = JSON.parse(fs.readFileSync(paths(dataDir).config, 'utf8'));
  return {
    ...DEFAULTS,
    ...stored,
    mongod: { ...DEFAULTS.mongod, ...stored.mongod },
    api: { ...DEFAULTS.api, ...stored.api },
    backup: { ...DEFAULTS.backup, ...stored.backup },
    gateway: { ...DEFAULTS.gateway, ...stored.gateway },
    whatsapp: { ...DEFAULTS.whatsapp, ...stored.whatsapp },
    link: { ...DEFAULTS.link, ...stored.link },
    copy: { ...DEFAULTS.copy, ...stored.copy },
    branch: { ...DEFAULTS.branch, ...stored.branch },
  };
}

/** @param {string} dataDir @param {ServerConfig} config */
function writeServerConfig(dataDir, config) {
  const file = paths(dataDir).config;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, JSON.stringify(config, null, 2));
}

/** Written whole or not at all: to a flushed temporary file, then renamed over. */
function writeAtomic(file, text) {
  const temporary = `${file}.tmp`;
  const fd = fs.openSync(temporary, 'w');
  try {
    fs.writeSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temporary, file);
}

module.exports = { DEFAULTS, paths, apiEntry, initEntry, backupEntry, accountsEntry, whatsappEntry, validateServerConfig, loadServerConfig, writeServerConfig, writeAtomic };
