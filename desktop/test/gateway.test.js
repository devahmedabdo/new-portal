'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');
const { after, before, test } = require('node:test');

const { createGatewayIdentity, spkiFingerprint } = require('../server/cert');
const { CLAIMS_PER_MINUTE, startGateway } = require('../server/gateway');
const { PairingStore, normalizeCode } = require('../server/pairing');
const { pairWithHost } = require('../server/pairing-client');

// ── the certificate ─────────────────────────────────────────────────────────

test('the certificate is read and verified by Node, names this PC, and serves TLS a client can check', async () => {
  const { keyPem, certPem } = createGatewayIdentity({ dns: ['localhost', 'labserver'], ips: ['127.0.0.1', '192.168.1.20', '::1'] });
  const cert = new X509Certificate(certPem);
  assert.equal(cert.verify(cert.publicKey), true);
  assert.equal(cert.checkIP('192.168.1.20'), '192.168.1.20');
  assert.equal(cert.checkHost('labserver'), 'labserver');
  assert.equal(cert.ca, false);

  const server = https.createServer({ key: keyPem, cert: certPem }, (_q, r) => r.end('ok'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const body = await new Promise((resolve, reject) =>
    https.get({ host: '127.0.0.1', port: server.address().port, ca: certPem }, (r) => {
      let text = '';
      r.on('data', (c) => (text += c));
      r.on('end', () => resolve(text));
    }).on('error', reject),
  );
  server.close();
  assert.equal(body, 'ok');
});

test('the pin is the key: a certificate re-issued for the same key keeps it', () => {
  const { generateKeyPairSync } = require('node:crypto');
  const { selfSignedCertificate } = require('../server/cert');
  const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const first = selfSignedCertificate({ ...keys, dns: ['a'], ips: ['127.0.0.1'] });
  const second = selfSignedCertificate({ ...keys, dns: ['b'], ips: ['10.0.0.5'], days: 30 });
  assert.notEqual(first, second);
  assert.equal(spkiFingerprint(first), spkiFingerprint(second));
});

// ── the pairing store ───────────────────────────────────────────────────────

function store(now = () => Date.now(), maxDevices = () => null) {
  return new PairingStore(fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-pairing-')), { now, maxDevices });
}
const { claimProof, hostProof } = require('../server/pairing');
const NONCE = 'n'.repeat(32);

test('a code is typed forgivingly: case, dashes, spaces and look-alike letters', () => {
  assert.equal(normalizeCode(' k7qm-4xpa 9rte '), 'K7QM4XPA9RTE');
  assert.equal(normalizeCode('O0I1L1'), '001111');
});

test('a claim with the right code for the host’s own fingerprint pairs, once', () => {
  const pairing = store();
  const { code } = pairing.issueCode('reception');
  const result = pairing.claim({ clientNonce: NONCE, deviceName: 'RECEPTION-PC', proof: claimProof(code, NONCE, 'FP'), hostFingerprint: 'FP' });
  assert.equal(result.ok, true);
  assert.equal(result.hostProof, hostProof(code, NONCE, 'FP', result.deviceId));
  assert.ok(pairing.verify(`${result.deviceId}.${result.token}`));
  assert.ok(!JSON.stringify(pairing.devices()).includes(result.token), 'only the token’s hash is stored');
  const again = pairing.claim({ clientNonce: NONCE, deviceName: 'x', proof: claimProof(code, NONCE, 'FP'), hostFingerprint: 'FP' });
  assert.deepEqual(again, { ok: false, reason: 'no-code' }, 'the code is used up');
});

test('a proof made for another certificate is refused — someone in the middle', () => {
  const pairing = store();
  const { code } = pairing.issueCode();
  const result = pairing.claim({ clientNonce: NONCE, deviceName: 'x', proof: claimProof(code, NONCE, 'MIDDLE'), hostFingerprint: 'FP' });
  assert.deepEqual(result, { ok: false, reason: 'wrong-code' });
});

test('five wrong tries use a code up, and so do its ten minutes', () => {
  let now = Date.parse('2026-10-14T10:00:00Z');
  const pairing = store(() => now);
  const { code } = pairing.issueCode();
  for (let i = 0; i < 5; i++) pairing.claim({ clientNonce: NONCE, deviceName: 'x', proof: 'wrong', hostFingerprint: 'FP' });
  assert.deepEqual(pairing.claim({ clientNonce: NONCE, deviceName: 'x', proof: claimProof(code, NONCE, 'FP'), hostFingerprint: 'FP' }), { ok: false, reason: 'no-code' });

  const late = pairing.issueCode();
  now += 11 * 60_000;
  assert.deepEqual(pairing.claim({ clientNonce: NONCE, deviceName: 'x', proof: claimProof(late.code, NONCE, 'FP'), hostFingerprint: 'FP' }), { ok: false, reason: 'no-code' });
});

test('a removed device’s token stops working', () => {
  const pairing = store();
  const { code } = pairing.issueCode();
  const result = pairing.claim({ clientNonce: NONCE, deviceName: 'x', proof: claimProof(code, NONCE, 'FP'), hostFingerprint: 'FP' });
  assert.ok(result.ok && pairing.revoke(result.deviceId));
  assert.equal(pairing.verify(`${result.deviceId}.${result.token}`), null);
  assert.equal(pairing.verify(`${result.deviceId}.not-the-token`), null);
});

test('the device limit is kept (the licence sets it)', () => {
  const pairing = store(Date.now, () => 1);
  const first = pairing.issueCode();
  assert.equal(pairing.claim({ clientNonce: NONCE, deviceName: 'a', proof: claimProof(first.code, NONCE, 'FP'), hostFingerprint: 'FP' }).ok, true);
  const second = pairing.issueCode();
  assert.deepEqual(pairing.claim({ clientNonce: NONCE, deviceName: 'b', proof: claimProof(second.code, NONCE, 'FP'), hostFingerprint: 'FP' }), { ok: false, reason: 'device-limit' });
});

// ── the gateway, end to end, against a stand-in API ─────────────────────────

let gateway;
let api;
let pairing;
let base;
let identity;
const seen = [];

before(async () => {
  // The stand-in API: records what reaches it; echoes WebSocket bytes.
  api = http.createServer((request, response) => {
    seen.push({ url: request.url, headers: request.headers });
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ path: request.url }));
  });
  api.on('upgrade', (request, socket) => {
    seen.push({ url: request.url, headers: request.headers, upgrade: true });
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (data) => socket.write(data));
  });
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));

  const labRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-build-'));
  fs.writeFileSync(path.join(labRoot, 'index.html'), `<!doctype html><link rel="stylesheet" href="s.css" media="print" onload="this.media='all'"><app-root></app-root>`);
  fs.writeFileSync(path.join(labRoot, 'main.js'), 'console.log(1)');
  fs.writeFileSync(path.join(labRoot, 'chunk-ABCD1234.js'), 'export {}');
  fs.mkdirSync(path.join(labRoot, 'i18n'));
  fs.writeFileSync(path.join(labRoot, 'i18n', 'ar.json'), '{}');
  pairing = store();
  identity = createGatewayIdentity({ dns: ['localhost'], ips: ['127.0.0.1'] });
  gateway = await startGateway({ ...identity, port: 0, bindHost: '127.0.0.1', apiPort: api.address().port, labRoot, pairing, log: () => undefined });
  base = `https://127.0.0.1:${gateway.server.address().port}`;
});

