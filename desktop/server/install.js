// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const { runningFromBundle } = require('./bundle');
const { bundledMongod, bundledRuntime, ensureMongodRuns } = require('./mongodb');
const { allowInteractiveStart } = require('./service-control');
const { installVersion, layout, readState, switchTo } = require('./versions');
const { defaultDataDir, isClassic, laboratoryIn, rememberDataDir, serviceDefinition } = require('./data-location');

/**
 * Installs the laboratory server on this PC for the first time, from a server
 * bundle (offline media or a download) — run elevated:
 *
 *   node <bundle>\server\install.js --bundle=<bundle folder>
 *        [--install-root=C:\Program Files\SpaceLab\Server] [--data-dir=D:\SpaceLab\server]
 *        [--winsw=<WinSW-x64.exe>] [--no-service]
 *        [--mongod=<mongod.exe>] --tenant-id=… --code=… --name-ar=… --name-en=… --username=…
 *        [--backup-username=…]
 *        [--lan] [--no-catalogue] [--mongo-port=…] [--api-port=…] [--gateway-port=…] [--no-firewall]
 *
 *   node <bundle>\server\install.js --existing --bundle=… --data-dir=<a laboratory's data folder> [--winsw=…] [--mongod=…]
 *
 *   node <bundle>\server\install.js --bundle=… [--data-dir=…] [--winsw=…] [--mongod=…]
 *        --branch-of=<the main server's lab API> --tenant-id=… --code=… --name-ar=… --name-en=… [--lan]
 *        (a BRANCH SERVER, D40: no owner — the passphrase alone)
 *
 *   OFFLINE_OWNER_PASSWORD, OFFLINE_BACKUP_ADMIN_PASSWORD, OFFLINE_BACKUP_PASSPHRASE   as for setup.js (not with --existing)
 *
 * 1. the bundle is verified and installed as the first version, `current`
 *    pointing at it (server/versions.js);
 * 2. setup.js runs from `current\`, so the configuration names `current\api`,
 *    `current\node\node.exe` and `current\lab` — and no update ever has to
 *    rewrite it;
 * 3. the service (WinSW) is registered beside the versions, runs as
 *    LocalService, and is given the data folder; then started.
 *
 * The data folder (D39, data-location.js) is the desktop app's choice — on
 * another drive than Windows' when the PC has one, so a reinstalled Windows
 * finds the laboratory there — and is recorded for every script after. With
 * --existing the folder already holds a laboratory and setup CONTINUES with it
 * (setup.js): nothing of the laboratory is made again.
 *
 * Every other setting and every later version goes through update.js.
 * MongoDB: the bundle's own (`current\mongodb\bin\mongod.exe`, through the
 * junction, so an update brings the next release with it — server/mongodb.js
 * says when it may), unless --mongod names one installed apart, which updates
 * then never change. A bundle without one needs --mongod.
 */

const DEFAULT_ROOT = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'SpaceLab', 'Server');
/** What setup.js takes and install.js passes on as it is. */
const SETUP_FLAGS = ['copy-of', 'branch-of', 'tenant-id', 'code', 'name-ar', 'name-en', 'username', 'backup-username', 'lan', 'no-catalogue', 'mongo-port', 'api-port', 'gateway-port', 'no-firewall'];

function flags(/** @type {string[]} */ argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('=') || 'true');
  }
  return values;
}

