// @ts-check
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

/**
 * Serves the lab build bundled with the app, on this PC only.
 *
 * Over HTTP on 127.0.0.1 rather than from a file: the lab app works out its
 * API from the address it was opened at, and from `http://127.0.0.1` it finds
 * `http://127.0.0.1:5000` — the server installed on the same PC. A file://
 * page would find nothing. The port is fixed (the first free one from 4310),
 * so the origin — and with it everything the app keeps in local storage —
 * stays the same from one start to the next.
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
};

/**
 * @param {string} root the build's folder, holding index.html
 * @param {number} [firstPort]
 * @returns {Promise<{ url: string, close(): void }>}
 */
function serveBuild(root, firstPort = 4310) {
  const index = path.join(root, 'index.html');
  if (!fs.existsSync(index)) return Promise.reject(new Error(`no lab build at ${root}`));

  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    const file = path.normalize(path.join(root, pathname));
    // Nothing outside the build, whatever the path says.
    const inside = file.startsWith(path.normalize(root + path.sep));
    const target = inside && fs.existsSync(file) && fs.statSync(file).isFile() ? file : index; // the app's own routes
    response.writeHead(200, {
      'Content-Type': TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': target === index ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(target).pipe(response);
  });

  return new Promise((resolve, reject) => {
    let port = firstPort;
    server.on('error', (error) => {
      if (/** @type {any} */ (error).code === 'EADDRINUSE' && port < firstPort + 10) server.listen(++port, '127.0.0.1');
      else reject(error);
    });
    server.on('listening', () => resolve({ url: `http://127.0.0.1:${port}/`, close: () => server.close() }));
    server.listen(port, '127.0.0.1');
  });
}

module.exports = { serveBuild };
