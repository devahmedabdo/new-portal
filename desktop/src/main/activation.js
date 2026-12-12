// @ts-check
'use strict';

/**
 * Online activation of a laboratory's server, from the desktop app — the
 * "serial key" flow (admin API `/activation`, see its licences FRONTEND.md):
 *
 *   1. identify   the key the laboratory typed → which laboratory, and the
 *                 setup key its server is installed with
 *   2. (the server is installed, as from a setup key)
 *   3. activate   sign in to the new server as its owner, take its activation
 *                 request, send it with the key to the platform, install the
 *                 licence that comes back
 *
 * No internet at step 3 is not a failed installation: the server is there,
 * read-only until a licence is installed by hand (lab app → Licence).
 *
 * Pure apart from `fetch`, which is passed in, so every path is testable.
 */

// The platform's address is shared with the server, which asks it for newer licences.
const { PLATFORM_API, platformApi } = require('../shared/platform');

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Taking the platform library at activation: a download with pictures, then a whole catalogue imported. */
const LIBRARY_TIMEOUT_MS = 300_000;

/**
 * Whether `text` is an activation key — `SLK-…`, forgiven as the platform
 * forgives it (case, spaces, dashes, the prefix, O for 0, I/L for 1). A setup
 * key (base64url JSON) is not one.
 *
 * @param {string} text
 */
function isActivationKey(text) {
  const raw = String(text ?? '').trim();
  const body = raw
    .toUpperCase()
    .replace(/^SLK/, '')
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  // A setup key (base64url JSON of id, code and name) is far longer than 25.
  return body.length === 25 && [...body].every((char) => ALPHABET.includes(char));
}

/**
 * @typedef {{ ok: true, status: number, body: any } | { ok: false, status: number, body: any }} Answer
 * @typedef {(url: string, init?: RequestInit) => Promise<Response>} Fetch
 */

/**
 * @param {Fetch} fetchImpl
 * @param {string} url
 * @param {{ method?: string, body?: unknown, token?: string, timeoutMs?: number }} [options]
 * @returns {Promise<Answer>}
 */
