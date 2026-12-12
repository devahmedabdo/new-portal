'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { PLATFORM_API, activateBranch, activateInstalled, identify, isActivationKey, platformApi } = require('../src/main/activation');

const PLATFORM = 'https://platform.test/api';
const LOCAL = 'http://127.0.0.1:5000';
const KEY = 'SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81';

/** A fetch that answers by "METHOD url", and records what it was asked. */
function fakeFetch(/** @type {Record<string, (body: any, init: any) => { status: number, json?: unknown } | Error>} */ routes) {
  /** @type {{ method: string, url: string, body: any, auth: string | undefined }[]} */
  const calls = [];
  const fetchImpl = async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body, auth: init.headers?.authorization });
    const route = routes[`${method} ${url}`];
    if (!route) return new Response('{}', { status: 404 });
    const answer = route(body, init);
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.json ?? {}), { status: answer.status });
  };
  return { fetchImpl: /** @type {any} */ (fetchImpl), calls };
}

test('the installed app always talks to the platform; a developer’s copy may be pointed elsewhere', () => {
  assert.equal(platformApi({ packaged: true, env: { SPACE_LAB_PLATFORM_API: 'http://evil.test/api' } }), PLATFORM_API);
  assert.equal(platformApi({ packaged: false, env: { SPACE_LAB_PLATFORM_API: 'http://127.0.0.1:5001/' } }), 'http://127.0.0.1:5001');
  assert.equal(platformApi({ packaged: false, env: {} }), PLATFORM_API);
});

test('an activation key is told from a setup key, however it was typed', () => {
  assert.equal(isActivationKey(KEY), true);
  assert.equal(isActivationKey(' slk 7kq2m x9d4f b3htv 0rwyn 5cj81 '), true);
  assert.equal(isActivationKey('7KQ2MX9D4FB3HTVORWYN5CJ8L'), true);
  const setupKey = Buffer.from(JSON.stringify({ v: 1, id: '6a3a23fb5248934a9c821ef8', code: 'alnoor', name: { ar: 'النور', en: 'Al-Noor' } })).toString('base64url');
  assert.equal(isActivationKey(setupKey), false);
  assert.equal(isActivationKey(''), false);
  assert.equal(isActivationKey('SLK-7KQ2M-X9D4F'), false);
});

test('identify: the laboratory and its setup key — or the platform’s reason, by name', async () => {
  const laboratory = { id: '6a3a23fb5248934a9c821ef8', code: 'alnoor', name: { ar: 'النور', en: 'Al-Noor' } };
  const ok = fakeFetch({ [`POST ${PLATFORM}/activation/identify`]: () => ({ status: 200, json: { laboratory, setupKey: 'eyJ2Ijox', edition: 'offline-host', expires: '2027-10-15' } }) });
  assert.deepEqual(await identify({ key: KEY, fetchImpl: ok.fetchImpl, platform: PLATFORM }), { ok: true, laboratory, setupKey: 'eyJ2Ijox', edition: 'offline-host', expires: '2027-10-15' });
  assert.deepEqual(ok.calls[0].body, { key: KEY });

  for (const [status, reason] of /** @type {const} */ ([[404, 'unknown'], [410, 'revoked'], [409, 'used']])) {
    const refused = fakeFetch({ [`POST ${PLATFORM}/activation/identify`]: () => ({ status, json: { message: 'no', errors: { key: reason } } }) });
    const result = await identify({ key: KEY, fetchImpl: refused.fetchImpl, platform: PLATFORM });
    assert.equal(result.ok === false && result.reason, reason);
  }
  const offline = fakeFetch({ [`POST ${PLATFORM}/activation/identify`]: () => new TypeError('fetch failed') });
  const result = await identify({ key: KEY, fetchImpl: offline.fetchImpl, platform: PLATFORM });
  assert.equal(result.ok === false && result.reason, 'unreachable');
});

/** What the server answers when it has taken the platform library at activation (D30). */
const LIBRARY_TAKEN = { outcome: 'updated', relinked: 0, unmatched: 0, catalogue: { replaced: true, tests: 180 } };

