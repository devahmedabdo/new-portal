'use strict';

/**
 * Space Link on the laboratory's server (D38): the request it signs, linking a
 * phone with a code, and the whole way through — a tunnel to a relay, a phone
 * linked, the lab app, its API and its socket reached — over real sockets.
 *
 * The relay here is a few lines that do what the platform's does (backend
 * apps/link/src/relay.ts, with its own tests): admit, then turn each client
 * connection into a CONNECT stream in the tunnel. That the real relay admits
 * what this server sends is proved against it in ARCHITECTURE.md (D38).
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const http2 = require('node:http2');
const net = require('node:net');
const { createServer: tlsServer } = require('node:tls');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { DEFAULTS, apiEntry, loadServerConfig, paths, writeServerConfig } = require('../server/config');
const { admin } = require('../server/admin');
const { PairingStore } = require('../server/pairing');
const { SpaceLink, bytesOnly, linkAllowed, linkSite, deviceNameFrom, CLAIMS_PER_MINUTE } = require('../server/space-link');
const { createGatewayIdentity } = require('../server/cert');
const { canonicalJson, linkRequest, tunnelHeaders } = require('../server/space-link-request');
const { linkAddress, linkRelay } = require('../src/shared/platform');

const lab = { id: '65a000000000000000000001', code: 'AlNour', name: 'معمل <النور>' };
const installationPem = () => crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const until = async (check, ms = 5000) => {
  for (const end = Date.now() + ms; !(await check()); ) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

test('the request is the platform’s: canonical bytes, signed by the installation it names', () => {
  // The same bytes the backend's canonicalJson makes: keys sorted at every level, no spaces.
  assert.equal(canonicalJson({ b: 1, a: { d: [true, null, 'x'], c: 'é' }, z: undefined }), '{"a":{"c":"é","d":[true,null,"x"]},"b":1}');
  const pem = installationPem();
  const request = linkRequest(lab, pem, new Date('2026-12-02T10:00:00Z'));
  const { signature, ...body } = request;
  const key = crypto.createPublicKey({ key: Buffer.from(body.installationKey, 'base64'), format: 'der', type: 'spki' });
  assert.equal(crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('base64url'), body.installation);
  assert.ok(crypto.verify(null, Buffer.from(canonicalJson(body)), key, Buffer.from(signature, 'base64')));
  assert.equal(body.createdAt, '2026-12-02T10:00:00.000Z');
  assert.equal(body.machine, undefined, 'no PC: the relay leaves that to this server');
  // The headers carry the licence as it is, and that request.
  const licence = { payload: { laboratory: lab, features: 'all' }, signature: 'x' };
  const headers = tunnelHeaders(JSON.stringify(licence), pem);
  assert.deepEqual(JSON.parse(Buffer.from(headers['x-space-link-licence'], 'base64url').toString()), licence);
  assert.equal(JSON.parse(Buffer.from(headers['x-space-link-request'], 'base64url').toString()).laboratory.code, 'AlNour');
});

test('runs only under a usable licence that includes it', () => {
  assert.equal(linkAllowed({ state: 'valid', license: { features: 'all' } }), true);
  assert.equal(linkAllowed({ state: 'grace', license: { features: ['integrations.link'] } }), true);
  assert.equal(linkAllowed({ state: 'valid', license: { features: ['integrations.whatsapp'] } }), false);
  assert.equal(linkAllowed({ state: 'expired', license: { features: 'all' } }), false);
  assert.equal(linkAllowed(null), false);
});

test('its address is the laboratory’s code under link.spacea.dev; a released one is never pointed elsewhere', () => {
  assert.equal(linkAddress('AlNour'), 'https://alnour.link.spacea.dev');
  assert.equal(linkAddress('not a label'), null);
  assert.equal(linkRelay({ packaged: true, env: { SPACE_LINK_RELAY: 'http://evil' } }), 'https://link.spacea.dev');
  assert.equal(linkRelay({ packaged: false, env: { SPACE_LINK_RELAY: 'http://127.0.0.1:5105/' } }), 'http://127.0.0.1:5105');
});

test('a phone links with the code itself — once, typed loosely, with five tries for all', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-link-pair-'));
  try {
    const store = new PairingStore(dir);
    assert.deepEqual(store.claimCode({ code: 'AAAA-BBBB-CCCC', deviceName: 'x' }), { ok: false, reason: 'no-code' });
    const { code } = store.issueCode('for the manager');
    assert.deepEqual(store.claimCode({ code: 'short', deviceName: 'x' }), { ok: false, reason: 'bad-request' });
    assert.deepEqual(store.claimCode({ code: '0000-0000-0000', deviceName: 'x' }), { ok: false, reason: 'wrong-code' });
    assert.equal(store.liveCodes()[0].triesLeft, 4);
    // Lower case, spaces instead of dashes, the letter O for zero: still the code.
    const typed = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o');
    const linked = store.claimCode({ code: typed, deviceName: '' });
    assert.equal(linked.ok, true);
    assert.equal(store.devices()[0].name, 'for the manager', 'no name typed: the code’s label');
    assert.ok(store.verify(linked.credential));
    assert.deepEqual(store.claimCode({ code, deviceName: 'again' }), { ok: false, reason: 'no-code' }, 'used up');
    // Five wrong tries spend it.
    const second = store.issueCode().code;
    for (let i = 0; i < 5; i++) store.claimCode({ code: '0000-0000-0000', deviceName: 'x' });
    assert.deepEqual(store.claimCode({ code: second, deviceName: 'x' }), { ok: false, reason: 'no-code' });
    // Removed: refused at its next request.
    store.revoke(linked.deviceId);
    assert.equal(store.verify(linked.credential), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a device is named from its browser when nobody types a name', () => {
  assert.equal(deviceNameFrom('Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Mobile Safari/537.36'), 'Android');
  assert.equal(deviceNameFrom('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)'), 'iPhone');
  assert.equal(deviceNameFrom('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
  assert.equal(deviceNameFrom(undefined), 'Browser');
});

/**
 * A relay that does what the platform's does, minus the licence check (the backend's tests hold that).
 * `tls`: behind HTTPS, as the real one is (nginx at link.spacea.dev) — `ca` is then its certificate.
 */