/** Runs a script with the bundle's own Node, its output shown as it comes. */
function run(/** @type {string} */ node, /** @type {string[]} */ args, /** @type {(line: string) => void} */ log) {
  return new Promise((resolve, reject) => {
    const child = spawn(node, args, { env: process.env, windowsHide: true });
    let tail = '';
    const take = (/** @type {Buffer} */ chunk) => {
      const text = chunk.toString();
      tail = (tail + text).slice(-2000);
      for (const line of text.split(/\r?\n/)) if (line.trim()) log(line);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('exit', (code) => (code === 0 ? resolve(undefined) : reject(new Error(tail.trim().split('\n').slice(-3).join('\n') || `exit ${code}`))));
  });
}

/**
 * @param {{ argv: string[], log?: (line: string) => void, trust?: { keys?: Record<string, string>, allowUnsigned?: boolean } }} options
 */
async function install({ argv, log = console.log, trust }) {
  const values = flags(argv);
  // From the desktop app, which runs this elevated and so cannot hand it
  // environment variables: the secrets in a file only this user can read,
  // taken and deleted before anything else happens.
  const secretsFile = values.get('secrets-file');
  if (secretsFile && secretsFile !== 'true') {
    let secrets;
    try {
      secrets = JSON.parse(fs.readFileSync(secretsFile, 'utf8'));
    } finally {
      fs.rmSync(secretsFile, { force: true });
    }
    if (typeof secrets?.ownerPassword === 'string') process.env.OFFLINE_OWNER_PASSWORD = secrets.ownerPassword;
    if (typeof secrets?.backupAdminPassword === 'string') process.env.OFFLINE_BACKUP_ADMIN_PASSWORD = secrets.backupAdminPassword;
    if (typeof secrets?.backupPassphrase === 'string') process.env.OFFLINE_BACKUP_PASSPHRASE = secrets.backupPassphrase;
  }
  const bundle = values.get('bundle');
  if (!bundle) throw new Error('Missing --bundle=<folder>.');
  const root = path.resolve(values.get('install-root') ?? DEFAULT_ROOT);
  const dataDir = path.resolve(values.get('data-dir') ?? defaultDataDir());
  const where = layout(root);
  if (readState(root).current) throw new Error(`The server is already installed in ${root}; later versions go through update.js.`);
  const existing = values.has('existing');
  // Refused before anything is installed: there is nothing there to continue with.
  if (existing && !laboratoryIn(dataDir)) throw new Error(`${dataDir} holds no laboratory server to continue with.`);

  // Unsigned bundles only for a developer running this from a repository — never from a bundle.
  const allowUnsigned = values.has('allow-unsigned') && !runningFromBundle();
  const { version } = await installVersion(path.resolve(bundle), root, trust ?? { allowUnsigned });
  switchTo(root, version, 'first install');
  log(`installed ${version} in ${root}`);

  const node = path.join(where.current, 'node', 'node.exe');
  const mongod = values.get('mongod') ?? (bundledMongod(where.current) ? path.join(where.current, 'mongodb', 'bin', 'mongod.exe') : null);
  if (!mongod || mongod === 'true') throw new Error('This bundle carries no MongoDB: pass --mongod=<mongod.exe> (an installed MongoDB 8.0).');
  // The bundle's own MongoDB must start on this PC before setup relies on it (the Visual C++ runtime).
  if (!values.has('mongod')) ensureMongodRuns({ mongod, redist: bundledRuntime(where.current), log });
  if (!isClassic(dataDir)) log(`data folder: ${protectDataFolder(dataDir)}`);
  const setupArgs = [
    path.join(where.current, 'server', 'setup.js'),
    `--data-dir=${dataDir}`,
    `--server-root=${path.join(where.current, 'api')}`,
    `--node=${node}`,
    `--program-dir=${path.join(where.current, 'server')}`,
    `--mongod=${mongod}`,
    // Continuing: whether the laboratory serves its network is the folder's to say, so the lab build is always named.
    ...(values.has('lan') || existing ? [`--lab-root=${path.join(where.current, 'lab')}`] : []),
    ...(existing ? ['--existing'] : []),
    ...SETUP_FLAGS.filter((name) => values.has(name) && (!existing || name === 'no-firewall')).map((name) => (values.get(name) === 'true' ? `--${name}` : `--${name}=${values.get(name)}`)),
  ];
  await run(fs.existsSync(node) ? node : process.execPath, setupArgs, log);

  if (values.has('no-service')) {
    log('service: not registered (--no-service)');
    return { version, root, dataDir, service: false, existing };
  }
  // Every script after this one finds the folder here, unless it is handed --data-dir.
  rememberDataDir(dataDir);
  const winsw = values.get('winsw');
  if (!winsw || !fs.existsSync(winsw)) throw new Error('Missing --winsw=<WinSW-x64.exe> (the service wrapper, github.com/winsw/winsw).');
  const exe = path.join(root, 'SpaceLabServer.exe');
  fs.copyFileSync(winsw, exe);
  // The service is told THIS PC's data folder, for its argument and its own logs (no update rewrites it).
  const definition = fs.readFileSync(path.join(where.current, 'server', 'winsw', 'SpaceLabServer.xml'), 'utf8');
  fs.writeFileSync(path.join(root, 'SpaceLabServer.xml'), serviceDefinition(definition, dataDir));
  // LocalService (S-1-5-19) runs the server: it needs the data folder, and only that.
  const granted = spawnSync('icacls', [dataDir, '/grant', '*S-1-5-19:(OI)(CI)M'], { encoding: 'utf8', windowsHide: true });
  if (granted.status !== 0) throw new Error(`Could not give the service its data folder: ${(granted.stdout || granted.stderr).trim()}`);
  for (const verb of ['install', 'start']) {
    const result = spawnSync(exe, [verb], { cwd: root, encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(`SpaceLabServer.exe ${verb}: ${(result.stdout || result.stderr).trim()}`);
    log(`service: ${verb}ed`);
    // The desktop app starts the server when it finds it stopped (D25): the
    // PC's users may START it — nothing more — without an administrator.
    if (verb === 'install') log(allowInteractiveStart() ? 'service: this PC’s users may start it' : 'service: could not let this PC’s users start it (the app will ask for administrator rights)');
  }
  return { version, root, dataDir, service: true, existing };
}

/**
 * The SIDs a data folder off %ProgramData% is given, by well-known SID so they
 * mean the same on any Windows — the one that made the folder, and the one
 * reinstalled over it later: administrators and SYSTEM in full, the service
 * (LocalService) to change it, the PC's users to READ it (the desktop app reads
 * `server.json` and `status.json`, unelevated). What %ProgramData% gives the
 * classic folder by inheritance; a drive's root would give every signed-in user
 * the right to change the database instead.
 */
const DATA_FOLDER_ACL = ['*S-1-5-32-544:(OI)(CI)F', '*S-1-5-18:(OI)(CI)F', '*S-1-5-19:(OI)(CI)M', '*S-1-5-32-545:(OI)(CI)RX'];

/**
 * The folder whose permissions are set: `<X>:\SpaceLab` when the data folder
 * is `<X>:\SpaceLab\server` (so the folder above it cannot be renamed away by a
 * user either), else the data folder itself.
 *
 * @param {string} dataDir
 */
function protectedFolder(dataDir) {
  const parent = path.dirname(path.resolve(dataDir));
  return path.basename(parent).toLowerCase() === 'spacelab' && path.dirname(parent) === path.parse(parent).root ? parent : path.resolve(dataDir);
}

/**
 * Makes the data folder, and cuts what it would inherit from a drive's root
 * for `DATA_FOLDER_ACL`. Before setup writes anything, so every file in it is
 * made under these; `secrets\` cuts its own again (secrets.js). Never on the
 * classic folder, which keeps what %ProgramData% gives it.
 *
 * @param {string} dataDir
 * @returns {string} what happened, for the log
 */
function protectDataFolder(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  if (process.platform !== 'win32') return `${dataDir} (not Windows: permissions left as they are)`;
  const folder = protectedFolder(dataDir);
  const result = spawnSync('icacls', [folder, '/inheritance:r', '/grant:r', ...DATA_FOLDER_ACL], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`Could not protect the data folder ${folder}: ${(result.stdout || result.stderr).trim()}`);
  return `${dataDir} (administrators, the service, and this PC's users to read)`;
}

if (require.main === module) {
  // --out=<file>: the outcome as JSON, and --log=<file>: the progress — for a
  // caller that started this elevated and cannot read its console.
  const argv = process.argv.slice(2);
  const option = (/** @type {string} */ name) => argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const out = option('out');
  const logFile = option('log');
  const log = (/** @type {string} */ line) => {
    console.log(line);
    if (logFile) fs.appendFileSync(logFile, line.replace(/(PASSWORD|PASSPHRASE)=\S+/gi, '$1=…') + '\n');
  };
  const finish = (/** @type {object} */ result, /** @type {number} */ code) => {
    if (out) fs.writeFileSync(out, JSON.stringify(result));
    (code ? console.error : console.log)(JSON.stringify(result));
    process.exit(code);
  };
  install({ argv, log }).then(
    (result) => finish(result, 0),
    (error) => finish({ error: /** @type {Error} */ (error).message }, 1),
  );
}

module.exports = { install, protectedFolder, DATA_FOLDER_ACL };
