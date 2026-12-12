// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const { DEFAULTS, backupEntry, initEntry, loadServerConfig, paths, validateServerConfig, writeServerConfig } = require('./config');
const { cloudAddress } = require('./copy');
const { ManagedMongo } = require('./mongo');
const { ensureInstallationKey, ensureKeyFile, ensureSecrets } = require('./secrets');

/**
 * Sets a PC up as an offline laboratory server, once — what the installer runs:
 *
 *   node setup.js --data-dir=<dir> --server-root=<bundle> --mongod=<mongod.exe> [--node=<node.exe>]
 *                 --tenant-id=<24 hex> --code=<serviceCode> --name-ar=<…> --name-en=<…> --username=<owner>
 *                 [--backup-username=<second administrator>]
 *                 [--mongo-port=27117] [--api-port=5000] [--no-catalogue]
 *                 [--lan --lab-root=<lab build> [--gateway-port=8443] [--no-firewall]]
 *
 *   node setup.js --copy-of=<the cloud lab API> --data-dir=… --server-root=… --mongod=… [--node=…]
 *                 --tenant-id=<24 hex> --code=<serviceCode> --name-ar=<…> --name-en=<…>
 *
 *   node setup.js --branch-of=<the main server's lab API> --data-dir=… --server-root=… --mongod=… [--node=…]
 *                 --tenant-id=<24 hex> --code=<serviceCode> --name-ar=<…> --name-en=<…>
 *                 [--lan --lab-root=<lab build> [--gateway-port=8443] [--no-firewall]]
 *
 *   node setup.js --existing --data-dir=… --server-root=… --mongod=… [--node=…] [--lab-root=…] [--no-firewall]
 *
 * --existing CONTINUES with a laboratory whose data folder is already there
 * (D39): a Windows reinstalled while the data sat on another drive, or the
 * server installed again after an uninstall. Nothing of the laboratory is made
 * — no owner, no passwords, no backup key: its own are in the folder, and the
 * recovery sheet printed at its first installation still opens its backups.
 * Only what names the PROGRAM is rewritten to this installation's, and Windows'
 * side of it (the firewall rule of a LAN host) is put back.
 *
 * --copy-of makes this PC a BRANCH COPY of an online laboratory (D37, copy.js):
 * no owner, no passwords, no backups and no laboratory set up here — the API
 * takes all of it from the cloud once the laboratory registers the copy (This
 * PC → Working without internet). Nothing listens on the network.
 *
 * --branch-of makes this PC a BRANCH SERVER of an offline laboratory (D40,
 * branch.js): a server of its own — its own licence, backups and PCs — with
 * nothing of the laboratory set up here and no owner: the API takes the whole
 * laboratory from its main server, users and all, once the server is linked
 * with the main's Space Link and registered there (the setup window's next
 * steps). Only the recovery passphrase is asked (OFFLINE_BACKUP_PASSPHRASE).
 *
 * --lan makes this PC a LAN HOST: the gateway (gateway.js) serves the
 * laboratory to paired PCs over TLS, and Windows Firewall lets that one port
 * in, on PRIVATE networks only. Without it nothing listens on the network.
 *
 *   OFFLINE_OWNER_PASSWORD     the laboratory owner's password (at least 8)
 *   OFFLINE_BACKUP_ADMIN_PASSWORD  with --backup-username: that administrator's password (at least 8).
 *                              A second way in from the first day; an existing one keeps its password.
 *   OFFLINE_BACKUP_PASSPHRASE  the recovery passphrase that opens backups (at least 12).
 *                              Write it down: without it no backup can ever be read.
 *
 * Every step is safe to repeat: an existing configuration, secrets, database
 * users, laboratory and backup key are kept, so a setup interrupted half-way is
 * simply run again. It refuses to turn a server set up for one laboratory into
 * another (the backend's offline/init does).
 */

function flags(argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('=') || 'true');
  }
  return values;
}