async function miniRelay({ refuse = null, tls = false } = {}) {
  /** @type {http2.ClientHttp2Session | null} */
  let session = null;
  const seen = [];
  const tunnelServer = http.createServer((_q, r) => r.writeHead(404).end());
  tunnelServer.on('upgrade', (request, socket, head) => {
    seen.push(request.headers);
    if (refuse) {
      const body = JSON.stringify({ reason: refuse });
      return socket.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`);
    }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: space-link\r\nConnection: Upgrade\r\n\r\n');
    if (head?.length) socket.unshift(head);
    session = http2.connect('http://laboratory.invalid', { createConnection: () => socket });
    session.on('error', () => undefined);
    session.on('close', () => (session = null));
  });
  const clientServer = net.createServer((client) => {
    client.once('data', (first) => {
      client.pause();
      if (!session) return client.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      const stream = session.request({ ':method': 'CONNECT', ':authority': 'laboratory.invalid:80' });
      stream.on('error', () => client.destroy());
      stream.on('close', () => !client.destroyed && client.end());
      client.on('error', () => stream.destroy());
      // As the platform's relay: the phone gone, its stream is cancelled.
      client.on('close', () => !stream.closed && stream.close(http2.constants.NGHTTP2_CANCEL));
      stream.write(first);
      client.pipe(stream);
      stream.pipe(client);
      client.resume();
    });
  });
  const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  const tunnelPort = await listen(tunnelServer);
  const clientPort = await listen(clientServer);
  // As nginx does in front of the real relay: TLS ends here, and the bytes go on to the relay as they are.
  const identity = tls ? createGatewayIdentity({ dns: ['localhost'], ips: ['127.0.0.1'] }) : null;
  const open = new Set();
  const front = identity
    ? tlsServer({ key: identity.keyPem, cert: identity.certPem }, (clear) => {
        open.add(clear);
        clear.on('close', () => open.delete(clear));
        const relay = net.connect(tunnelPort, '127.0.0.1');
        clear.on('error', () => relay.destroy());
        relay.on('error', () => clear.destroy());
        clear.pipe(relay).pipe(clear);
      })
    : null;
  const frontPort = front ? await listen(front) : null;
  return {
    url: front ? `https://127.0.0.1:${frontPort}` : `http://127.0.0.1:${tunnelPort}`,
    ca: identity?.certPem,
    clientPort,
    seen,
    connected: () => !!session,
    drop: () => session?.destroy(),
    close: () => {
      session?.destroy();
      tunnelServer.closeAllConnections();
      return Promise.all([
        new Promise((r) => tunnelServer.close(r)),
        new Promise((r) => clientServer.close(r)),
        front ? new Promise((r) => (front.close(r), open.forEach((s) => s.destroy()))) : null,
      ]);
    },
  };
}

/** The lab API on this PC: says what reached it, and echoes on its socket. */
async function fakeApi() {
  const reached = [];
  const server = http.createServer((request, response) => {
    reached.push({ url: request.url, headers: request.headers });
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ path: request.url }));
  });
  const upgraded = new Set();
  server.on('upgrade', (_request, socket) => {
    upgraded.add(socket);
    socket.on('close', () => upgraded.delete(socket));
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (data) => socket.write(`echo ${data}`));
    // As socket.io's WebSocket does: the other side ended, so does it.
    socket.on('end', () => socket.end());
  });
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  return {
    port,
    reached,
    /** Sockets still open on the API: none once the phone is gone. */
    upgraded,
    close: () => {
      server.closeAllConnections();
      for (const socket of upgraded) socket.destroy();
      return new Promise((r) => server.close(r));
    },
  };
}