async function call(fetchImpl, url, { method = 'GET', body, token, timeoutMs = 20_000 } = {}) {
  const response = await fetchImpl(url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  // Some answers come wrapped as { success, data }.
  const value = json && typeof json === 'object' && 'data' in json && 'success' in json ? json.data : json;
  return { ok: response.ok, status: response.status, body: value };
}

/** Why the platform refused a key, as the admin API names it — or `unreachable`. */
const reasonOf = (/** @type {Answer} */ answer) => String(answer.body?.errors?.key ?? (answer.status === 0 ? 'unreachable' : `http-${answer.status}`));

/**
 * Which laboratory a key is for.
 *
 * @param {{ key: string, fetchImpl: Fetch, platform: string }} input
 * @returns {Promise<{ ok: true, laboratory: { id: string, code: string, name: { ar: string, en: string } }, setupKey: string, edition: string, expires: string | null } | { ok: false, reason: string, message?: string }>}
 */
async function identify({ key, fetchImpl, platform }) {
  let answer;
  try {
    answer = await call(fetchImpl, `${platform}/activation/identify`, { method: 'POST', body: { key } });
  } catch (error) {
    return { ok: false, reason: 'unreachable', message: /** @type {Error} */ (error).message };
  }
  if (!answer.ok) return { ok: false, reason: reasonOf(answer), message: answer.body?.message };
  const { laboratory, setupKey, edition, expires } = answer.body ?? {};
  if (!laboratory?.id || !setupKey) return { ok: false, reason: 'bad-answer' };
  return { ok: true, laboratory, setupKey, edition, expires: expires ?? null };
}

/**
 * Licenses the server just installed on this PC: signs in as its owner, takes
 * its activation request, has the platform turn it and the key into a licence,
 * and installs that. Waits for the server to answer first — a service just
 * installed takes a while.
 *
 * @param {{
 *   key: string,
 *   laboratory: { code: string },
 *   username: string,
 *   password: string,
 *   localApi: string,
 *   platform: string,
 *   fetchImpl: Fetch,
 *   waitMs?: number,
 *   sleep?: (ms: number) => Promise<void>,
 * }} input
 * @returns {Promise<{ ok: true, library: { outcome: string, reason?: string, [key: string]: unknown } } | { ok: false, step: 'server' | 'sign-in' | 'request' | 'activate' | 'install', reason: string, message?: string }>}
 */
async function activateInstalled(input) {
  const { key, laboratory, username, password, localApi, platform, fetchImpl } = input;
  const sleep = input.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const waitMs = input.waitMs ?? 120_000;

  let up = false;
  for (let waited = 0; waited <= waitMs && !up; waited += 2000) {
    try {
      up = (await call(fetchImpl, `${localApi}/health`, { timeoutMs: 3000 })).status < 500;
    } catch {
      up = false;
    }
    if (!up) await sleep(2000);
  }
  if (!up) return { ok: false, step: 'server', reason: 'not-answering' };

  try {
    const login = await call(fetchImpl, `${localApi}/auth/login`, { method: 'POST', body: { serviceCode: laboratory.code, username, password } });
    const token = login.body?.access_token;
    if (!token) return { ok: false, step: 'sign-in', reason: `http-${login.status}` };

    const request = await call(fetchImpl, `${localApi}/license/activation-request`, { token });
    if (!request.ok || !request.body?.installation) return { ok: false, step: 'request', reason: `http-${request.status}` };

    let licensed;
    try {
      licensed = await call(fetchImpl, `${platform}/activation/activate`, { method: 'POST', body: { key, request: request.body }, timeoutMs: 30_000 });
    } catch (error) {
      return { ok: false, step: 'activate', reason: 'unreachable', message: /** @type {Error} */ (error).message };
    }
    if (!licensed.ok || typeof licensed.body?.file !== 'string') return { ok: false, step: 'activate', reason: reasonOf(licensed), message: licensed.body?.message };

    const installed = await call(fetchImpl, `${localApi}/license`, { method: 'POST', token, body: { license: licensed.body.file } });
    if (!installed.ok) return { ok: false, step: 'install', reason: `http-${installed.status}`, message: installed.body?.message };

    // The platform library (D30): the laboratory takes the catalogue and the report designs its
    // supplier curates — and, still being the seed it shipped with, the platform's whole catalogue
    // in the seed's place. Not a failed activation when it cannot: the seed is there, and
    // "Update the library" takes it later.
    let library;
    try {
      const taken = await call(fetchImpl, `${localApi}/catalogue/library/refresh`, { method: 'POST', token, body: { fresh: true }, timeoutMs: LIBRARY_TIMEOUT_MS });
      library = taken.ok && taken.body ? taken.body : { outcome: 'failed', reason: `http-${taken.status}` };
    } catch (error) {
      library = { outcome: 'failed', reason: 'unreachable', message: /** @type {Error} */ (error).message };
    }
    return { ok: true, library };
  } catch (error) {
    return { ok: false, step: 'server', reason: 'error', message: /** @type {Error} */ (error).message };
  }
}

/**
 * Licenses a BRANCH SERVER just installed on this PC (D40) — with nobody to
 * sign in as: its users are the main's, and arrive with the laboratory once it
 * is linked and registered. Its API answers this PC alone for its own signed
 * request (`GET /branch/activation-request`) and for installing what the
 * platform answers (`POST /branch/license`). Waits for the server first — its
 * `/health` says 503 until it holds the laboratory, so `/branch` is the sign.
 *
 * @param {{
 *   key: string,
 *   localApi: string,
 *   platform: string,
 *   fetchImpl: Fetch,
 *   waitMs?: number,
 *   sleep?: (ms: number) => Promise<void>,
 * }} input
 * @returns {Promise<{ ok: true, branch: any } | { ok: false, step: 'server' | 'request' | 'activate' | 'install', reason: string, message?: string }>}
 */
async function activateBranch(input) {
  const { key, localApi, platform, fetchImpl } = input;
  const sleep = input.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const waitMs = input.waitMs ?? 120_000;

  let up = false;
  for (let waited = 0; waited <= waitMs && !up; waited += 2000) {
    try {
      up = (await call(fetchImpl, `${localApi}/branch`, { timeoutMs: 3000 })).ok;
    } catch {
      up = false;
    }
    if (!up) await sleep(2000);
  }
  if (!up) return { ok: false, step: 'server', reason: 'not-answering' };

  try {
    const request = await call(fetchImpl, `${localApi}/branch/activation-request`);
    if (!request.ok || !request.body?.installation) return { ok: false, step: 'request', reason: `http-${request.status}` };

    let licensed;
    try {
      licensed = await call(fetchImpl, `${platform}/activation/activate`, { method: 'POST', body: { key, request: request.body }, timeoutMs: 30_000 });
    } catch (error) {
      return { ok: false, step: 'activate', reason: 'unreachable', message: /** @type {Error} */ (error).message };
    }
    if (!licensed.ok || typeof licensed.body?.file !== 'string') return { ok: false, step: 'activate', reason: reasonOf(licensed), message: licensed.body?.message };

    const installed = await call(fetchImpl, `${localApi}/branch/license`, { method: 'POST', body: { license: licensed.body.file } });
    if (!installed.ok) return { ok: false, step: 'install', reason: String(installed.body?.errors?.license ?? `http-${installed.status}`), message: installed.body?.message };
    return { ok: true, branch: installed.body };
  } catch (error) {
    return { ok: false, step: 'server', reason: 'error', message: /** @type {Error} */ (error).message };
  }
}

module.exports = { PLATFORM_API, platformApi, isActivationKey, identify, activateInstalled, activateBranch };