/** Runs a Node script of the server bundle; resolves with its last line of output. */
function runNode(node, script, args, { cwd, env }) {
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const child = spawn(node, [script, ...args], { cwd, env, windowsHide: true });
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error((err || out).trim().split('\n').slice(-3).join('\n') || `exit ${code}`))));
  });
}

/** The gateway's firewall rule, by name — uninstall.js removes it by the same one. */
const FIREWALL_RULE = 'Space Lab Server (LAN)';

/**
 * The rule that lets the gateway's port in on PRIVATE networks only (a
 * laboratory's LAN, not a café's Wi-Fi): by PORT, never by program. It named
 * this server's Node once — as `…\Server\current\node\node.exe`, through the
 * junction an update repoints — and Windows matches a rule's program against
 * the process's REAL path (`…\versions\1.1.3\node\node.exe`), so the rule never
 * matched: every PC's connection was dropped unanswered ("the server did not
 * answer", 2026-11-17). Naming the version's own folder instead would break at
 * the next update. The port is the gateway's alone.
 *
 * @param {number} port
 * @returns {string[]} netsh's arguments
 */
const firewallRuleArgs = (port) => ['advfirewall', 'firewall', 'add', 'rule', `name=${FIREWALL_RULE}`, 'dir=in', 'action=allow', 'protocol=TCP', `localport=${port}`, 'profile=private'];

/**
 * Lets the gateway's port in (`firewallRuleArgs`). Replaces an older rule of
 * the same name — the program-bound one included — so it can be run again.
 * Needs administrator rights, which the installer and admin.js have; returns
 * what happened.
 *
 * @param {import('./config').ServerConfig} config
 */
function allowThroughFirewall(config) {
  if (process.platform !== 'win32') return 'not Windows — add a rule for the gateway port by hand';
  spawnSync('netsh', ['advfirewall', 'firewall', 'delete', 'rule', `name=${FIREWALL_RULE}`], { windowsHide: true });
  const result = spawnSync('netsh', firewallRuleArgs(config.gateway.port), { encoding: 'utf8', windowsHide: true });
  return result.status === 0
    ? `port ${config.gateway.port} allowed on private networks`
    : `could not add the rule (${(result.stdout || result.stderr).trim()}) — run this as administrator, or allow TCP ${config.gateway.port} in on private networks by hand`;
}

/**
 * A configuration for a PC set up for the first time.
 *
 * @param {Map<string, string>} values
 * @param {(name: string) => string} need
 * @returns {import('./config').ServerConfig}
 */
function newConfig(values, need) {
  return {
    ...DEFAULTS,
    serverRoot: path.resolve(need('server-root')),
    // The installer names the runtime through `current` (server/versions.js), so updates never rewrite this.
    node: values.has('node') ? path.resolve(need('node')) : process.execPath,
    mongod: { ...DEFAULTS.mongod, binary: path.resolve(need('mongod')), port: Number(values.get('mongo-port') ?? DEFAULTS.mongod.port) },
    api: { ...DEFAULTS.api, port: Number(values.get('api-port') ?? DEFAULTS.api.port) },
  };
}

/**
 * A branch copy (--copy-of, D37): the configuration, the secrets, the
 * installation's key (what the copy signs its calls to the cloud with) and
 * MongoDB with its users — and nothing of the laboratory, which the API takes
 * from the cloud. Safe to repeat, like the rest; refused over a server that
 * holds a laboratory of its own, or a copy of another one.
 *
 * @param {Map<string, string>} values
 * @param {(name: string) => string} need
 * @param {string} cloud the cloud lab API
 * @param {(line: string) => void} log
 */