after(async () => {
  await gateway?.close();
  api?.close();
});

/** A request to the gateway, trusting its pinned certificate the way the desktop app does. */
function get(pathname, { credential, accept = 'application/json', cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      `${base}${pathname}`,
      {
        ca: identity.certPem,
        checkServerIdentity: () => undefined,
        headers: { Accept: accept, ...(credential ? { 'x-space-device': credential } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      },
      (response) => {
        let body = '';
        response.on('data', (c) => (body += c));
        response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      },
    );
    request.on('error', reject);
    request.end();
  });
}

test('before pairing, a PC gets "not paired" and nothing of the laboratory', async () => {
  assert.equal((await get('/host/hello')).status, 200);
  const page = await get('/', { accept: 'text/html' });
  assert.equal(page.status, 401);
  assert.match(page.body, /not paired/);
  assert.equal((await get('/api/patients')).status, 401);
  assert.ok(!seen.some((s) => s.url === '/patients'), 'the API never saw it');
});

test('the API is told which paired PC a request comes from — the gateway’s word, never the PC’s (D37)', async () => {
  const { code } = pairing.issueCode('branch reception');
  const paired = await pairWithHost({ url: base, code, deviceName: 'RECEPTION-PC' });
  const credential = `${paired.deviceId}.${paired.token}`;
  const forged = '0123456789abcdef01234567';
  const answered = await get('/api/copy/finish-check', { credential, headers: { 'x-space-paired-device': forged } });
  assert.equal(answered.status, 200);
  const reached = seen.find((s) => s.url === '/copy/finish-check');
  assert.equal(reached?.headers['x-space-paired-device'], paired.deviceId);
  // Unpaired: refused at the gateway, whatever it claims.
  const refused = await get('/api/copy/finish-other', { headers: { 'x-space-paired-device': forged } });
  assert.equal(refused.status, 401);
  assert.ok(!seen.some((s) => s.url === '/copy/finish-other'));
});