/** The routes of a server that came up, and a platform that licenses it. */
function happyRoutes() {
  const request = { schema: 1, laboratory: { id: 'x', code: 'alnoor', name: 'Al-Noor' }, installation: 'inst-1', installationKey: 'k', createdAt: '2026-10-26T00:00:00Z', signature: 's' };
  return {
    request,
    routes: {
      [`GET ${LOCAL}/health`]: () => ({ status: 200, json: { ok: true } }),
      [`POST ${LOCAL}/auth/login`]: () => ({ status: 200, json: { access_token: 'tok' } }),
      [`GET ${LOCAL}/license/activation-request`]: () => ({ status: 200, json: request }),
      [`POST ${PLATFORM}/activation/activate`]: () => ({ status: 200, json: { file: '{"payload":{}}', fileName: 'alnoor.slic' } }),
      [`POST ${LOCAL}/license`]: () => ({ status: 201, json: { state: 'valid' } }),
      [`POST ${LOCAL}/catalogue/library/refresh`]: () => ({ status: 200, json: LIBRARY_TAKEN }),
    },
  };
}
const activate = (/** @type {any} */ fetchImpl, extra = {}) =>
  activateInstalled({ key: KEY, laboratory: { code: 'alnoor' }, username: 'owner', password: 'OwnerPass!1', localApi: LOCAL, platform: PLATFORM, fetchImpl, waitMs: 4000, sleep: async () => undefined, ...extra });

test('activate: signs in as the owner, sends the server’s OWN request with the key, installs what comes back', async () => {
  const { routes, request } = happyRoutes();
  const { fetchImpl, calls } = fakeFetch(routes);
  assert.deepEqual(await activate(fetchImpl), { ok: true, library: LIBRARY_TAKEN });
  const login = calls.find((c) => c.url.endsWith('/auth/login'));
  assert.deepEqual(login?.body, { serviceCode: 'alnoor', username: 'owner', password: 'OwnerPass!1' });
  assert.equal(calls.find((c) => c.url.endsWith('/license/activation-request'))?.auth, 'Bearer tok');
  assert.deepEqual(calls.find((c) => c.url.endsWith('/activation/activate'))?.body, { key: KEY, request });
  const install = calls.find((c) => c.method === 'POST' && c.url === `${LOCAL}/license`);
  assert.deepEqual(install?.body, { license: '{"payload":{}}' });
  assert.equal(install?.auth, 'Bearer tok');
  // The owner's password goes to this PC's server only, never to the platform.
  assert.ok(calls.filter((c) => c.url.startsWith(PLATFORM)).every((c) => !JSON.stringify(c.body).includes('OwnerPass!1')));
});

test('activate: then the laboratory takes the platform library, as its owner, starting FRESH — and a library it cannot take is no failed activation', async () => {
  const { routes } = happyRoutes();
  const { fetchImpl, calls } = fakeFetch(routes);
  await activate(fetchImpl);
  const taken = calls.find((c) => c.url === `${LOCAL}/catalogue/library/refresh`);
  assert.deepEqual(taken?.body, { fresh: true });
  assert.equal(taken?.auth, 'Bearer tok');
  // Asked only once the licence is in: before it the server is read-only.
  assert.ok(calls.findIndex((c) => c.url === `${LOCAL}/catalogue/library/refresh`) > calls.findIndex((c) => c.method === 'POST' && c.url === `${LOCAL}/license`));

  const refused = fakeFetch({ ...routes, [`POST ${LOCAL}/catalogue/library/refresh`]: () => ({ status: 500, json: {} }) });
  assert.deepEqual(await activate(refused.fetchImpl), { ok: true, library: { outcome: 'failed', reason: 'http-500' } });
  const down = fakeFetch({ ...routes, [`POST ${LOCAL}/catalogue/library/refresh`]: () => new TypeError('socket hang up') });
  const result = await activate(down.fetchImpl);
  assert.equal(result.ok && result.library.outcome, 'failed');
});

test('activate: waits for the new server to answer; one that never does is said so', async () => {
  const { routes } = happyRoutes();
  let polls = 0;
  const slow = fakeFetch({ ...routes, [`GET ${LOCAL}/health`]: () => (++polls < 3 ? new TypeError('ECONNREFUSED') : { status: 200 }) });
  assert.deepEqual(await activate(slow.fetchImpl), { ok: true, library: LIBRARY_TAKEN });
  assert.equal(polls, 3);
  const never = fakeFetch({ ...routes, [`GET ${LOCAL}/health`]: () => new TypeError('ECONNREFUSED') });
  assert.deepEqual(await activate(never.fetchImpl), { ok: false, step: 'server', reason: 'not-answering' });
});