async function setupCopy(values, need, cloud, log) {
  const dataDir = path.resolve(need('data-dir'));
  const where = paths(dataDir);
  const tenantId = need('tenant-id');
  const code = need('code').toLowerCase();
  const existing = fs.existsSync(where.config) ? loadServerConfig(dataDir) : null;
  if (existing?.branch?.main) throw new Error(`This PC is a branch server of ${existing.branch.code}: it cannot also be a branch copy.`);
  if (existing && !existing.copy?.cloud) throw new Error('This PC already has a laboratory server of its own: it cannot also be a branch copy.');
  if (existing && existing.copy.tenantId !== tenantId) throw new Error(`This PC is already a branch copy of ${existing.copy.code}.`);
  const config = existing ?? newConfig(values, need);
  config.programDir = values.has('program-dir') ? path.resolve(need('program-dir')) : __dirname;
  config.copy = { cloud, tenantId, code, name: values.get('name-ar') || values.get('name-en') || code };
  // The laboratory is the cloud's and is backed up there; what the branch does offline is sent to it.
  config.backup = { ...config.backup, enabled: false };
  const problems = validateServerConfig(config);
  if (problems.length) throw new Error(`The configuration cannot be used:\n - ${problems.join('\n - ')}`);
  writeServerConfig(dataDir, config);
  log(`configuration: ${where.config} (a branch copy of ${code}, from ${cloud})`);

  const secrets = ensureSecrets(where.secretsFile, log);
  ensureKeyFile(where.keyFile, log);
  ensureInstallationKey(where.installationKey, log);
  const driver = require(path.join(config.serverRoot, 'node_modules', 'mongodb'));
  const mongo = new ManagedMongo({
    binary: config.mongod.binary,
    dbPath: where.db,
    port: config.mongod.port,
    replSet: config.mongod.replSet,
    keyFile: where.keyFile,
    logFile: path.join(where.logs, 'mongod.log'),
    driver,
    secrets,
    database: config.database,
    log,
  });
  await mongo.start();
  try {
    await mongo.initialize();
    const state = fs.existsSync(where.state) ? JSON.parse(fs.readFileSync(where.state, 'utf8')) : {};
    fs.writeFileSync(where.state, JSON.stringify({ ...state, mongoInitialized: true }, null, 2));
  } finally {
    await mongo.stop();
  }
  log(`laboratory: ${code} (${tenantId}) — taken from the cloud once the laboratory registers this copy`);
  return { dataDir, config: where.config, copy: true };
}

/**
 * A branch server (--branch-of, D40): the configuration with its main server's
 * address, the network (--lan: the branch's own PCs pair with it), the
 * secrets, the installation's key — what its licence is bound to and what it
 * signs its calls to the main with — MongoDB with its users, and the backup
 * key: a branch server backs itself up, its work being its own until the main
 * has it (and for good while it works on its own). Nothing of the laboratory
 * is made: the API takes it from the main. Safe to repeat, like the rest;
 * refused over a laboratory server of its own, a branch copy, or a branch
 * server of another laboratory.
 *
 * @param {Map<string, string>} values
 * @param {(name: string) => string} need
 * @param {string} main the main server's lab API
 * @param {(line: string) => void} log
 */