test('pairing pins the certificate this PC sees and returns a working credential', async () => {
  const { code } = pairing.issueCode('lab bench');
  const paired = await pairWithHost({ url: base, code, deviceName: 'BENCH-PC' });
  assert.equal(paired.fingerprint, gateway.fingerprint);
  const credential = `${paired.deviceId}.${paired.token}`;

  const proxied = await get('/api/patients?page=2', { credential });
  assert.equal(proxied.status, 200);
  const reached = seen.find((s) => s.url === '/patients?page=2');
  assert.ok(reached, 'the API received the path without /api');
  assert.equal(reached.headers['x-space-device'], undefined, 'the device credential is not passed on');
  assert.equal(reached.headers['x-forwarded-proto'], 'https');
  assert.ok(reached.headers['x-forwarded-for']);

  const byCookie = await get('/visits', { cookie: `space_device=${encodeURIComponent(credential)}`, accept: 'text/html' });
  assert.equal(byCookie.status, 200);
  assert.match(byCookie.body, /<app-root>/, 'a deep link gets the app');
  assert.match(byCookie.headers['content-security-policy'], /connect-src 'self';/);
  assert.match(byCookie.headers['content-security-policy'], /'unsafe-hashes' 'sha256-/);

  const outside = await get('/..%2f..%2fWindows%2fwin.ini', { credential, accept: 'text/html' });
  assert.match(outside.body, /<app-root>/, 'nothing outside the build is served');
});

test('a paired PC keeps hashed chunks for ever, and checks the translations again (304 while unchanged)', async () => {
  const { code } = pairing.issueCode('cache check');
  const paired = await pairWithHost({ url: base, code, deviceName: 'CACHE-PC' });
  const credential = `${paired.deviceId}.${paired.token}`;
  const chunk = await get('/chunk-ABCD1234.js', { credential, accept: '*/*' });
  assert.equal(chunk.headers['cache-control'], 'public, max-age=31536000, immutable');
  const ar = await get('/i18n/ar.json?v=1.1.2', { credential });
  assert.equal(ar.status, 200);
  assert.equal(ar.headers['cache-control'], 'no-cache');
  assert.ok(ar.headers.etag);
  const again = await get('/i18n/ar.json', { credential, headers: { 'If-None-Match': ar.headers.etag } });
  assert.equal(again.status, 304);
  assert.equal(again.body, '');
});

test('a wrong code is refused, and costs a try', async () => {
  pairing.issueCode();
  await assert.rejects(pairWithHost({ url: base, code: 'AAAA-BBBB-CCCC' }), (error) => error.reason === 'wrong-code');
});

/** A machine in the middle: terminates TLS with its own certificate and relays to the real server. */
async function middleman(forge) {
  const own = createGatewayIdentity({ dns: ['localhost'], ips: ['127.0.0.1'] });
  const relay = https.createServer({ key: own.keyPem, cert: own.certPem }, (request, response) => {
    let body = '';
    request.on('data', (c) => (body += c));
    request.on('end', () => {
      if (forge) {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        return response.end(JSON.stringify({ deviceId: 'abc', token: 'stolen', hostProof: 'forged' }));
      }
      const onward = https.request(`${base}${request.url}`, { method: request.method, headers: { 'Content-Type': 'application/json' }, rejectUnauthorized: false }, (reply) => {
        response.writeHead(reply.statusCode, reply.headers);
        reply.pipe(response);
      });
      onward.end(body);
    });
  });
  await new Promise((resolve) => relay.listen(0, '127.0.0.1', resolve));
  return { url: `https://127.0.0.1:${relay.address().port}`, close: () => relay.close() };
}

test('someone in the middle, relaying with their own certificate, cannot complete a pairing', async () => {
  const { code } = pairing.issueCode();
  const mitm = await middleman(false);
  await assert.rejects(pairWithHost({ url: mitm.url, code }), (error) => error.reason === 'wrong-code');
  mitm.close();
});

test('a fake server that answers on its own is never pinned', async () => {
  const fake = await middleman(true);
  await assert.rejects(pairWithHost({ url: fake.url, code: pairing.issueCode().code }), (error) => error.reason === 'host-not-proved');
  fake.close();
});

/** A raw WebSocket upgrade through the gateway; resolves with the status line and an echo. */
function upgrade(cookie) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: '127.0.0.1', port: gateway.server.address().port, ca: identity.certPem, checkServerIdentity: () => undefined }, () => {
      socket.write(
        ['GET /socket.io/?EIO=4&transport=websocket HTTP/1.1', 'Host: gateway', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', ...(cookie ? [`Cookie: ${cookie}`] : []), '', ''].join('\r\n'),
      );
    });
    let received = '';
    socket.on('data', (data) => {
      received += data.toString();
      if (received.includes('101') && !received.includes('ping-through')) socket.write('ping-through');
      if (received.includes('ping-through') || received.includes('401')) {
        socket.end();
        resolve(received);
      }
    });
    socket.on('error', reject);
  });
}

