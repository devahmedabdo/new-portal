// @ts-check
'use strict';

const http = require('node:http');

/**
 * A GET to the lab API on THIS PC — the only HTTP the server's own scripts do.
 *
 * Deliberately `node:http`, never `fetch()`. The bundle's Node (24.2 on Windows)
 * ABORTS when `process.exit()` runs in the same tick a `fetch()` settled:
 *
 *   Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 76
 *
 * and that is exactly how `update.js` ends — /health answers, the result is
 * printed, the process exits. The update had finished, so nothing was lost,
 * but the line on the screen looked like a failure and the exit code was not 0.
 * Measured on 2026-11-17: every time against the real API (it answers with ~20
 * headers), never against a bare answer, never 100 ms later, never with
 * `node:http`. `test/local-http.test.js` holds both the immediate exit (with the
 * API's headers — without them it passes even with fetch() back) and no
 * `fetch(` anywhere in `server/`.
 *
 * @param {number} port
 * @param {string} route  e.g. `/health`
 * @param {number} [timeoutMs]
 * @returns {Promise<{ status: number, body: any } | null>} the status code and the
 *   JSON body (null when it is not JSON), or null when nothing answered in time
 */
function getLocal(port, route, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const request = http.get({ host: '127.0.0.1', port, path: route, timeout: timeoutMs, agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => {
        let parsed = null;
        try {
          parsed = JSON.parse(body);
        } catch {
          // Not JSON: the status code still says what happened.
        }
        resolve({ status: response.statusCode ?? 0, body: parsed });
      });
      response.on('error', () => resolve(null));
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(null));
  });
}

/** GET /health on this PC: the status code and body, or null if nothing answered. */
const getHealth = (/** @type {number} */ port, timeoutMs = 5000) => getLocal(port, '/health', timeoutMs);

module.exports = { getLocal, getHealth };