async function setupBranch(values, need, main, log) {
  const passphrase = process.env.OFFLINE_BACKUP_PASSPHRASE ?? '';
  if (passphrase.length < 12) throw new Error('OFFLINE_BACKUP_PASSPHRASE must hold the recovery passphrase (at least 12 characters).');
  const dataDir = path.resolve(need('data-dir'));
  const where = paths(dataDir);
  const tenantId = need('tenant-id');
  const code = need('code').toLowerCase();
  const existing = fs.existsSync(where.config) ? loadServerConfig(dataDir) : null;
  if (existing?.copy?.cloud) throw new Error(`This PC is a branch copy of ${existing.copy.code}: it cannot also be a branch server.`);
  if (existing && !existing.branch?.main) throw new Error('This PC already has a laboratory server of its own: it cannot also be a branch server.');
  if (existing && existing.branch.tenantId !== tenantId) throw new Error(`This PC is already a branch server of ${existing.branch.code}.`);
  const config = existing ?? newConfig(values, need);
  config.programDir = values.has('program-dir') ? path.resolve(need('program-dir')) : __dirname;
  config.branch = { main, tenantId, code, name: values.get('name-ar') || values.get('name-en') || code };
  if (values.has('lan')) {
    config.gateway = {
      ...config.gateway,
      enabled: true,
      port: Number(values.get('gateway-port') ?? config.gateway.port),
      labRoot: path.resolve(need('lab-root')),
    };
  }
  const problems = validateServerConfig(config);
  if (problems.length) throw new Error(`The configuration cannot be used:\n - ${problems.join('\n - ')}`);
  writeServerConfig(dataDir, config);
  log(`configuration: ${where.config} (a branch server of ${code}, its main at ${main})`);
  if (config.gateway.enabled && !values.has('no-firewall')) log(`firewall: ${allowThroughFirewall(config)}`);

  const secrets = ensureSecrets(where.secretsFile, log);
  ensureKeyFile(where.keyFile, log);
  ensureInstallationKey(where.installationKey, log);
  const driver = require(path.join(config.serverRoot, 'node_modules', 'mongodb'));
  const mongo = new ManagedMongo({
    binary: config.mongod.binary,
    dbPath: where.db,
    port: config.mongod.port,
    replSet: config.mongod.replSet,
    keyFile: where.keyFile,
    logFile: path.join(where.logs, 'mongod.log'),
    driver,
    secrets,
    database: config.database,
    log,
  });
  await mongo.start();
  try {
    await mongo.initialize();
    const state = fs.existsSync(where.state) ? JSON.parse(fs.readFileSync(where.state, 'utf8')) : {};
    fs.writeFileSync(where.state, JSON.stringify({ ...state, mongoInitialized: true }, null, 2));
  } finally {
    await mongo.stop();
  }
  if (!fs.existsSync(where.backupKeys)) {
    await runNode(config.node, backupEntry(config.serverRoot), ['keys', `--out=${where.backupKeys}`], {
      cwd: config.serverRoot,
      env: { ...process.env, OFFLINE_BACKUP_PASSPHRASE: passphrase },
    });
    log('backups: key created — keep the recovery passphrase somewhere safe, away from this PC');
  } else {
    log('backups: key already exists — kept (the passphrase written down for it still opens every backup)');
  }
  log(`laboratory: ${code} (${tenantId}) — taken from its main server once this server is linked and registered there`);
  return { dataDir, config: where.config, branch: true };
}

/**
 * --existing (D39): the program is new — another Windows, or installed again
 * — and the laboratory is the folder's. What named the old program (the API,
 * Node, MongoDB, this script's folder, the lab build a LAN host serves) is
 * pointed at this installation's; ports, database, backups and everything else
 * are kept as they are. MongoDB is started once to prove the folder opens with
 * its own keys before the service is registered on it.
 *
 * @param {Map<string, string>} values
 * @param {(name: string) => string} need
 * @param {(line: string) => void} log
 */
