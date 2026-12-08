// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const { backupEntry, loadServerConfig, paths } = require('./config');
const { getHealth } = require('./local-http');
const { MANIFEST, hashFile, runningFromBundle, verifyBundle } = require('./bundle');
const { bundledMongod, bundledRuntime, ensureMongodRuns, mongoChangeProblem, runsBundledMongo } = require('./mongodb');
const { installVersion, layout, pruneVersions, readState, record, relayVersion, switchTo } = require('./versions');
const { defaultDataDir } = require('./data-location');

/**
 * Updating — and if need be rolling back — the laboratory server:
 *
 *   node update.js apply    --bundle=<folder> [--install-root=<dir>] [--data-dir=<dir>]
 *                           [--service=SpaceLabServer] [--health-timeout=180] [--no-backup]
 *   node update.js rollback [--install-root=<dir>] [--data-dir=<dir>] [--service=SpaceLabServer]
 *   node update.js status   [--install-root=<dir>]
 *
 * Every command also takes `--out=<file>` (the outcome as one JSON object, or
 * `{ error }`) and `--log=<file>` (the progress, a line at a time): what the
 * desktop app reads, since it runs this elevated and sees none of its output
 * (D29). An updater from before them (1.1.0 and older) ignores both.
 *
 * Needs administrator rights (the program folder and the service). `apply`:
 *
 *   1. verifies the bundle and installs it BESIDE the running version — the
 *      laboratory keeps working meanwhile;
 *   2. backs the laboratory up with the version that wrote its data, into
 *      backups\before-update (never pruned): the way back for the data, should
 *      a new version change something an older one cannot read;
 *   3. stops the service, points `current` at the new version, starts it;
 *   4. waits for the new version to say it is healthy — its own version in
 *      status.json AND 200 from /health — and if it does not within the time
 *      allowed, stops it, points `current` back, starts the old one and says so.
 *
 * A version carrying another MongoDB release than the running one is refused
 * before anything stops unless the data's compatibility version allows it
 * (server/mongodb.js): one release ahead at most, and never back past a raise.
 *
 * Nothing in the data folder is replaced by an update; only the program is.
 * `rollback` goes back to the previous version by hand (the data stays as the
 * newer version left it — restore the before-update backup if it must not).
 */

const SERVICE = 'SpaceLabServer';
const DEFAULT_ROOT = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'SpaceLab', 'Server');

/**
 * @typedef {{ start(): Promise<void>, stop(): Promise<void> }} Controller
 */

/**
 * The Windows service (WinSW, `winsw/SpaceLabServer.xml`), through sc.exe.
 * `stop` waits for STOPPED: WinSW gives the supervisor up to 90 s to close the
 * API and shut MongoDB down by command.
 *
 * @param {string} name
 * @returns {Controller}
 */
function serviceController(name = SERVICE) {
  const sc = (/** @type {string[]} */ args) => spawnSync('sc.exe', args, { encoding: 'utf8', windowsHide: true });
  const state = () => /STATE\s*:\s*\d+\s+(\w+)/.exec(sc(['query', name]).stdout ?? '')?.[1] ?? 'UNKNOWN';
  const until = async (/** @type {string} */ wanted, /** @type {number} */ ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (state() === wanted) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`The service did not reach ${wanted} (it is ${state()}).`);
  };
  return {
    async stop() {
      if (state() === 'STOPPED') return;
      sc(['stop', name]);
      await until('STOPPED', 150_000);
    },
    async start() {
      if (state() === 'RUNNING') return;
      const result = sc(['start', name]);
      if (result.status !== 0 && !/already been started/i.test(result.stdout ?? '')) throw new Error(`The service would not start: ${(result.stdout || result.stderr).trim()}`);
      await until('RUNNING', 60_000);
    },
  };
}

/**
 * The server run as a child of this process — exactly what the service runs
 * (`current\node\node.exe current\server\main.js`), for tests and for a PC
 * where it is started by hand.
 *
 * @param {string} root
 * @param {string} dataDir
 * @returns {Controller & { child: import('node:child_process').ChildProcess | null }}
 */
function childController(root, dataDir) {
  const where = layout(root);
  /** @type {Controller & { child: import('node:child_process').ChildProcess | null }} */
  const controller = {
    child: null,
    async start() {
      const node = path.join(where.current, 'node', 'node.exe');
      const child = spawn(fs.existsSync(node) ? node : process.execPath, [path.join(where.current, 'server', 'main.js'), `--data-dir=${dataDir}`], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        windowsHide: true,
      });
      controller.child = child;
      await new Promise((resolve) => {
        child.once('message', resolve);
        child.once('exit', resolve);
      });
    },
    async stop() {
      const child = controller.child;
      controller.child = null;
      if (!child || child.exitCode !== null) return;
      await new Promise((resolve) => {
        child.once('exit', resolve);
        try {
          child.send('shutdown');
        } catch {
          child.kill();
        }
      });
    },
  };
  return controller;
}