/** A phone's request through the relay: as the platform's nginx sends it (its address in X-Real-IP, the connection closed after). */
function phone(relay, { path: route = '/', method = 'GET', cookie = '', body = '', accept = 'text/html' } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: relay.clientPort,
        path: route,
        method,
        headers: {
          Host: 'alnour.link.spacea.dev',
          Connection: 'close',
          Accept: accept,
          'X-Real-IP': '198.51.100.7',
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)',
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : {}),
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (text += chunk));
        response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: text }));
      },
    );
    request.on('error', reject);
    if (body) request.write(body);
    request.end();
  });
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-link-'));
  const labRoot = path.join(dir, 'lab');
  fs.mkdirSync(labRoot);
  fs.writeFileSync(path.join(labRoot, 'index.html'), '<!doctype html><html><body><app-root></app-root><script src="main-ABC123.js"></script></body></html>');
  fs.writeFileSync(path.join(labRoot, 'main-ABC123.js'), 'console.log("lab")');
  const devices = new PairingStore(path.join(dir, 'devices'));
  return { dir, labRoot, devices };
}

test('the whole way: a tunnel, a phone linked with a code, then the lab app, its API and its socket', async () => {
  const { dir, labRoot, devices } = setup();
  const relay = await miniRelay();
  const api = await fakeApi();
  const lines = [];
  const site = linkSite({ labRoot, apiPort: api.port, devices, labName: () => lab.name, version: '1.1.19', log: (l) => lines.push(l) });
  const pem = installationPem();
  const link = new SpaceLink({
    relayUrl: relay.url,
    site,
    headers: () => tunnelHeaders(JSON.stringify({ payload: { laboratory: lab }, signature: 's' }), pem),
    log: (l) => lines.push(l),
    backoff: () => 50,
  });
  try {
    link.start();
    await until(() => link.status().state === 'connected');
    // It showed the relay who it is.
    assert.ok(relay.seen[0]['x-space-link-licence'] && relay.seen[0]['x-space-link-request']);
    assert.equal(relay.seen[0].upgrade, 'space-link');

    // Not linked: a page goes to the link page, the API is refused, nothing of the laboratory is served.
    assert.equal((await phone(relay, { path: '/patients' })).headers.location, '/link/pair');
    assert.deepEqual(JSON.parse((await phone(relay, { path: '/api/patients', accept: 'application/json' })).body), { reason: 'not-linked' });
    assert.equal((await phone(relay, { path: '/main-ABC123.js', accept: '*/*' })).status, 401);
    assert.equal(api.reached.length, 0);

    const pairPage = await phone(relay, { path: '/link/pair' });
    assert.equal(pairPage.status, 200);
    assert.ok(pairPage.body.includes('معمل &lt;النور&gt;'), 'the laboratory’s name, escaped');
    assert.match(pairPage.headers['content-security-policy'], /default-src 'none'/);
    assert.equal(pairPage.headers['x-frame-options'], 'DENY');

    const { code } = devices.issueCode();
    const wrong = await phone(relay, { path: '/link/pair', method: 'POST', body: 'code=0000-0000-0000&name=' });
    assert.equal(wrong.status, 403);
    assert.ok(wrong.body.includes('الرمز غير صحيح'));

    const right = await phone(relay, { path: '/link/pair', method: 'POST', body: `code=${encodeURIComponent(code)}&name=` });
    assert.equal(right.status, 303);
    assert.equal(right.headers.location, '/');
    const setCookie = String(right.headers['set-cookie']);
    assert.match(setCookie, /^space_link=[0-9a-f]{24}\.[A-Za-z0-9_-]+; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
    const cookie = setCookie.split(';')[0];
    assert.equal(devices.devices()[0].name, 'iPhone', 'named from its browser');
    assert.ok(lines.some((l) => l.includes('linked "iPhone"') && l.includes('198.51.100.7')));

    // Linked: the lab app, its files, its API — the link cookie never reaches the API.
    const index = await phone(relay, { path: '/visits', cookie });
    assert.equal(index.status, 200);
    assert.ok(index.body.includes('<app-root>'));
    assert.ok((await phone(relay, { path: '/main-ABC123.js', cookie, accept: '*/*' })).body.includes('console.log'));
    const answer = await phone(relay, { path: '/api/patients?page=2', cookie: `${cookie}; other=1`, accept: 'application/json' });
    assert.deepEqual(JSON.parse(answer.body), { path: '/patients?page=2' });
    const reached = api.reached.at(-1);
    assert.equal(reached.headers.cookie, 'other=1');
    assert.equal(reached.headers['x-forwarded-for'], '198.51.100.7');
    assert.equal((await phone(relay, { path: '/link/pair', cookie })).headers.location, '/', 'already linked');

    // The socket: refused without the cookie, joined through with it.
    const upgrade = (withCookie) =>
      new Promise((resolve, reject) => {
        const socket = net.connect(relay.clientPort, '127.0.0.1', () =>
          socket.write(
            `GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\nHost: alnour.link.spacea.dev\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${withCookie ? `Cookie: ${cookie}\r\n` : ''}\r\n`,
          ),
        );
        let text = '';
        socket.on('data', (data) => {
          text += data;
          if (text.includes(' 101 ') && !text.includes('echo')) socket.write('hello');
          if (text.includes('echo hello') || text.includes(' 401 ')) {
            socket.destroy();
            resolve(text);
          }
        });
        socket.on('error', reject);
      });
    assert.match(await upgrade(false), / 401 /);
    assert.match(await upgrade(true), /echo hello/);
    // The phone gone, its connection to the API is closed too — never left half-open.
    await until(() => api.upgraded.size === 0);

    // Removed on This PC: refused at its next request.
    devices.revoke(devices.devices()[0].id);
    assert.equal((await phone(relay, { path: '/api/patients', cookie, accept: 'application/json' })).status, 401);

    // The tunnel dropped (the relay restarted, the line blinked): it dials in again by itself.
    relay.drop();
    await until(() => link.status().state !== 'connected');
    await until(() => link.status().state === 'connected');
    assert.equal(relay.seen.length, 2);
  } finally {
    await link.stop();
    assert.equal(link.status().state, 'stopped');
    await relay.close();
    await api.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('what the HTTP server writes reaches a tunnel stream as bytes, never as strings', async () => {
  // A stream that, like an Http2Stream, does not decode strings itself.
  const reached = [];
  const { Writable } = require('node:stream');
  const sink = new Writable({
    decodeStrings: false,
    write(chunk, encoding, done) {
      reached.push({ bytes: Buffer.isBuffer(chunk), text: Buffer.isBuffer(chunk) ? chunk.toString('latin1') : chunk, encoding });
      done();
    },
  });
  bytesOnly(sink);
  sink.write('HTTP/1.1 200 OK\r\n', 'latin1');
  sink.write(Buffer.from('body'));
  sink.write('é', () => undefined);
  await new Promise((resolve) => sink.end('end', 'latin1', resolve));
  assert.ok(reached.every((r) => r.bytes));
  assert.deepEqual(reached.map((r) => r.text), ['HTTP/1.1 200 OK\r\n', 'body', Buffer.from('é').toString('latin1'), 'end']);
});

test('the API’s answers arrive whole, many headers and all (strings are written to the tunnel as bytes)', async () => {
  const { dir, labRoot, devices } = setup();
  const relay = await miniRelay();
  // As the lab API answers: a score of headers (helmet, CORS, the version, the request id …).
  const server = http.createServer((request, response) => {
    const headers = { 'Content-Type': 'application/json; charset=utf-8' };
    for (let i = 0; i < 24; i++) headers[`x-header-${i}`] = `${'value-'.repeat(12)}${i}-${request.url}`;
    response.writeHead(200, headers);
    // The head first, the body a moment later — as an API that answers from its database.
    response.flushHeaders();
    setTimeout(() => response.end(JSON.stringify({ url: request.url, pad: 'x'.repeat(2000) })), 2);
  });
  const apiPort = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  const site = linkSite({ labRoot, apiPort, devices, labName: () => 'Lab', log: () => undefined });
  // Every connection the site is handed writes bytes only (bytesOnly): an own `write`, not the stream's.
  const handed = [];
  site.prependListener('connection', (socket) => handed.push(Object.prototype.hasOwnProperty.call(socket, 'write')));
  const link = new SpaceLink({ relayUrl: relay.url, site, headers: () => ({}), log: () => undefined, backoff: () => 50 });
  try {
    link.start();
    await until(() => link.status().state === 'connected');
    const { code } = devices.issueCode();
    const cookie = String((await phone(relay, { path: '/link/pair', method: 'POST', body: `code=${code}` })).headers['set-cookie']).split(';')[0];
    for (let i = 0; i < 60; i++) {
      const answer = await phone(relay, { path: `/api/item/${i}`, cookie, accept: 'application/json' });
      assert.equal(answer.status, 200);
      assert.equal(answer.headers['x-header-23'], `${'value-'.repeat(12)}23-/item/${i}`);
      assert.equal(JSON.parse(answer.body).url, `/item/${i}`);
    }
    assert.ok(handed.length > 60 && handed.every(Boolean), 'every stream wrapped');
  } finally {
    await link.stop();
    await relay.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('over HTTPS, as the real relay is, the tunnel opens and carries a phone’s request', async () => {
  // 2026-12-03: against link.spacea.dev the link said «connecting» for ever and logged nothing — the
  // upgraded socket was TLS with no ALPN, which the HTTP/2 server took for HTTP/1 and destroyed.
  const { dir, labRoot, devices } = setup();
  const relay = await miniRelay({ tls: true });
  const lines = [];
  const site = linkSite({ labRoot, apiPort: 1, devices, labName: () => 'Lab', log: () => undefined });
  const link = new SpaceLink({ relayUrl: relay.url, ca: relay.ca, site, headers: () => ({}), log: (l) => lines.push(l), backoff: () => 50 });
  try {
    assert.match(relay.url, /^https:/);
    link.start();
    await until(() => link.status().state === 'connected');
    assert.ok(relay.connected());
    assert.ok(lines.includes('space link: connected'));
    // Something of the laboratory's answers through it: an unlinked phone is sent to the link page.
    assert.equal((await phone(relay, { path: '/patients' })).headers.location, '/link/pair');
  } finally {
    await link.stop();
    await relay.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('linking is slowed: more than ten attempts a minute are turned away', async () => {
  const { dir, labRoot, devices } = setup();
  const relay = await miniRelay();
  const site = linkSite({ labRoot, apiPort: 1, devices, labName: () => 'Lab', log: () => undefined });
  const link = new SpaceLink({ relayUrl: relay.url, site, headers: () => ({}), log: () => undefined, backoff: () => 50 });
  try {
    link.start();
    await until(() => link.status().state === 'connected');
    devices.issueCode();
    const answers = [];
    for (let i = 0; i <= CLAIMS_PER_MINUTE; i++) answers.push((await phone(relay, { path: '/link/pair', method: 'POST', body: 'code=1111-1111-1111' })).status);
    assert.deepEqual(answers.slice(0, CLAIMS_PER_MINUTE), Array(CLAIMS_PER_MINUTE).fill(403));
    assert.equal(answers.at(-1), 429);
  } finally {
    await link.stop();
    await relay.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a refusal is kept with its reason, and the relay unreachable is said as such', async () => {
  const relay = await miniRelay({ refuse: 'not-included' });
  const site = http.createServer();
  const refused = new SpaceLink({ relayUrl: relay.url, site, headers: () => ({}), log: () => undefined, backoff: () => 50 });
  refused.start();
  try {
    await until(() => refused.status().state === 'refused');
    assert.equal(refused.status().reason, 'not-included');
  } finally {
    await refused.stop();
    await relay.close();
  }
  const nowhere = new SpaceLink({ relayUrl: 'http://127.0.0.1:1', site, headers: () => ({}), log: () => undefined, backoff: () => 50 });
  nowhere.start();
  try {
    await until(() => nowhere.status().state === 'unreachable');
    assert.equal(nowhere.status().reason, 'ECONNREFUSED');
  } finally {
    await nowhere.stop();
  }
  // No licence to show: said, not thrown.
  const unlicensed = new SpaceLink({ relayUrl: 'http://127.0.0.1:1', site, headers: () => JSON.parse('{'), log: () => undefined, backoff: () => 50 });
  unlicensed.start();
  assert.deepEqual([unlicensed.status().state, unlicensed.status().reason], ['refused', 'no-licence']);
  await unlicensed.stop();
});

test('This PC’s commands: on and off in server.json, a code only while on, a device removed', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-link-admin-'));
  const current = path.join(base, 'root', 'current');
  const dataDir = path.join(base, 'data');
  const touch = (file, text = '') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  touch(apiEntry(path.join(current, 'api')));
  touch(path.join(current, 'node', 'node.exe'));
  touch(path.join(current, 'mongodb', 'bin', 'mongod.exe'));
  writeServerConfig(dataDir, {
    ...DEFAULTS,
    serverRoot: path.join(current, 'api'),
    node: path.join(current, 'node', 'node.exe'),
    programDir: path.join(current, 'server'),
    mongod: { ...DEFAULTS.mongod, binary: path.join(current, 'mongodb', 'bin', 'mongod.exe') },
  });
  touch(paths(dataDir).status, JSON.stringify({ link: { address: 'https://alnour.link.spacea.dev' } }));
  const dir = `--data-dir=${dataDir}`;
  try {
    assert.equal(loadServerConfig(dataDir).link.enabled, false, 'off until the laboratory switches it on');
    await assert.rejects(admin(['link-pair', dir]), /switched off/);
    assert.deepEqual(await admin(['link-on', dir]), { enabled: true });
    assert.equal(loadServerConfig(dataDir).link.enabled, true);
    const issued = await admin(['link-pair', dir, '--label=Manager']);
    assert.match(issued.code, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    assert.equal(issued.address, 'https://alnour.link.spacea.dev');
    // Scanned, the QR opens the link page with the code in it; this fake server has no encoder, so no QR.
    assert.equal(issued.url, `https://alnour.link.spacea.dev/link/pair?code=${issued.code}`);
    assert.equal(issued.qr, null);
    // The code is good on the server's own store.
    const store = new PairingStore(paths(dataDir).linkDevices);
    const linked = store.claimCode({ code: issued.code, deviceName: '' });
    assert.equal(linked.ok, true);
    const listed = await admin(['link-devices', dir]);
    assert.equal(listed.devices[0].name, 'Manager');
    assert.equal(listed.devices[0].tokenHash, undefined, 'never the hash');
    const audited = [];
    assert.deepEqual(await admin(['link-revoke', dir, `--device=${linked.deviceId}`], { audit: async (a, d) => void audited.push([a, d]) }), { revoked: linked.deviceId });
    assert.deepEqual(audited, [['revoked', { deviceId: linked.deviceId }]]);
    await assert.rejects(admin(['link-revoke', dir, '--device=nope']), /No linked device/);
    assert.deepEqual(await admin(['link-off', dir]), { enabled: false });
    assert.equal(loadServerConfig(dataDir).link.enabled, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/** The backend beside this workspace, when it is there: its encoder, and its own QR function to hold the mirror to. */
const BACKEND = process.env.SPACE_SASS_DIR || 'D:/Back-End/space-sass';
const backendQr = path.join(BACKEND, 'dist/apps/lab/apps/lab/src/modules/patient-access/patient-qr.js');
const haveBackend = fs.existsSync(path.join(BACKEND, 'node_modules', 'qrcode')) && fs.existsSync(backendQr);

test('the QR is the lab API’s own: the same path its patient link prints, from the server’s own encoder', { skip: !haveBackend && 'no backend build beside this workspace' }, () => {
  const { qrPath, serverQr } = require('../server/qr-path');
  const url = 'https://alnour.link.spacea.dev/link/pair?code=ABCD-EFGH-JKMN';
  const ours = serverQr(BACKEND, url);
  assert.ok(ours && ours.size > 20 && /^M\d/.test(ours.path));
  assert.deepEqual(ours, require(backendQr).qrPath(url), 'mirrors patient-qr.ts');
  assert.deepEqual(qrPath(url, require(path.join(BACKEND, 'node_modules', 'qrcode'))), ours);
  // No encoder where the server has none: no QR, and the code is shown alone.
  assert.equal(serverQr(os.tmpdir(), url), null);
});

test('the code’s window: the QR, the address and the code — no script, nothing it may load, everything escaped', () => {
  const { linkCodePage } = require('../src/main/link-code-window');
  const html = linkCodePage({ language: 'ar', address: 'https://alnour.link.spacea.dev', code: 'ABCD-EFGH-JKMN', qr: { size: 29, path: 'M2 2h7v1h-7z' } });
  assert.match(html, /content="default-src 'none'; style-src 'unsafe-inline'"/);
  assert.ok(!/<script/i.test(html));
  assert.match(html, /viewBox="0 0 29 29"/);
  assert.ok(html.includes('d="M2 2h7v1h-7z"'));
  assert.ok(html.includes('ABCD-EFGH-JKMN') && html.includes('https://alnour.link.spacea.dev'));
  assert.match(html, /dir="rtl"/);
  const hostile = linkCodePage({ language: 'en', address: '"><script>x()</script>', code: '<b>', qr: null });
  assert.ok(!hostile.includes('<script>') && !hostile.includes('<b>') && !hostile.includes('<svg'));
  assert.match(hostile, /dir="ltr"/);
});

test('opened from the QR, the link page has the code filled in — and draws nothing else it is given', async () => {
  const { dir, labRoot, devices } = setup();
  const relay = await miniRelay();
  const site = linkSite({ labRoot, apiPort: 1, devices, labName: () => 'Lab', log: () => undefined });
  const link = new SpaceLink({ relayUrl: relay.url, site, headers: () => ({}), log: () => undefined, backoff: () => 50 });
  try {
    link.start();
    await until(() => link.status().state === 'connected');
    const filled = await phone(relay, { path: '/link/pair?code=ABCD-EFGH-JKMN' });
    assert.match(filled.body, /name="code"[^>]*value="ABCD-EFGH-JKMN"/);
    assert.ok(!/name="code"[^>]*autofocus/.test(filled.body), 'filled: the button, not the field');
    const hostile = await phone(relay, { path: `/link/pair?code=${encodeURIComponent('"><script>alert(1)</script>')}` });
    assert.ok(!hostile.body.includes('<script>'));
    assert.match(hostile.body, /name="code"[^>]*value=""/);
  } finally {
    await link.stop();
    await relay.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