async function setupExisting(values, need, log) {
  const dataDir = path.resolve(need('data-dir'));
  const where = paths(dataDir);
  if (!fs.existsSync(where.config)) throw new Error(`${dataDir} holds no laboratory server to continue with.`);
  const config = loadServerConfig(dataDir);
  if (config.copy?.cloud) throw new Error(`${dataDir} holds a branch copy of ${config.copy.code}: a copy is installed again from the cloud, not continued.`);
  if (!fs.existsSync(where.secretsFile) || !fs.existsSync(where.keyFile)) {
    throw new Error(`${dataDir} has lost its secrets (secrets\\): its database cannot be opened. Install the laboratory afresh and restore a backup.`);
  }
  const program = newConfig(values, need);
  config.serverRoot = program.serverRoot;
  config.node = program.node;
  config.mongod = { ...config.mongod, binary: program.mongod.binary };
  config.programDir = values.has('program-dir') ? path.resolve(need('program-dir')) : __dirname;
  if (config.gateway.enabled) config.gateway = { ...config.gateway, labRoot: path.resolve(need('lab-root')) };
  const problems = validateServerConfig(config);
  if (problems.length) throw new Error(`The configuration cannot be used:\n - ${problems.join('\n - ')}`);
  writeServerConfig(dataDir, config);
  log(`configuration: ${where.config} (continued — the laboratory's data as it was)`);
  if (config.gateway.enabled && !values.has('no-firewall')) log(`firewall: ${allowThroughFirewall(config)}`);

  const secrets = ensureSecrets(where.secretsFile, log);
  const driver = require(path.join(config.serverRoot, 'node_modules', 'mongodb'));
  const mongo = new ManagedMongo({
    binary: config.mongod.binary,
    dbPath: where.db,
    port: config.mongod.port,
    replSet: config.mongod.replSet,
    keyFile: where.keyFile,
    logFile: path.join(where.logs, 'mongod.log'),
    driver,
    secrets,
    database: config.database,
    log,
  });
  await mongo.start();
  try {
    // The users and the replica set are there already: this is the check that they answer.
    await mongo.initialize();
  } finally {
    await mongo.stop();
  }
  log(`laboratory: continued from ${dataDir}${fs.existsSync(where.backupKeys) ? ' — its backups open with the recovery passphrase printed when it was first installed' : ''}`);
  return { dataDir, config: where.config, existing: true };
}

