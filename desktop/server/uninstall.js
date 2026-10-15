// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const { paths, writeAtomic } = require('./config');
const { backupBeforeUpdate, serviceController } = require('./update');
const { layout, readState } = require('./versions');

/**
 * Removes the laboratory server's PROGRAM from this PC and keeps its DATA —
 * run elevated:
 *
 *   node uninstall.js [--install-root=C:\Program Files\SpaceLab\Server] [--data-dir=C:\ProgramData\SpaceLab\server]
 *                     [--no-backup] [--no-service] [--out=<file>] [--log=<file>]
 *
 *   1. a last backup, while the server still runs (backups\before-uninstall;
 *      refused to go on without one unless --no-backup is said);
 *   2. the service stopped and unregistered;
 *   3. the network rule removed;
 *   4. status.json says the server is uninstalled, so the desktop app offers
 *      to install it again rather than reporting a server that is gone;
 *   5. the program folder deleted — by a detached `cmd` a few seconds after
 *      this exits when it runs from inside that folder (Windows will not delete
 *      a running node.exe), at once otherwise.
 *
 * The data folder is never touched: the database, the pictures, the backups,
 * the licence and the secrets all stay. Installing again over it brings the
 * same laboratory back, with its owner's password and recovery passphrase as
 * they were.
 */

const DEFAULT_ROOT = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'SpaceLab', 'Server');
const DEFAULT_DATA = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SpaceLab', 'server');
const FIREWALL_RULE = 'Space Lab Server (LAN)';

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
 * The command that deletes the program folder a few seconds after this process
 * exits: `cmd /s /c "…"` with the arguments passed verbatim, so a path with
 * spaces (C:Program Files…) survives Node's own quoting.
 *
 * @param {string} root
 * @param {number} [seconds]
 */
function removalCommand(root, seconds = 3) {
  return ['/d', '/s', '/c', `"ping -n ${seconds + 1} 127.0.0.1 >nul & rmdir /s /q "${root}""`];
}

/** Whether `inner` lies inside `outer` (case-insensitively, as Windows paths do). */
const inside = (/** @type {string} */ inner, /** @type {string} */ outer) => path.resolve(inner).toLowerCase().startsWith(path.resolve(outer).toLowerCase() + path.sep);

/**
 * @param {{
 *   argv: string[], log?: (line: string) => void,
 *   exec?: (file: string, args: string[]) => { status: number | null, stdout?: string, stderr?: string },
 *   controller?: import('./update').Controller,
 * }} options
 */
async function uninstall({ argv, log = console.log, exec = (file, args) => spawnSync(file, args, { encoding: 'utf8', windowsHide: true }), controller }) {
  const values = flags(argv);
  const root = path.resolve(values.get('install-root') ?? DEFAULT_ROOT);
  const dataDir = path.resolve(values.get('data-dir') ?? DEFAULT_DATA);
  const where = layout(root);
  if (!fs.existsSync(where.state) && !fs.existsSync(where.current)) throw new Error(`No laboratory server is installed in ${root}.`);
  const version = readState(root).current;

  let backup = null;
  if (!values.has('no-backup')) {
    try {
      backup = backupBeforeUpdate({ root, dataDir, label: `${version ?? 'unknown'}-${Date.now()}`, folder: 'before-uninstall' });
      log(`backed up: ${backup}`);
    } catch (error) {
      throw new Error(`The last backup failed, so nothing was removed: ${/** @type {Error} */ (error).message} (pass --no-backup to remove without one).`);
    }
  }

  if (!values.has('no-service')) {
    await (controller ?? serviceController()).stop();
    const exe = path.join(root, 'SpaceLabServer.exe');
    const result = fs.existsSync(exe) ? exec(exe, ['uninstall']) : exec('sc.exe', ['delete', 'SpaceLabServer']);
    const said = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    if (result.status !== 0 && !/does not exist|not installed|1060/i.test(said)) throw new Error(`The service could not be unregistered: ${said.trim()}`);
    log('service: removed');
  }

  const rule = exec('netsh', ['advfirewall', 'firewall', 'delete', 'rule', `name=${FIREWALL_RULE}`]);
  log(rule.status === 0 ? 'network rule: removed' : 'network rule: none');

  if (fs.existsSync(dataDir)) {
    writeAtomic(paths(dataDir).status, JSON.stringify({ state: 'uninstalled', at: new Date().toISOString(), version }, null, 2));
  }

  let removal;
  if (inside(__dirname, root)) {
    // This very node.exe lives there: hand the deletion to cmd, which waits for it to exit.
    spawn('cmd.exe', removalCommand(root), { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
    removal = 'after-exit';
  } else {
    // The junction first, by itself: a recursive delete must never walk through it.
    try {
      fs.unlinkSync(where.current);
    } catch {
      // not there
    }
    fs.rmSync(root, { recursive: true, force: true });
    removal = 'done';
  }
  log(`program folder: ${removal === 'done' ? 'removed' : 'removed when this exits'} — data kept in ${dataDir}`);
  return { removed: root, removal, version, dataKept: dataDir, backup };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const option = (/** @type {string} */ name) => argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const out = option('out');
  const logFile = option('log');
  const log = (/** @type {string} */ line) => {
    console.log(line);
    if (logFile) fs.appendFileSync(logFile, line + '\n');
  };
  const finish = (/** @type {object} */ result, /** @type {number} */ code) => {
    if (out) fs.writeFileSync(out, JSON.stringify(result));
    (code ? console.error : console.log)(JSON.stringify(result));
    process.exit(code);
  };
  uninstall({ argv, log }).then(
    (result) => finish(result, 0),
    (error) => finish({ error: /** @type {Error} */ (error).message }, 1),
  );
}

module.exports = { uninstall, removalCommand, FIREWALL_RULE };