test('the socket upgrade is checked like any request, then joined through', async () => {
  assert.match(await upgrade(), /^HTTP\/1\.1 401/);
  const { code } = pairing.issueCode();
  const paired = await pairWithHost({ url: base, code });
  const through = await upgrade(`space_device=${encodeURIComponent(`${paired.deviceId}.${paired.token}`)}`);
  assert.match(through, /101 Switching Protocols/);
  assert.match(through, /ping-through/);
  assert.ok(seen.some((s) => s.upgrade && s.url.startsWith('/socket.io/')));
});

test('a removed PC is refused at its next request', async () => {
  const { code } = pairing.issueCode();
  const paired = await pairWithHost({ url: base, code });
  const credential = `${paired.deviceId}.${paired.token}`;
  assert.equal((await get('/api/x', { credential })).status, 200);
  pairing.revoke(paired.deviceId);
  assert.equal((await get('/api/x', { credential })).status, 401);
});

test(`pairing is slowed: more than ${CLAIMS_PER_MINUTE} attempts a minute are turned away`, async () => {
  const outcomes = [];
  for (let i = 0; i < CLAIMS_PER_MINUTE + 2; i++) {
    outcomes.push(await pairWithHost({ url: base, code: 'ZZZZ-ZZZZ-ZZZZ' }).then(() => 'paired', (error) => error.reason));
  }
  assert.ok(outcomes.includes('too-many-attempts'), outcomes.join(','));
});
