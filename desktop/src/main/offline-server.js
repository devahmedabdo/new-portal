// @ts-check
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createHash } = require('node:crypto');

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
 * The hashes CSP needs for what the build writes INLINE into index.html: event
 * handler attributes (`onload="this.media='all'"`, from critical-CSS
 * inlining) and any `<script>` without a `src`. Worked out from the file being
 * served, so a rebuild that changes them cannot break the policy unnoticed.
 *
 * @param {string} html
 */
function inlineHashes(html) {
  const sha = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
  const handlers = [...html.matchAll(/\son[a-z]+="([^"]*)"/gi)].map((m) => sha(m[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')));
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => sha(m[1]));
  return { handlers: [...new Set(handlers)], scripts: [...new Set(scripts)] };
}

/**
 * The policy for the bundled lab app.
 * @param {{ html: string, apiOrigin: string }} options
 */
function contentSecurityPolicy({ html, apiOrigin }) {
  const { handlers, scripts } = inlineHashes(html);
  const api = new URL(apiOrigin);
  const socket = `${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}`;
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scripts, ...(handlers.length ? ["'unsafe-hashes'", ...handlers] : [])].join(' '),
    // Angular puts each component's styles in a <style>, and the print service
    // writes the page size into one; a nonce would need the server to rewrite
    // every response. Styles cannot run code.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self' ${api.origin} ${socket}`,
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * @param {string} root the build's folder, holding index.html
 * @param {{ port?: number, apiOrigin: string }} options
 * @returns {Promise<{ url: string, policy: string, close(): void }>}
 */
function serveBuild(root, { port = STANDALONE_PORT, apiOrigin }) {
  const index = path.join(root, 'index.html');
  if (!fs.existsSync(index)) return Promise.reject(new Error(`no lab build at ${root}`));
  const policy = contentSecurityPolicy({ html: fs.readFileSync(index, 'utf8'), apiOrigin });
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
    response.writeHead(200, {
      'Content-Type': TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': target === index ? 'no-cache' : 'public, max-age=31536000, immutable',
      'Content-Security-Policy': policy,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    fs.createReadStream(target).pipe(response);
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

module.exports = { serveBuild, contentSecurityPolicy, inlineHashes, STANDALONE_PORT };
