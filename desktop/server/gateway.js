// @ts-check
'use strict';

const https = require('node:https');

const { spkiFingerprint } = require('./cert');
const { PAIRED_DEVICE_HEADER, apiPath, cookieOf, json, labFiles, proxyToApi, upgradeToApi, upstreamHeaders: headersFor } = require('./serve-lab');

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

/** At most this many pairing attempts a minute, from anywhere: guessing is slow on purpose. */
const CLAIMS_PER_MINUTE = 10;

/** The device credential of a request: the cookie the desktop app sets, or the connector's header. */
function credentialOf(request) {
  const header = request.headers['x-space-device'];
  if (typeof header === 'string' && header) return header;
  return cookieOf(request, 'space_device');
}

/**
 * The request's headers as they go to the API: the device credential removed, the client's address added —
 * and, once the gateway has let a paired PC through, that PC's id (a branch copy takes it, D37).
 *
 * @param {import('node:http').IncomingMessage} request
 * @param {{ id: string } | null} [device]
 */
const upstreamHeaders = (request, device = null) => ({
  ...headersFor(request, { cookie: 'space_device', header: 'x-space-device', client: request.socket.remoteAddress ?? '' }),
  ...(device ? { [PAIRED_DEVICE_HEADER]: device.id } : {}),
});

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
  const serveLab = labFiles(labRoot);
  /** @type {number[]} */
  let claims = [];

  /** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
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

    const upstream = apiPath(request.url ?? '/', pathname);
    if (upstream !== null) return proxyToApi(apiPort, request, response, upstream, upstreamHeaders(request, device));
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
    const device = pathname.startsWith('/socket.io/') ? pairing.verify(credentialOf(request)) : null;
    if (!device) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    upgradeToApi(apiPort, request, socket, head, upstreamHeaders(request, device));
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
