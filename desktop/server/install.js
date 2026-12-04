// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const { runningFromBundle } = require('./bundle');
const { bundledMongod, bundledRuntime, ensureMongodRuns } = require('./mongodb');
const { allowInteractiveStart } = require('./service-control');
const { installVersion, layout, readState, switchTo } = require('./versions');

/**
 * Installs the laboratory server on this PC for the first time, from a server
 * bundle (offline media or a download) — run elevated:
 *
 *   node <bundle>\server\install.js --bundle=<bundle folder>
 *        [--install-root=C:\Program Files\SpaceLab\Server] [--data-dir=C:\ProgramData\SpaceLab\server]
 *        [--winsw=<WinSW-x64.exe>] [--no-service]
 *        [--mongod=<mongod.exe>] --tenant-id=… --code=… --name-ar=… --name-en=… --username=…
 *        [--backup-username=…]
 *        [--lan] [--no-catalogue] [--mongo-port=…] [--api-port=…] [--gateway-port=…] [--no-firewall]
 *
 *   OFFLINE_OWNER_PASSWORD, OFFLINE_BACKUP_ADMIN_PASSWORD, OFFLINE_BACKUP_PASSPHRASE   as for setup.js
 *
 * 1. the bundle is verified and installed as the first version, `current`
 *    pointing at it (server/versions.js);
 * 2. setup.js runs from `current\`, so the configuration names `current\api`,
 *    `current\node\node.exe` and `current\lab` — and no update ever has to
 *    rewrite it;
 * 3. the service (WinSW) is registered beside the versions, runs as
 *    LocalService, and is given the data folder; then started.
 *
 * Every other setting and every later version goes through update.js.
 * MongoDB: the bundle's own (`current\mongodb\bin\mongod.exe`, through the
 * junction, so an update brings the next release with it — server/mongodb.js
 * says when it may), unless --mongod names one installed apart, which updates
 * then never change. A bundle without one needs --mongod.
 */

const DEFAULT_ROOT = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'SpaceLab', 'Server');
const DEFAULT_DATA = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SpaceLab', 'server');
/** What setup.js takes and install.js passes on as it is. */
const SETUP_FLAGS = ['copy-of', 'tenant-id', 'code', 'name-ar', 'name-en', 'username', 'backup-username', 'lan', 'no-catalogue', 'mongo-port', 'api-port', 'gateway-port', 'no-firewall'];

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
  const dataDir = path.resolve(values.get('data-dir') ?? DEFAULT_DATA);
  const where = layout(root);
  if (readState(root).current) throw new Error(`The server is already installed in ${root}; later versions go through update.js.`);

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
  const setupArgs = [
    path.join(where.current, 'server', 'setup.js'),
    `--data-dir=${dataDir}`,
    `--server-root=${path.join(where.current, 'api')}`,
    `--node=${node}`,
    `--program-dir=${path.join(where.current, 'server')}`,
    `--mongod=${mongod}`,
    ...(values.has('lan') ? [`--lab-root=${path.join(where.current, 'lab')}`] : []),
    ...SETUP_FLAGS.filter((name) => values.has(name)).map((name) => (values.get(name) === 'true' ? `--${name}` : `--${name}=${values.get(name)}`)),
  ];
  await run(fs.existsSync(node) ? node : process.execPath, setupArgs, log);

  if (values.has('no-service')) {
    log('service: not registered (--no-service)');
    return { version, root, dataDir, service: false };
  }
  const winsw = values.get('winsw');
  if (!winsw || !fs.existsSync(winsw)) throw new Error('Missing --winsw=<WinSW-x64.exe> (the service wrapper, github.com/winsw/winsw).');
  const exe = path.join(root, 'SpaceLabServer.exe');
  fs.copyFileSync(winsw, exe);
  fs.copyFileSync(path.join(where.current, 'server', 'winsw', 'SpaceLabServer.xml'), path.join(root, 'SpaceLabServer.xml'));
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
  return { version, root, dataDir, service: true };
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

module.exports = { install };
