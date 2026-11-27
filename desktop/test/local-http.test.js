'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test } = require('node:test');

const { getHealth, getLocal } = require('../server/local-http');
const { healthRecord } = require('../server/supervisor');

/**
 * The real API's response headers (helmet, CORS, the version) — roughly twenty.
 * They matter: fetch() + an immediate exit aborted against the real API every
 * time and never against a bare `content-type` answer, so without them the exit
 * test below passes even when fetch() is put back.
 */
const API_HEADERS = {
  'Content-Security-Policy': "default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests",
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Origin-Agent-Cluster': '?1',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-DNS-Prefetch-Control': 'off',
  'X-Download-Options': 'noopen',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'X-XSS-Protection': '0',
  'x-space-version': '1.1.0',
  Vary: 'Origin',
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Expose-Headers': 'x-space-version',
  ETag: 'W/"d4-VXankgPeXzoE6Uvi+wb174nf9hg"',
};

/** A stand-in for the lab API: /health answers the way the real one does. */
async function fakeApi(/** @type {number} */ code = 200) {
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(code, { ...API_HEADERS, 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ status: code === 200 ? 'ok' : 'degraded', profile: 'offline', disk: { ok: true } }));
    } else if (req.url === '/text') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('not json');
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { port: address.port, close: () => new Promise((resolve) => server.close(() => resolve(undefined))) };
}

test('getLocal: the status code and the JSON body; null when nothing answers', async () => {
  const api = await fakeApi();
  try {
    assert.deepEqual(await getHealth(api.port), { status: 200, body: { status: 'ok', profile: 'offline', disk: { ok: true } } });
    assert.deepEqual(await getLocal(api.port, '/text'), { status: 200, body: null });
    assert.equal((await getLocal(api.port, '/missing'))?.status, 404);
  } finally {
    await api.close();
  }
  assert.equal(await getHealth(api.port, 1000), null);
});

// The bundle's Node aborted ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)",
// src\win\async.c) when process.exit() ran in the tick a fetch() settled — how every
// `update.js apply` ended. The same exit, straight after a getHealth(), must be clean.
test('a script that exits the moment a health check returns exits 0', async () => {
  const api = await fakeApi();
  try {
    const script = `require(${JSON.stringify(path.join(__dirname, '..', 'server', 'local-http.js'))}).getHealth(${api.port}).then((h) => process.exit(h && h.status === 200 ? 0 : 5))`;
    for (let run = 0; run < 5; run++) {
      // Not spawnSync: it would block this process's event loop, and with it the fake API.
      /** @type {{ code: number | null, stderr: string }} */
      const result = await new Promise((resolve) => {
        const child = spawn(process.execPath, ['-e', script], { windowsHide: true });
        let stderr = '';
        child.stderr.on('data', (chunk) => (stderr += chunk));
        child.on('exit', (code) => resolve({ code, stderr }));
      });
      assert.equal(result.stderr, '', `run ${run + 1}: ${result.stderr}`);
      assert.equal(result.code, 0, `run ${run + 1}`);
    }
  } finally {
    await api.close();
  }
});

test('no server script calls fetch() — it is local-http.js, for the reason above', () => {
  const dir = path.join(__dirname, '..', 'server');
  const offenders = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.js'))
    .filter((name) => /(^|[^\w.])fetch\s*\(/.test(fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
  assert.deepEqual(offenders, []);
});

test('healthRecord: the HTTP status code is the verdict, not the body’s own "status"', () => {
  const at = '2026-11-17T14:20:58.447Z';
  // The real API's healthy answer: 200 with { status: 'ok', … }. It used to be recorded as "ok",
  // which is not 200 — so a healthy server's status.json said `degraded`.
  assert.deepEqual(healthRecord(at, { status: 200, body: { status: 'ok', profile: 'offline' } }), { at, profile: 'offline', status: 200 });
  assert.deepEqual(healthRecord(at, { status: 503, body: { status: 'degraded', disk: { ok: false } } }), { at, disk: { ok: false }, status: 503 });
  assert.deepEqual(healthRecord(at, { status: 200, body: null }), { at, status: 200 });
  assert.deepEqual(healthRecord(at, null), { at, status: null });
});