/**
 * Healthy, and the expected version: status.json names it (the supervisor
 * reads its own bundle's manifest) and the API answers 200 on /health.
 *
 * @param {{ dataDir: string, port: number, version: string, timeoutMs: number }} options
 */
async function waitHealthy({ dataDir, port, version, timeoutMs }) {
  const end = Date.now() + timeoutMs;
  let last = 'no answer';
  while (Date.now() < end) {
    try {
      const status = JSON.parse(fs.readFileSync(paths(dataDir).status, 'utf8'));
      if (status.version !== version) last = `status.json says version ${status.version ?? 'none'}`;
      else {
        // node:http, not fetch(): see local-http.js — a fetch() settled just before
        // process.exit() aborts Node on Windows, which is how an update used to end.
        const health = await getHealth(port);
        if (health?.status === 200) return { ok: true };
        last = health ? `/health answered ${health.status}` : 'no answer';
      }
    } catch (error) {
      last = /** @type {Error} */ (error).message;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { ok: false, reason: last };
}

/**
 * The laboratory backed up by the version that wrote it, before anything
 * changes: into backups\before-update, which the nightly pruning never
 * touches. Needs the running server's database (the service is up).
 *
 * @param {{ root: string, dataDir: string, label: string }} options
 */
function backupBeforeUpdate({ root, dataDir, label, folder = 'before-update' }) {
  const config = loadServerConfig(dataDir);
  const where = paths(dataDir);
  if (!fs.existsSync(where.backupKeys)) throw new Error('Backups are not set up on this server; this starts from a backup (or pass --no-backup knowingly).');
  const secrets = JSON.parse(fs.readFileSync(where.secretsFile, 'utf8'));
  const uri = `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${config.mongod.port}/${config.database}?replicaSet=${config.mongod.replSet}&authSource=admin`;
  const out = path.join(where.backups, folder, label);
  const result = spawnSync(config.node, [backupEntry(config.serverRoot), 'create', `--keys=${where.backupKeys}`, `--out=${out}`, `--uploads=${where.uploads}`], {
    cwd: config.serverRoot,
    env: { ...process.env, MONGO_URI: uri },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`The backup before the update failed: ${scriptFailure(result)}`);
  return JSON.parse(result.stdout.trim().split('\n').pop() ?? '{}').file ?? out;
}

/**
 * Why a script failed, in its own words. The backup tool ends on `{"error":"…"}`;
 * put into a message whole, the platform's error log took it for a quoted value and
 * kept `{"…":"…"}` — an update that failed on 2026-11-30 never said why. A line that
 * is not that JSON (a crash's stack) is kept as it is.
 *
 * @param {{ status: number | null, stdout?: string | null, stderr?: string | null, error?: Error }} result
 */
function scriptFailure(result) {
  if (result.error) return result.error.message;
  const last = (String(result.stderr || result.stdout || '').trim().split(/\r?\n/).pop() ?? '').trim();
  try {
    const parsed = JSON.parse(last);
    if (parsed && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // Not JSON: the line itself says what happened.
  }
  return last || `exit code ${result.status}`;
}

/**
 * @param {{
 *   bundleDir: string, root: string, dataDir: string, controller: Controller,
 *   trust?: { keys?: Record<string, string>, allowUnsigned?: boolean },
 *   healthTimeoutMs?: number, backup?: boolean, log?: (line: string) => void,
 *   fcv?: () => Promise<string>, mongodCheck?: typeof ensureMongodRuns,
 *   firewall?: ((config: import('./config').ServerConfig) => string) | null,
 * }} options `fcv`: the data's compatibility version, read from the running server unless given (tests);
 *   `mongodCheck`: that the new version's mongod starts here (tests give a stand-in);
 *   `firewall`: lays a LAN host's rule down again once the new version is kept (the CLI: setup.js's)
 */
async function applyUpdate({ bundleDir, root, dataDir, controller, trust = {}, healthTimeoutMs = 180_000, backup = true, log = () => undefined, fcv, mongodCheck = ensureMongodRuns, firewall = null }) {
  const { version } = await installVersion(bundleDir, root, trust);
  const before = readState(root);
  const from = before.current;
  if (from === version) return { ok: true, from, to: version, unchanged: true };
  log(`installed ${version} beside ${from ?? '(none)'}`);
  const refused = await mongoChangeProblem({ dataDir, currentDir: layout(root).current, targetDir: layout(root).version(version), ...(fcv ? { fcv } : {}) });
  if (refused) throw new Error(refused);
  // A newer MongoDB may need a newer Visual C++ runtime: in place before anything stops.
  const target = layout(root).version(version);
  if (runsBundledMongo(loadServerConfig(dataDir)) && bundledMongod(target)) {
    mongodCheck({ mongod: /** @type {string} */ (bundledMongod(target)), redist: bundledRuntime(target), log });
  }

  const backupFile = backup && from ? backupBeforeUpdate({ root, dataDir, label: `${from}-to-${version}-${Date.now()}` }) : null;
  if (backupFile) log(`backed up: ${backupFile}`);

  const port = loadServerConfig(dataDir).api.port;
  await controller.stop();
  switchTo(root, version, 'update');
  log(`switched to ${version}; starting`);
  await controller.start();
  const health = await waitHealthy({ dataDir, port, version, timeoutMs: healthTimeoutMs });
  if (health.ok) {
    record(root, { at: new Date().toISOString(), event: 'kept', version, from });
    const removed = await pruneVersions(root);
    log(`${version} is healthy${removed.length ? `; removed ${removed.join(', ')}` : ''}`);
    // A LAN host's firewall rule laid down again, by port: one made before 1.1.4 named the program
    // through `current`, which Windows never matched — every PC's connection dropped (setup.js).
    const config = loadServerConfig(dataDir);
    if (config.gateway.enabled && firewall) log(`firewall: ${firewall(config)}`);
    return { ok: true, from, to: version, backup: backupFile };
  }

  log(`${version} did not become healthy (${health.reason}); going back to ${from}`);
  await controller.stop();
  if (!from) return { ok: false, from, to: version, rolledBack: false, reason: health.reason, backup: backupFile };
  switchTo(root, from, 'rollback', { previous: before.previous });
  record(root, { at: new Date().toISOString(), event: 'rolled-back', version, from, note: String(health.reason).slice(0, 200) });
  await controller.start();
  const back = await waitHealthy({ dataDir, port, version: from, timeoutMs: healthTimeoutMs });
  return { ok: false, from, to: version, rolledBack: true, healthyAfterRollback: back.ok, reason: health.reason, backup: backupFile };
}

/**
 * Back to the previous version, by hand.
 *
 * @param {{ root: string, dataDir: string, controller: Controller, healthTimeoutMs?: number, fcv?: () => Promise<string> }} options
 */
async function rollback({ root, dataDir, controller, healthTimeoutMs = 180_000, fcv }) {
  const state = readState(root);
  if (!state.previous) throw new Error('There is no previous version to go back to.');
  // Not past a raise of the data's compatibility version: the older MongoDB could not open it.
  const refused = await mongoChangeProblem({ dataDir, currentDir: layout(root).current, targetDir: layout(root).version(state.previous), unreadable: 'allow', ...(fcv ? { fcv } : {}) });
  if (refused) throw new Error(refused);
  const port = loadServerConfig(dataDir).api.port;
  await controller.stop();
  const { from, to } = switchTo(root, state.previous, 'rollback');
  await controller.start();
  const health = await waitHealthy({ dataDir, port, version: to, timeoutMs: healthTimeoutMs });
  return { ok: health.ok, from, to, reason: health.ok ? undefined : health.reason };
}

/**
 * The installed version laid down again from its own bundle — for program files
 * that no longer match their release, which the server then refuses to run
 * (status `damaged`, integrity.js). The same version only: the bundle must be
 * the one installed, verified like an update. The data is not touched; the
 * damaged copy is removed once the repaired one is healthy, kept otherwise.
 *
 * @param {{ bundleDir: string, root: string, dataDir: string, controller: Controller, trust?: { keys?: Record<string, string>, allowUnsigned?: boolean }, healthTimeoutMs?: number, log?: (line: string) => void }} options
 */
async function repair({ bundleDir, root, dataDir, controller, trust = {}, healthTimeoutMs = 180_000, log = () => undefined }) {
  const { current } = readState(root);
  if (!current) throw new Error('No laboratory server is installed here.');
  const checked = await verifyBundle(bundleDir, { ...trust, contents: false });
  if (!checked.ok) throw new Error(`The bundle is refused: ${checked.reason}${checked.detail ? ` (${checked.detail})` : ''}.`);
  if (checked.manifest.version !== current) {
    throw new Error(`The bundle is version ${checked.manifest.version} and the installed server ${current}: a repair lays the same version down again (another version is an update — apply).`);
  }
  // The same BUILD, too, while the installed manifest still says which: a rebuilt
  // bundle under the same version number is another release (installVersion's
  // version-clash). Only a manifest that no longer verifies leaves the version to go by.
  const installedDir = layout(root).version(current);
  const installed = await verifyBundle(installedDir, { ...trust, contents: false });
  if (installed.ok && (await hashFile(path.join(installedDir, MANIFEST))) !== (await hashFile(path.join(bundleDir, MANIFEST)))) {
    throw new Error(`This is another build of ${current} than the one installed: repair with the bundle it was installed from.`);
  }
  const port = loadServerConfig(dataDir).api.port;
  await controller.stop();
  let laid;
  try {
    laid = await relayVersion(bundleDir, root, trust);
  } catch (error) {
    await controller.start();
    throw error;
  }
  record(root, { at: new Date().toISOString(), event: 'repaired', version: current });
  log(`${current} laid down again from ${bundleDir}; starting`);
  await controller.start();
  const health = await waitHealthy({ dataDir, port, version: current, timeoutMs: healthTimeoutMs });
  if (!health.ok) return { ok: false, version: current, reason: health.reason, kept: laid.aside };
  await fs.promises.rm(laid.aside, { recursive: true, force: true }).catch(() => undefined);
  log(`${current} is healthy again`);
  return { ok: true, version: current };
}

function flags(/** @type {string[]} */ argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('=') || 'true');
  }
  return values;
}

/**
 * @param {string[]} argv
 * @param {(line: string) => void} log
 * @returns {Promise<{ code: number, result: object }>}
 */
async function main(argv, log) {
  const [command, ...rest] = argv;
  const values = flags(rest);
  const root = path.resolve(values.get('install-root') ?? DEFAULT_ROOT);
  const dataDir = path.resolve(values.get('data-dir') ?? defaultDataDir());
  const controller = values.has('no-service') ? childController(root, dataDir) : serviceController(values.get('service') ?? SERVICE);
  const timeout = Number(values.get('health-timeout') ?? 180) * 1000;
  switch (command) {
    case 'apply': {
      const bundle = values.get('bundle');
      if (!bundle) throw new Error('Missing --bundle=<folder>.');
      // Unsigned bundles only for a developer running this from a repository — never from a bundle.
      const allowUnsigned = values.has('allow-unsigned') && !runningFromBundle();
      const firewall = values.has('no-firewall') ? null : require('./setup').allowThroughFirewall;
      const result = await applyUpdate({ bundleDir: path.resolve(bundle), root, dataDir, controller, trust: { allowUnsigned }, healthTimeoutMs: timeout, backup: !values.has('no-backup'), log, firewall });
      return { code: result.ok ? 0 : 3, result };
    }
    case 'rollback': {
      const result = await rollback({ root, dataDir, controller, healthTimeoutMs: timeout });
      return { code: result.ok ? 0 : 3, result };
    }
    case 'repair': {
      const bundle = values.get('bundle');
      if (!bundle) throw new Error('Missing --bundle=<folder> (the bundle of the installed version).');
      const allowUnsigned = values.has('allow-unsigned') && !runningFromBundle();
      const result = await repair({ bundleDir: path.resolve(bundle), root, dataDir, controller, trust: { allowUnsigned }, healthTimeoutMs: timeout, log });
      return { code: result.ok ? 0 : 3, result };
    }
    case 'status':
      return { code: 0, result: readState(root) };
    default:
      throw new Error('Usage: node update.js apply|rollback|repair|status …');
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const values = flags(argv.slice(1));
  const out = values.get('out');
  const logFile = values.get('log');
  const log = (/** @type {string} */ line) => {
    console.log(line);
    if (logFile) fs.appendFileSync(logFile, `${line}\n`);
  };
  const finish = (/** @type {object} */ result, /** @type {number} */ code) => {
    if (out) fs.writeFileSync(out, JSON.stringify(result));
    (code === 1 ? console.error : console.log)(argv[0] === 'status' ? JSON.stringify(result, null, 2) : JSON.stringify(result));
    process.exit(code);
  };
  main(argv, log).then(
    ({ code, result }) => finish(result, code),
    (error) => finish({ error: /** @type {Error} */ (error).message }, 1),
  );
}

module.exports = { applyUpdate, rollback, repair, waitHealthy, serviceController, childController, backupBeforeUpdate, scriptFailure };
