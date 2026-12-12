// @ts-check
'use strict';

const fs = require('node:fs');
const fsPath = require('node:path');

/**
 * The branch server on this PC (D40), as the desktop app sees it — the parts
 * that are plain decisions and calls, kept apart from main.js so they can be
 * tested without Electron.
 *
 * An offline laboratory's branch runs a server of its own (server/branch.js):
 * it works on its own at every moment and syncs with the laboratory's MAIN
 * server in the background, through the main's Space Link. Its API does the
 * work (`/branch`, backend `apps/lab/src/offline/branch`); the shell carries
 * what the setup window and *This PC → Branch* ask to THIS PC's API — loopback
 * from the main process, the only place its API takes linking, registering
 * and licensing from.
 */

/** What the platform says an activation key is for, when it is a branch server's. */
const BRANCH_EDITION = 'offline-branch';

/** @param {unknown} edition */
const isBranchEdition = (edition) => edition === BRANCH_EDITION;

/**
 * The branch section of this PC's server configuration, or null when its
 * server is no branch server (or there is none).
 *
 * @param {string} dataDir the server's data folder
 * @returns {import('../../server/branch').BranchSettings | null}
 */
function readBranchSettings(dataDir) {
  try {
    const config = JSON.parse(fs.readFileSync(fsPath.join(dataDir, 'server.json'), 'utf8'));
    const branch = config?.branch;
    return branch && typeof branch.main === 'string' && branch.main && /^[0-9a-f]{24}$/.test(String(branch.tenantId)) ? branch : null;
  } catch {
    return null;
  }
}

/**
 * Everything a branch server's installation needs, checked before Windows is
 * asked for administrator rights: no owner and no passwords — its users are
 * the main's — so only MongoDB, when the media carries none.
 *
 * @param {{ mongod?: unknown }} input
 * @param {{ bundledMongo?: boolean }} [media]
 */
function branchInstallProblems(input, media = {}) {
  /** @type {Record<string, string>} */
  const problems = {};
  if (!media.bundledMongo && (typeof input.mongod !== 'string' || !/mongod\.exe$/i.test(input.mongod) || !fs.existsSync(input.mongod))) problems.mongod = 'missing';
  return problems;
}

/**
 * @typedef {{ ok: true, status: number, body: any } | { ok: false, status: number, reason: string, message?: string }} BranchAnswer
 */

/**
 * Calls this PC's `/branch…`. A refusal comes back by NAME — the server's
 * `errors.branch` (or `errors.license`), `not-branch` when this server is no
 * branch server (404), `unreachable` when it does not answer.
 *
 * @param {{ localApi: string, fetchImpl?: typeof fetch }} where
 * @param {'GET' | 'POST'} method
 * @param {string} [route] '', '/link', '/main-branches', '/register', '/sync'
 * @param {unknown} [body]
 * @param {number} [timeoutMs]
 * @returns {Promise<BranchAnswer>}
 */
async function branchCall({ localApi, fetchImpl = fetch }, method, route = '', body, timeoutMs = 30_000) {
  let response;
  try {
    response = await fetchImpl(`${localApi}/branch${route}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { ok: false, status: 0, reason: 'unreachable', message: /** @type {Error} */ (error).message };
  }
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  const value = json && typeof json === 'object' && 'data' in json && 'success' in json ? json.data : json;
  if (response.ok) return { ok: true, status: response.status, body: value };
  if (response.status === 404) return { ok: false, status: 404, reason: 'not-branch' };
  const errors = value?.errors ?? json?.errors;
  return {
    ok: false,
    status: response.status,
    reason: String(errors?.branch ?? errors?.license ?? `http-${response.status}`),
    ...(typeof value?.message === 'string' ? { message: value.message } : {}),
  };
}

/** A one-time code from the main's This PC → Space Link, as the page sends it; null when it cannot be one. @param {unknown} value */
function linkCode(value) {
  const code = typeof value === 'string' ? value.trim() : '';
  return code && code.length <= 40 ? code : null;
}

/**
 * An account of the MAIN server, used once to list its branches and to
 * register this server there — never kept. Null when it cannot be one.
 *
 * @param {unknown} value
 * @returns {{ username: string, password: string } | null}
 */
function mainAccount(value) {
  const input = /** @type {any} */ (value);
  const username = typeof input?.username === 'string' ? input.username.trim() : '';
  const password = typeof input?.password === 'string' ? input.password : '';
  return username && username.length <= 100 && password && password.length <= 200 ? { username, password } : null;
}

/** The main's branch this server is registered as: its id or its code. @param {unknown} value */
function branchChoice(value) {
  const branch = typeof value === 'string' ? value.trim() : '';
  return branch && branch.length <= 40 ? branch : null;
}

/**
 * Whether the lab window can be opened on this branch server: its users are
 * the main's and arrive with its first snapshot — until then nobody can sign
 * in, and the setup window (link, register) is where the PC is taken.
 *
 * @param {any} view the server's `GET /branch`, or null
 */
const branchHoldsLaboratory = (view) => !!view?.firstSyncedAt;

module.exports = { BRANCH_EDITION, isBranchEdition, readBranchSettings, branchInstallProblems, branchCall, linkCode, mainAccount, branchChoice, branchHoldsLaboratory };
