// @ts-check
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const { contentSecurityPolicy } = require('../src/shared/lab-csp');
const { cacheFor } = require('../src/shared/static-cache');

/**
 * The cloud's nginx layout, on a laboratory's own server: the lab app's build
 * at `/`, its API at `/api/` and its socket at `/socket.io/`. Shared by the two
 * ways in from outside this PC — the LAN gateway (gateway.js) and Space Link
 * (space-link.js) — which differ only in who they let through, never in what
 * they serve.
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
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
};

/** A cookie's value, decoded, or undefined. @param {http.IncomingMessage} request @param {string} name */
function cookieOf(request, name) {
  const cookie = String(request.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!cookie) return undefined;
  try {
    return decodeURIComponent(cookie.slice(name.length + 1));
  } catch {
    return undefined;
  }
}

/**
 * The paired PC a request comes from, as the API reads it (`x-space-paired-device`): a branch copy
 * lets the branch's other PCs move to it and back (D37). Only the gateway sets it.
 */
const PAIRED_DEVICE_HEADER = 'x-space-paired-device';

/**
 * The request's headers as they go to the API: the way-in's own credential
 * removed (`cookie`, and `header` when it has one), the client's address added.
 *
 * @param {http.IncomingMessage} request
 * @param {{ cookie: string, header?: string, client: string }} options
 */
function upstreamHeaders(request, { cookie, header, client }) {
  const headers = { ...request.headers };
  if (header) delete headers[header];
  // Set by the gateway alone, for the paired PC it let through (gateway.js); never taken from outside.
  delete headers[PAIRED_DEVICE_HEADER];
  if (headers.cookie) {
    const rest = String(headers.cookie)
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part && !part.startsWith(`${cookie}=`));
    if (rest.length) headers.cookie = rest.join('; ');
    else delete headers.cookie;
  }
  headers['x-forwarded-for'] = headers['x-forwarded-for'] ? `${headers['x-forwarded-for']}, ${client}` : client;
  headers['x-forwarded-proto'] = 'https';
  return headers;
}

/** @param {http.ServerResponse} response @param {number} status @param {unknown} body */
function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

/**
 * The lab app's files from `labRoot`; any path that is not a file gets
 * `index.html` (the app's own routes).
 * @param {string} labRoot
 */
function labFiles(labRoot) {
  const index = path.join(labRoot, 'index.html');
  const base = path.normalize(labRoot + path.sep);
  // Same origin for everything, so the API and its socket are 'self'.
  const policy = fs.existsSync(index) ? contentSecurityPolicy({ html: fs.readFileSync(index, 'utf8'), apiOrigin: null }) : "default-src 'self'";

  /** @param {http.IncomingMessage} request @param {http.ServerResponse} response @param {string} pathname */
  return function serve(request, response, pathname) {
    const file = path.normalize(path.join(labRoot, pathname));
    const target = file.startsWith(base) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : index;
    if (!fs.existsSync(target)) return json(response, 503, { reason: 'no-lab-build' });
    // Kept for ever only when the name changes with the content — see src/shared/static-cache.js.
    const cache = cacheFor(target, fs.statSync(target), { index: target === index, ifNoneMatch: request.headers['if-none-match'] });
    response.writeHead(cache.notModified ? 304 : 200, {
      'Content-Type': TYPES[/** @type {keyof typeof TYPES} */ (path.extname(target).toLowerCase())] ?? 'application/octet-stream',
      ...cache.headers,
      'Content-Security-Policy': policy,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (cache.notModified) response.end();
    else fs.createReadStream(target).pipe(response);
  };
}

/**
 * One request to the API on this PC, its answer streamed back.
 * @param {number} apiPort @param {http.IncomingMessage} request @param {http.ServerResponse} response
 * @param {string} upstreamPath @param {http.OutgoingHttpHeaders} headers
 */
function proxyToApi(apiPort, request, response, upstreamPath, headers) {
  const upstream = http.request({ host: '127.0.0.1', port: apiPort, method: request.method, path: upstreamPath, headers }, (reply) => {
    response.writeHead(reply.statusCode ?? 502, reply.headers);
    reply.pipe(response);
  });
  upstream.on('error', () => {
    if (!response.headersSent) json(response, 502, { reason: 'api-unreachable' });
    else response.destroy();
  });
  request.pipe(upstream);
}

/**
 * The request's API path: `/api/x?y` → `/x?y`; the socket keeps its own.
 * Null when the request is for the lab app's files.
 * @param {string} url @param {string} pathname
 */
function apiPath(url, pathname) {
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    const rest = url.slice('/api'.length) || '/';
    return rest.startsWith('/') ? rest : `/${rest}`;
  }
  if (pathname.startsWith('/socket.io/')) return url;
  return null;
}

/**
 * An upgrade (the socket's WebSocket) joined to the API on this PC.
 * @param {number} apiPort @param {http.IncomingMessage} request @param {import('node:stream').Duplex} socket
 * @param {Buffer} head @param {http.OutgoingHttpHeaders} headers
 */
function upgradeToApi(apiPort, request, socket, head, headers) {
  const upstream = net.connect({ host: '127.0.0.1', port: apiPort }, () => {
    const lines = [
      `${request.method} ${request.url} HTTP/1.1`,
      ...Object.entries(headers).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map((v) => `${name}: ${v}`)),
    ];
    upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  // Either side gone, the other has no purpose: never a half-open socket left on the API.
  upstream.on('close', () => socket.destroy());
  socket.on('close', () => upstream.destroy());
}

module.exports = { PAIRED_DEVICE_HEADER, TYPES, cookieOf, upstreamHeaders, json, labFiles, proxyToApi, apiPath, upgradeToApi };
