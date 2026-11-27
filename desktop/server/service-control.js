// @ts-check
'use strict';

const { spawnSync } = require('node:child_process');

/**
 * The laboratory server's Windows service (`SpaceLabServer`, WinSW — see
 * winsw/SpaceLabServer.xml), as the desktop app and the installer control it.
 *
 * The desktop app starts the server when it finds it stopped (D25): a server
 * PC opens the laboratory only once its server answers. Starting a service is
 * an administrator's right by default, so the installer lets the PC's
 * interactive users START this one service — start it, never stop, change or
 * remove it (`withInteractiveStart`). An install from before that asks Windows
 * once, and is granted it then.
 */

const SERVICE = 'SpaceLabServer';

/** @typedef {'missing' | 'stopped' | 'starting' | 'running' | 'stopping' | 'unknown'} ServiceState */
/** @typedef {(file: string, args: string[]) => { status: number | null, stdout?: string, stderr?: string, error?: Error }} Run */

/** @type {Run} */
const run = (file, args) => spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout: 20_000 });

/**
 * What `sc query` says of the service. 1060 is "no such service".
 *
 * @param {{ status: number | null, stdout?: string, error?: Error }} result
 * @returns {ServiceState}
 */
function parseQuery(result) {
  if (result.error) return 'unknown';
  if (result.status === 1060) return 'missing';
  const state = /STATE\s*:\s*\d+\s+([A-Z_]+)/.exec(result.stdout ?? '')?.[1];
  switch (state) {
    case 'RUNNING':
      return 'running';
    case 'STOPPED':
      return 'stopped';
    case 'START_PENDING':
      return 'starting';
    case 'STOP_PENDING':
      return 'stopping';
    default:
      return 'unknown';
  }
}

/** @param {Run} [exec] @returns {ServiceState} */
function serviceState(exec = run) {
  return parseQuery(exec('sc.exe', ['query', SERVICE]));
}

/**
 * Starts the service as whoever is running this. `denied` (5) when that user
 * may not — an install from before PC users were allowed to.
 *
 * @param {Run} [exec]
 * @returns {'started' | 'denied' | 'failed'}
 */
function startService(exec = run) {
  const result = exec('sc.exe', ['start', SERVICE]);
  // 1056: it is running already.
  if (result.status === 0 || result.status === 1056) return 'started';
  return result.status === 5 ? 'denied' : 'failed';
}

/**
 * Stops the service and waits until Windows says it has (an administrator's
 * right — restore.js runs elevated). `stopped` also when it was not running.
 *
 * @param {{ exec?: Run, waitMs?: number, sleep?: (ms: number) => void }} [options]
 * @returns {'stopped' | 'timeout' | 'denied' | 'missing'}
 */
function stopService({ exec = run, waitMs = 90_000, sleep = sleepSync } = {}) {
  const result = exec('sc.exe', ['stop', SERVICE]);
  if (result.status === 1060) return 'missing';
  if (result.status === 5) return 'denied';
  // 1062: it was not started.
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    const state = serviceState(exec);
    if (state === 'stopped') return 'stopped';
    if (state === 'missing') return 'missing';
    sleep(1000);
  }
  return 'timeout';
}

/** @param {number} ms */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** The service's security descriptor, as `sc sdshow` prints it — readable by any user. @param {Run} [exec] */
function serviceSddl(exec = run) {
  const result = exec('sc.exe', ['sdshow', SERVICE]);
  return result.status === 0 ? String(result.stdout ?? '').trim() : null;
}

/**
 * The descriptor with the interactive users (`IU`) allowed to START the
 * service (`RP`) — added to their entry, or a new entry if they have none.
 * Nothing else changes: not stop (`WP`), not configure, not delete.
 *
 * @param {string} sddl
 */
function withInteractiveStart(sddl) {
  const rights = (/** @type {string} */ text) => text.match(/../g) ?? [];
  let found = false;
  const updated = sddl.replace(/\(A;;([A-Z]*);;;IU\)/, (_ace, granted) => {
    found = true;
    return rights(granted).includes('RP') ? `(A;;${granted};;;IU)` : `(A;;${granted}RP;;;IU)`;
  });
  if (found) return updated;
  // No entry for them: one before the audit part (S:), or at the end.
  const ace = '(A;;LCRP;;;IU)';
  const audit = updated.indexOf('S:');
  return audit >= 0 ? `${updated.slice(0, audit)}${ace}${updated.slice(audit)}` : `${updated}${ace}`;
}

/**
 * Lets the PC's users start the service from now on — run elevated (the
 * installer is). Returns whether the descriptor now allows it.
 *
 * @param {Run} [exec]
 */
function allowInteractiveStart(exec = run) {
  const sddl = serviceSddl(exec);
  if (!sddl) return false;
  const next = withInteractiveStart(sddl);
  if (next === sddl) return true;
  return exec('sc.exe', ['sdset', SERVICE, next]).status === 0;
}

/**
 * A PowerShell script that grants the start right and starts the service —
 * for an install from before the installer granted it, run once elevated.
 * Encoded for `-EncodedCommand`, so no quoting stands between it and Windows.
 *
 * @param {string} sddl the descriptor as it is now (`serviceSddl`)
 */
function grantAndStartScript(sddl) {
  const next = withInteractiveStart(sddl).replace(/'/g, "''");
  const script = `sc.exe sdset ${SERVICE} '${next}' | Out-Null; sc.exe start ${SERVICE} | Out-Null; exit 0`;
  return Buffer.from(script, 'utf16le').toString('base64');
}

module.exports = { SERVICE, parseQuery, serviceState, startService, stopService, serviceSddl, withInteractiveStart, allowInteractiveStart, grantAndStartScript };
