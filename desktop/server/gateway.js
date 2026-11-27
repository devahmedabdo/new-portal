// @ts-check
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');

const { contentSecurityPolicy } = require('../src/shared/lab-csp');
const { cacheFor } = require('../src/shared/static-cache');
const { spkiFingerprint } = require('./cert');

/**
 * The host gateway: the ONLY part of the laboratory server on the network.
 *
 * Client PCs open `https://<server>:<port>/` and get the same layout the cloud
 * gives (nginx): the lab app's build at `/`, its API at `/api/` and its
 * socket at `/socket.io/` — so the lab app needs nothing different to run
 * here. Behind it, the API and MongoDB stay on 127.0.0.1.
 *
 * Every request needs a PAIRED DEVICE's credential — the `space_device`
 * cookie the desktop app sets, or an `x-space-device` header (the analyser
 * connector) — except the two a PC needs before it is paired: `/host/hello`
 * and `/host/pairing/claim`. An unpaired or removed PC gets a page saying so,
 * never the laboratory.
 *
 * Signing in to the laboratory is still the lab's own: a paired PC only
 * reaches the login screen.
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

/** At most this many pairing attempts a minute, from anywhere: guessing is slow on purpose. */
const CLAIMS_PER_MINUTE = 10;

/** The device credential of a request: the cookie the desktop app sets, or the connector's header. */
function credentialOf(request) {
  const header = request.headers['x-space-device'];
  if (typeof header === 'string' && header) return header;
  const cookie = String(request.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('space_device='));
  return cookie ? decodeURIComponent(cookie.slice('space_device='.length)) : undefined;
}

/** The request's headers as they go to the API: the device credential removed, the client's address added. */
function upstreamHeaders(request) {
  const headers = { ...request.headers };
  delete headers['x-space-device'];
  if (headers.cookie) {
    const rest = String(headers.cookie)
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part && !part.startsWith('space_device='));
    if (rest.length) headers.cookie = rest.join('; ');
    else delete headers.cookie;
  }
  const client = request.socket.remoteAddress ?? '';
  headers['x-forwarded-for'] = headers['x-forwarded-for'] ? `${headers['x-forwarded-for']}, ${client}` : client;
  headers['x-forwarded-proto'] = 'https';
  return headers;
}

const NOT_PAIRED_PAGE = `<!doctype html><html dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Space Lab</title></head>
<body style="font-family:Segoe UI,Tahoma,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f6f7f9;color:#1f2937">
<div style="max-width:560px;text-align:center;padding:24px">
<h2>هذا الكمبيوتر غير مربوط بسيرفر المعمل</h2>
<p>اطلب من مسؤول السيرفر رمز ربط، ثم أدخله في إعدادات برنامج Space Lab على هذا الكمبيوتر.</p>
<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
<h2 dir="ltr">This PC is not paired with the laboratory server</h2>
<p dir="ltr">Ask the server's administrator for a pairing code, then enter it in the Space Lab app's settings on this PC.</p>
</div></body></html>`;

/**
 * @param {{
 *   keyPem: string, certPem: string, port: number, bindHost: string,
 *   apiPort: number, labRoot: string, pairing: import('./pairing').PairingStore,
 *   log: (line: string) => void, version?: string,
 *   audit?: (action: 'paired' | 'refused', details: Record<string, unknown>) => void,
 * }} options
 */
