// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * The branch copy on this PC (D37), as the desktop app sees it — the parts
 * that are plain decisions, kept apart from main.js so they can be tested
 * without Electron.
 *
 * An ONLINE laboratory's PC may hold a copy of it (server/copy.js, the lab
 * API's `/copy`): the window shows the cloud while the cloud answers, and the
 * copy when it does not — the branch keeps registering, entering results and
 * taking payments — and goes back to the cloud once what was done is sent.
 */

/** How often an online PC with a copy looks at the cloud: the switch should not wait half a minute. */
const COPY_PROBE_EVERY_MS = 10_000;

/** A laboratory as the lab page names it for `installCopy`: id, code and name, checked. */
const LAB_ID = /^[0-9a-f]{24}$/;
const LAB_CODE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * The copy settings in this PC's server configuration, or null when its
 * server is no copy (or there is none).
 *
 * @param {string} dataDir the server's data folder
 * @returns {import('../../server/copy').CopySettings | null}
 */
function readCopySettings(dataDir) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
    const copy = config?.copy;
    return copy && typeof copy.cloud === 'string' && copy.cloud && LAB_ID.test(String(copy.tenantId)) ? copy : null;
  } catch {
    return null;
  }
}

/**
 * The laboratory the page asks a copy of, or null when it is not one.
 *
 * @param {unknown} value
 * @returns {{ id: string, code: string, name: { ar: string, en: string } } | null}
 */
function copyLaboratory(value) {
  const lab = /** @type {any} */ (value);
  if (!lab || typeof lab !== 'object') return null;
  const id = String(lab.id ?? '');
  const code = String(lab.code ?? '').trim().toLowerCase();
  if (!LAB_ID.test(id) || !LAB_CODE.test(code)) return null;
  const text = (/** @type {unknown} */ v) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');
  const ar = text(lab.name?.ar) || text(lab.name);
  const en = text(lab.name?.en) || ar;
  return { id, code, name: { ar: ar || en || code, en: en || ar || code } };
}

/**
 * Whether the copy can carry the branch now: it holds the laboratory whole
 * (it was in step once) and is not refusing (a format it does not speak, a
 * copy the laboratory removed — or replaced with another PC's: one copy per
 * branch). A copy whose week without the cloud is over still carries it, to
 * be READ: the window shows what the branch did, and the copy refuses new work.
 *
 * @param {any} view the copy's `GET /copy`
 */
function copyReady(view) {
  if (!view || view.enabled !== true || !view.firstSyncedAt) return false;
  if (view.phase === 'removed' || view.removed) return false;
  return !['format', 'other-laboratory', 'revoked', 'unknown', 'inactive'].includes(view.error?.reason);
}

/**
 * What the app does with the copy after a look at the cloud.
 *
 *   move     the cloud does not answer, the copy can carry the branch: show it
 *   finish   the window shows the cloud and the copy is still working on its
 *            own (it went on its own, or the app restarted on the cloud): bring
 *            it back to following, its work sent
 *   tell     the window shows the copy and the cloud answers again: say so once
 *   none
 *
 * @param {{ cloud: 'reachable' | 'unreachable', onCopy: boolean, view: any }} input
 * @returns {'move' | 'finish' | 'tell' | 'none'}
 */
function copyDecision({ cloud, onCopy, view }) {
  if (cloud === 'unreachable') return !onCopy && copyReady(view) ? 'move' : 'none';
  if (onCopy) return 'tell';
  return view?.phase === 'local' ? 'finish' : 'none';
}

/**
 * Calls the copy's `/copy`: this PC's lab API (from the main process: loopback,
 * which the API requires for what changes anything), or the branch's copy PC's
 * through its gateway — `localApi` its `/api`, with this PC's device
 * credential in `headers` and Chromium's pinned connection as `fetchImpl`.
 * Null when it does not answer.
 *
 * @param {{ localApi: string, fetchImpl?: typeof fetch, headers?: Record<string, string> }} where
 * @param {'GET' | 'POST'} method
 * @param {string} [route] '', '/offline', '/finish', '/registration-request', '/sync'
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
async function copyCall({ localApi, fetchImpl = fetch, headers }, method, route = '', timeoutMs = 10_000) {
  try {
    const response = await fetchImpl(`${localApi}/copy${route}`, { method, ...(headers ? { headers } : {}), signal: AbortSignal.timeout(timeoutMs) });
    if (response.status === 404) return null;
    return await response.json();
  } catch {
    return null;
  }
}

module.exports = { COPY_PROBE_EVERY_MS, copyCall, copyDecision, copyLaboratory, copyReady, readCopySettings };