async function setup(argv, log = console.log) {
  const values = flags(argv);
  const need = (name) => {
    const value = values.get(name);
    if (!value || value === 'true') throw new Error(`Missing --${name}=…`);
    return value;
  };
  const copyOf = values.has('copy-of') ? cloudAddress(values.get('copy-of')) : null;
  if (values.has('copy-of') && !copyOf) throw new Error('--copy-of must be the cloud lab API’s HTTPS address.');
  if (copyOf && values.has('lan')) throw new Error('A branch copy does not serve the network yet: leave --lan out.');
  const branchOf = values.has('branch-of') ? cloudAddress(values.get('branch-of')) : null;
  if (values.has('branch-of') && !branchOf) throw new Error('--branch-of must be the main server’s HTTPS address.');
  if (branchOf && copyOf) throw new Error('A server is a branch copy (--copy-of) or a branch server (--branch-of), never both.');
  if (values.has('existing')) {
    if (copyOf) throw new Error('--existing continues a laboratory server; a branch copy is installed with --copy-of alone.');
    if (branchOf) throw new Error('--existing continues the server whose folder it is, a branch server too; leave --branch-of out.');
    return setupExisting(values, need, log);
  }
  const owner = process.env.OFFLINE_OWNER_PASSWORD ?? '';
  const passphrase = process.env.OFFLINE_BACKUP_PASSPHRASE ?? '';
  if (copyOf) return setupCopy(values, need, copyOf, log);
  if (branchOf) return setupBranch(values, need, branchOf, log);
  if (owner.length < 8) throw new Error('OFFLINE_OWNER_PASSWORD must hold the owner’s password (at least 8 characters).');
  if (passphrase.length < 12) throw new Error('OFFLINE_BACKUP_PASSPHRASE must hold the recovery passphrase (at least 12 characters).');
  const backupUsername = values.has('backup-username') ? need('backup-username') : null;
  const backupPassword = process.env.OFFLINE_BACKUP_ADMIN_PASSWORD ?? '';
  if (backupUsername && backupPassword.length < 8) throw new Error('OFFLINE_BACKUP_ADMIN_PASSWORD must hold the backup administrator’s password (at least 8 characters).');

  const dataDir = path.resolve(need('data-dir'));
  const where = paths(dataDir);
  const config = fs.existsSync(where.config) ? loadServerConfig(dataDir) : newConfig(values, need);
  if (config.copy?.cloud) throw new Error(`This PC is a branch copy of ${config.copy.code}: it cannot be set up as a laboratory server of its own.`);
  if (config.branch?.main) throw new Error(`This PC is a branch server of ${config.branch.code}: it cannot be set up as a laboratory server of its own.`);
  // Through the `current` junction when the installer says so (server/versions.js): Node resolves
  // the junction in __dirname, and a version's own folder is gone once an update prunes it.
  config.programDir = values.has('program-dir') ? path.resolve(need('program-dir')) : __dirname;
  if (values.has('lan')) {
    config.gateway = {
      ...config.gateway,
      enabled: true,
      port: Number(values.get('gateway-port') ?? config.gateway.port),
      labRoot: path.resolve(need('lab-root')),
    };
  }
  const problems = validateServerConfig(config);
  if (problems.length) throw new Error(`The configuration cannot be used:\n - ${problems.join('\n - ')}`);
  writeServerConfig(dataDir, config);
  log(`configuration: ${where.config}`);
  if (config.gateway.enabled && !values.has('no-firewall')) log(`firewall: ${allowThroughFirewall(config)}`);

  const secrets = ensureSecrets(where.secretsFile, log);
  ensureKeyFile(where.keyFile, log);
  ensureInstallationKey(where.installationKey, log);
  const driver = require(path.join(config.serverRoot, 'node_modules', 'mongodb'));
  const mongo = new ManagedMongo({
    binary: config.mongod.binary,
    dbPath: where.db,
    port: config.mongod.port,
    replSet: config.mongod.replSet,
    keyFile: where.keyFile,
    logFile: path.join(where.logs, 'mongod.log'),
    driver,
    secrets,
    database: config.database,
    log,
  });

  await mongo.start();
  try {
    await mongo.initialize();
    const state = fs.existsSync(where.state) ? JSON.parse(fs.readFileSync(where.state, 'utf8')) : {};
    fs.writeFileSync(where.state, JSON.stringify({ ...state, mongoInitialized: true }, null, 2));

    // Everything the laboratory's setup needs, said here: an installed server has
    // no .env for load-env.ts to find (and must not take one from wherever it
    // runs) — without the profile it would start as the cloud, Redis and all.
    const env = {
      ...process.env,
      DEPLOYMENT_PROFILE: 'offline',
      JWT_SECRET: secrets.jwtSecret,
      MONGO_URI: mongo.rootUri(),
      NODE_ENV: 'production',
      OFFLINE_OWNER_PASSWORD: owner,
      OFFLINE_BACKUP_ADMIN_PASSWORD: backupPassword,
      WA_GATEWAY_URL: '',
    };
    await runNode(
      config.node,
      initEntry(config.serverRoot),
      [
        `--tenant-id=${need('tenant-id')}`, `--code=${need('code')}`, `--name-ar=${need('name-ar')}`, `--name-en=${need('name-en')}`, `--username=${need('username')}`,
        ...(backupUsername ? [`--backup-username=${backupUsername}`] : []),
        ...(values.has('no-catalogue') ? ['--no-catalogue'] : []),
      ],
      { cwd: config.serverRoot, env },
    );
    log(`laboratory: ${need('code').toLowerCase()} (${need('tenant-id')})`);

    if (!fs.existsSync(where.backupKeys)) {
      await runNode(config.node, backupEntry(config.serverRoot), ['keys', `--out=${where.backupKeys}`], {
        cwd: config.serverRoot,
        env: { ...process.env, OFFLINE_BACKUP_PASSPHRASE: passphrase },
      });
      log('backups: key created — keep the recovery passphrase somewhere safe, away from this PC');
    } else {
      log('backups: key already exists — kept (the passphrase written down for it still opens every backup)');
    }
  } finally {
    await mongo.stop();
  }
  return { dataDir, config: where.config };
}

if (require.main === module) {
  setup(process.argv.slice(2)).then(
    (result) => console.log(JSON.stringify({ ok: true, ...result })),
    (error) => {
      console.error(JSON.stringify({ ok: false, error: error.message }));
      process.exit(1);
    },
  );
}

module.exports = { setup, allowThroughFirewall, firewallRuleArgs, FIREWALL_RULE };