test('activate: says which step failed, and why — the platform’s reason by name', async () => {
  const { routes } = happyRoutes();
  const used = fakeFetch({ ...routes, [`POST ${PLATFORM}/activation/activate`]: () => ({ status: 409, json: { message: 'used', errors: { key: 'used' } } }) });
  assert.deepEqual(await activate(used.fetchImpl), { ok: false, step: 'activate', reason: 'used', message: 'used' });
  const offline = fakeFetch({ ...routes, [`POST ${PLATFORM}/activation/activate`]: () => new TypeError('getaddrinfo ENOTFOUND') });
  const unreachable = await activate(offline.fetchImpl);
  assert.equal(unreachable.ok === false && unreachable.step + ':' + unreachable.reason, 'activate:unreachable');
  const badLogin = fakeFetch({ ...routes, [`POST ${LOCAL}/auth/login`]: () => ({ status: 401, json: {} }) });
  assert.deepEqual(await activate(badLogin.fetchImpl), { ok: false, step: 'sign-in', reason: 'http-401' });
});

// ── a BRANCH server (D40): licensed with nobody to sign in as ───────────────

test('a branch server: waits for /branch, sends ITS OWN request with the key, installs the answer from this PC — never a sign-in', async () => {
  const request = { installation: 'inst-branch', laboratory: { id: '6a3a23fb5248934a9c821ef8', code: 'alnoor' }, signature: 'sig' };
  let asked = 0;
  const { fetchImpl, calls } = fakeFetch({
    // 503 from /health until the laboratory is there: /branch is what answers.
    [`GET ${LOCAL}/branch`]: () => (++asked < 2 ? new TypeError('ECONNREFUSED') : { status: 200, json: { enabled: true, phase: 'new' } }),
    [`GET ${LOCAL}/branch/activation-request`]: () => ({ status: 200, json: request }),
    [`POST ${PLATFORM}/activation/activate`]: () => ({ status: 200, json: { file: 'LICENCE' } }),
    [`POST ${LOCAL}/branch/license`]: () => ({ status: 200, json: { phase: 'new', licence: { state: 'valid' } } }),
  });
  const result = await activateBranch({ key: KEY, localApi: LOCAL, platform: PLATFORM, fetchImpl, sleep: async () => {} });
  assert.deepEqual(result, { ok: true, branch: { phase: 'new', licence: { state: 'valid' } } });
  assert.deepEqual(calls.find((c) => c.url.endsWith('/activation/activate'))?.body, { key: KEY, request });
  assert.deepEqual(calls.find((c) => c.url.endsWith('/branch/license'))?.body, { license: 'LICENCE' });
  assert.ok(calls.every((c) => !c.url.includes('/auth/') && !c.auth), 'nothing signs in');
});

test('a branch server: says which step failed — the platform’s reason, or the server’s refusal of the licence', async () => {
  const request = { installation: 'inst-branch', signature: 'sig' };
  const up = { [`GET ${LOCAL}/branch`]: () => ({ status: 200, json: {} }), [`GET ${LOCAL}/branch/activation-request`]: () => ({ status: 200, json: request }) };
  const full = fakeFetch({ ...up, [`POST ${PLATFORM}/activation/activate`]: () => ({ status: 409, json: { errors: { key: 'branches' } } }) });
  assert.deepEqual(await activateBranch({ key: KEY, localApi: LOCAL, platform: PLATFORM, fetchImpl: full.fetchImpl }), { ok: false, step: 'activate', reason: 'branches', message: undefined });
  const offline = fakeFetch({ ...up, [`POST ${PLATFORM}/activation/activate`]: () => new TypeError('fetch failed') });
  assert.equal((await activateBranch({ key: KEY, localApi: LOCAL, platform: PLATFORM, fetchImpl: offline.fetchImpl })).reason, 'unreachable');
  const refused = fakeFetch({
    ...up,
    [`POST ${PLATFORM}/activation/activate`]: () => ({ status: 200, json: { file: 'LICENCE' } }),
    [`POST ${LOCAL}/branch/license`]: () => ({ status: 422, json: { message: 'The licence was refused: not-a-branch', errors: { license: 'not-a-branch' } } }),
  });
  assert.deepEqual(await activateBranch({ key: KEY, localApi: LOCAL, platform: PLATFORM, fetchImpl: refused.fetchImpl }), { ok: false, step: 'install', reason: 'not-a-branch', message: 'The licence was refused: not-a-branch' });
  const down = fakeFetch({});
  assert.deepEqual(await activateBranch({ key: KEY, localApi: LOCAL, platform: PLATFORM, fetchImpl: down.fetchImpl, waitMs: 2000, sleep: async () => {} }), { ok: false, step: 'server', reason: 'not-answering' });
});