function startGateway(options) {
  const { keyPem, certPem, port, bindHost, apiPort, labRoot, pairing, log } = options;
  const fingerprint = spkiFingerprint(certPem);
  const index = path.join(labRoot, 'index.html');
  const base = path.normalize(labRoot + path.sep);
  // Same origin for everything, so the API and its socket are 'self'.
  const policy = fs.existsSync(index) ? contentSecurityPolicy({ html: fs.readFileSync(index, 'utf8'), apiOrigin: null }) : "default-src 'self'";
  /** @type {number[]} */
  let claims = [];

  /** @param {http.ServerResponse} response @param {number} status @param {unknown} body */
  const json = (response, status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
  };

  /** @param {http.IncomingMessage} request @param {http.ServerResponse} response */
  function claim(request, response) {
    const now = Date.now();
    claims = claims.filter((at) => now - at < 60_000);
    if (claims.length >= CLAIMS_PER_MINUTE) return json(response, 429, { reason: 'too-many-attempts' });
    claims.push(now);
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) request.destroy();
    });
    request.on('end', () => {
      let input;
      try {
        input = JSON.parse(body);
      } catch {
        return json(response, 400, { reason: 'bad-request' });
      }
      const result = pairing.claim({ clientNonce: input?.clientNonce, deviceName: input?.deviceName, proof: input?.proof, hostFingerprint: fingerprint });
      const from = request.socket.remoteAddress;
      if (!result.ok) {
        log(`pairing: refused a claim from ${from} (${result.reason})`);
        options.audit?.('refused', { from, reason: result.reason });
        return json(response, result.reason === 'device-limit' ? 409 : 403, { reason: result.reason });
      }
      log(`pairing: paired "${String(input.deviceName).slice(0, 80)}" (${result.deviceId}) from ${from}`);
      options.audit?.('paired', { from, deviceId: result.deviceId, deviceName: String(input.deviceName).slice(0, 80) });
      json(response, 200, { deviceId: result.deviceId, token: result.token, hostProof: result.hostProof });
    });
  }

  /** The API, at /api/… → 127.0.0.1:<apiPort>/… ; the socket keeps its path. */
  function proxy(request, response, upstreamPath) {
    const upstream = http.request(
      { host: '127.0.0.1', port: apiPort, method: request.method, path: upstreamPath, headers: upstreamHeaders(request) },
      (reply) => {
        response.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(response);
      },
    );
    upstream.on('error', () => {
      if (!response.headersSent) json(response, 502, { reason: 'api-unreachable' });
      else response.destroy();
    });
    request.pipe(upstream);
  }

  /** @param {http.IncomingMessage} request @param {http.ServerResponse} response */
  function serveLab(request, response, pathname) {
    const file = path.normalize(path.join(labRoot, pathname));
    const target = file.startsWith(base) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : index;
    if (!fs.existsSync(target)) return json(response, 503, { reason: 'no-lab-build' });
    // Kept for ever only when the name changes with the content — see src/shared/static-cache.js.
    const cache = cacheFor(target, fs.statSync(target), { index: target === index, ifNoneMatch: request.headers['if-none-match'] });
    response.writeHead(cache.notModified ? 304 : 200, {
      'Content-Type': TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
      ...cache.headers,
      'Content-Security-Policy': policy,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (cache.notModified) response.end();
    else fs.createReadStream(target).pipe(response);
  }

  const server = https.createServer({ key: keyPem, cert: certPem, minVersion: 'TLSv1.2' }, (request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'https://gateway').pathname);
    } catch {
      return json(response, 400, { reason: 'bad-request' });
    }

    if (pathname === '/host/hello') return json(response, 200, { server: 'Space Lab Server', version: options.version ?? '', pairing: true });
    if (pathname === '/host/pairing/claim' && request.method === 'POST') return claim(request, response);

    const device = pairing.verify(credentialOf(request));
    if (!device) {
      const wantsPage = String(request.headers.accept ?? '').includes('text/html');
      if (wantsPage) {
        response.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return response.end(NOT_PAIRED_PAGE);
      }
      return json(response, 401, { reason: 'not-paired' });
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const rest = (request.url ?? '/').slice('/api'.length) || '/';
      return proxy(request, response, rest.startsWith('/') ? rest : `/${rest}`);
    }
    if (pathname.startsWith('/socket.io/')) return proxy(request, response, request.url ?? '/');
    serveLab(request, response, pathname);
  });

  /** Upgraded connections leave the server's own bookkeeping; they are closed by hand on stop. */
  const upgraded = new Set();

  // The socket's upgrade to a WebSocket: checked like any request, then the
  // two connections are joined.
  server.on('upgrade', (request, socket, head) => {
    upgraded.add(socket);
    socket.on('close', () => upgraded.delete(socket));
    const pathname = (request.url ?? '').split('?')[0];
    if (!pathname.startsWith('/socket.io/') || !pairing.verify(credentialOf(request))) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    const upstream = net.connect({ host: '127.0.0.1', port: apiPort }, () => {
      const headers = upstreamHeaders(request);
      const lines = [`${request.method} ${request.url} HTTP/1.1`, ...Object.entries(headers).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map((v) => `${name}: ${v}`))];
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, bindHost, () => {
      log(`gateway: https on ${bindHost}:${port} (fingerprint ${fingerprint})`);
      resolve({
        server,
        fingerprint,
        // Keep-alive and WebSocket connections are ended, not waited for: a
        // service stop must not hang on an idle browser tab.
        close: () =>
          new Promise((done) => {
            server.close(() => done(undefined));
            server.closeAllConnections();
            for (const socket of upgraded) socket.destroy();
          }),
      });
    });
  });
}

module.exports = { startGateway, credentialOf, upstreamHeaders, CLAIMS_PER_MINUTE };
