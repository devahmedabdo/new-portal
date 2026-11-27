// @ts-check
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { contentSecurityPolicy, inlineHashes } = require('../shared/lab-csp');
const { cacheFor } = require('../shared/static-cache');

/**
 * Serves the lab build bundled with the app, on this PC only.
 *
 * Over HTTP on 127.0.0.1 rather than from a file: the lab app works out its
 * API from the address it was opened at, and from `http://127.0.0.1` it finds
 * `http://127.0.0.1:5000` — the laboratory server installed on the same PC.
 * A file:// page would find nothing.
 *
 * The port is FIXED. The origin it makes (`http://127.0.0.1:4310`) is the one
 * the laboratory server lets call its API (CORS_ORIGINS), and the one the
 * browser files everything the app keeps under — sessions included. Moving to
 * the next free port, as this once did, silently broke both: the API refused
 * the page, and everyone was signed out. A busy port is now an error the
 * window explains.
 *
 * Every page carries a Content-Security-Policy: scripts only from the build
 * (plus, by hash, the inline handlers the build itself contains), connections
 * only to itself and the laboratory's API, no plugins, no framing.
 */

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
};

const STANDALONE_PORT = 4310;

/**
 * @param {string} root the build's folder, holding index.html
 * @param {{ port?: number, apiOrigin: string }} options
 * @returns {Promise<{ url: string, policy: string, close(): void }>}
 */
function serveBuild(root, { port = STANDALONE_PORT, apiOrigin }) {
  const index = path.join(root, 'index.html');
  if (!fs.existsSync(index)) return Promise.reject(new Error(`no lab build at ${root}`));
  // The CSP names the inline handlers' hashes, so it follows index.html: when the
  // build behind `root` changes (a server update repoints current\lab), so does it.
  let stamp = '';
  let policy = '';
  const currentPolicy = () => {
    const stat = fs.statSync(index);
    const key = `${stat.mtimeMs}:${stat.size}`;
    if (key !== stamp) {
      policy = contentSecurityPolicy({ html: fs.readFileSync(index, 'utf8'), apiOrigin });
      stamp = key;
    }
    return policy;
  };
  currentPolicy();
  const base = path.normalize(root + path.sep);

  const server = http.createServer((request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    const file = path.normalize(path.join(root, pathname));
    // Nothing outside the build, whatever the path says.
    const inside = file.startsWith(base);
    const target = inside && fs.existsSync(file) && fs.statSync(file).isFile() ? file : index; // the app's own routes
    // Kept for ever only when the name changes with the content — see static-cache.js.
    const cache = cacheFor(target, fs.statSync(target), { index: target === index, ifNoneMatch: request.headers['if-none-match'] });
    response.writeHead(cache.notModified ? 304 : 200, {
      'Content-Type': TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
      ...cache.headers,
      'Content-Security-Policy': currentPolicy(),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (cache.notModified) response.end();
    else fs.createReadStream(target).pipe(response);
  });

  return new Promise((resolve, reject) => {
    server.once('error', (error) => {
      if (/** @type {any} */ (error).code === 'EADDRINUSE') {
        const busy = new Error(`port ${port} is in use by another program`);
        /** @type {any} */ (busy).code = 'PORT_IN_USE';
        reject(busy);
      } else {
        reject(error);
      }
    });
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${port}/`, policy, close: () => server.close() }));
  });
}

module.exports = { serveBuild, contentSecurityPolicy, inlineHashes, STANDALONE_PORT, CONTENT_TYPES: TYPES };
