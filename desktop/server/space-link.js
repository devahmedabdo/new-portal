// @ts-check
'use strict';

const http = require('node:http');
const http2 = require('node:http2');
const https = require('node:https');
const { Duplex } = require('node:stream');

const { apiPath, cookieOf, json, labFiles, proxyToApi, upgradeToApi, upstreamHeaders } = require('./serve-lab');

/**
 * Space Link on the laboratory's server (D38): the laboratory reachable from a
 * phone, a branch or home at `https://<code>.link.spacea.dev`, with no fixed IP
 * and nothing opened on its router.
 *
 *   SpaceLink      dials OUT to the platform's relay (backend `apps/link`) and
 *                  keeps that one connection open — HTTP/2 inside it, the relay
 *                  the client: each connection a phone makes arrives as one
 *                  CONNECT stream. Reconnects by itself, slower each time.
 *   linkSite()     what those streams reach: an HTTP server with no port of its
 *                  own. A phone not linked yet gets the "link this device" page
 *                  and nothing else; a linked one gets the lab app, its API and
 *                  its socket — the gateway's layout (serve-lab.js) — and then
 *                  signs in to the laboratory like anyone.
 *
 * A phone is linked once, with a ONE-TIME CODE the server's administrator
 * issues on This PC → Space Link (admin.js `link-pair`, elevated): 12
 * characters, ten minutes, five tries, ten attempts a minute from anywhere.
 * It then carries a cookie only this server can check (the token's hash is
 * all it keeps), and is removed from the same screen.
 *
 * What passes is between the phone and this PC: the relay keeps nothing and
 * logs no content. It is encrypted on the internet (HTTPS to the platform,
 * HTTPS from this PC to it); the platform's server is where the two meet — as
 * a cloud laboratory's data lives there — until the relay has a server of its
 * own and can pass TLS untouched (ARCHITECTURE.md, D38).
 */

/** The cookie a linked device carries. */
const COOKIE = 'space_link';
/** At most this many link attempts a minute, from anywhere. */
const CLAIMS_PER_MINUTE = 10;
/** A cookie lasts this long (Chrome's ceiling is 400 days); removing the device ends it sooner. */
const COOKIE_MAX_AGE_S = 400 * 24 * 3600;
const PING_EVERY_MS = 25_000;
/** Per stream: the default 64 KB would cap a page to 64 KB per round trip. */
const STREAM_WINDOW = 1024 * 1024;

/** How long to wait after the relay refused, by its reason: none of these is fixed by trying again at once. */
const REFUSAL_WAIT_MS = { clock: 5 * 60_000, 'not-included': 30 * 60_000, expired: 30 * 60_000, licence: 30 * 60_000 };

const escapeHtml = (/** @type {string} */ text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** A name for a device from its browser, when the person types none. @param {string | undefined} agent */
function deviceNameFrom(agent) {
  const ua = String(agent ?? '');
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'Mac';
  return 'Browser';
}

const MESSAGES = {
  'wrong-code': ['الرمز غير صحيح. راجعه وحاول مرة أخرى.', 'That code is not right. Check it and try again.'],
  'no-code': ['لا يوجد رمز ربط صالح الآن: اطلب رمزًا جديدًا، فكل رمز صالح عشر دقائق.', 'No link code is valid now: ask for a new one — each lasts ten minutes.'],
  'too-many-attempts': ['محاولات كثيرة. انتظر دقيقة ثم حاول.', 'Too many attempts. Wait a minute and try again.'],
  'device-limit': ['وصل المعمل لأقصى عدد من الأجهزة المربوطة. احذف جهازًا من «سبيس لينك» على كمبيوتر السيرفر.', 'The laboratory has linked as many devices as it may. Remove one under Space Link on the server PC.'],
  'bad-request': ['اكتب الرمز كما ظهر: 12 حرفًا ورقمًا.', 'Type the code as shown: 12 letters and digits.'],
};

/**
 * The "link this device" page. Self-contained: no script, a plain form. `code` fills the field — the
 * QR on This PC opens this page as `/link/pair?code=…`, so a scan leaves one tap.
 * @param {{ labName: string, error?: keyof typeof MESSAGES, code?: string }} input
 */
function pairPage({ labName, error, code = '' }) {
  const [ar, en] = error ? MESSAGES[error] : ['', ''];
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Space Link — ${escapeHtml(labName)}</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#1f2937;--muted:#6b7280;--line:#e5e7eb;--accent:#0f766e;--bad:#b91c1c;--bad-bg:#fef2f2}
@media (prefers-color-scheme:dark){:root{--bg:#0f172a;--card:#111827;--ink:#e5e7eb;--muted:#9ca3af;--line:#374151;--accent:#2dd4bf;--bad:#fca5a5;--bad-bg:#3f1d1d}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--ink);font-family:system-ui,"Segoe UI",Tahoma,sans-serif}
main{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px}
.brand{font-size:13px;color:var(--accent);font-weight:600;letter-spacing:.02em;margin-bottom:6px}
h1{font-size:20px;margin:0 0 8px;line-height:1.5}p{margin:0 0 16px;color:var(--muted);line-height:1.7;font-size:14px}
label{display:block;font-size:14px;font-weight:600;margin:14px 0 6px}
input{width:100%;font:inherit;font-size:16px;padding:12px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit}
input[name=code]{letter-spacing:.12em;text-transform:uppercase;text-align:center}
button{margin-top:18px;width:100%;font:inherit;font-weight:600;font-size:16px;padding:12px;border:0;border-radius:10px;background:var(--accent);color:#fff;cursor:pointer}
.error{background:var(--bad-bg);color:var(--bad);border-radius:10px;padding:10px 12px;font-size:14px;margin-bottom:8px}
.en{direction:ltr;text-align:left;font-size:12px;margin:18px 0 0;border-top:1px solid var(--line);padding-top:12px}
</style></head><body><main>
<div class="brand">Space Link</div>
<h1>ربط هذا الجهاز بـ${escapeHtml(labName)}</h1>
<p>على كمبيوتر سيرفر المعمل افتح «هذا الكمبيوتر ← سبيس لينك ← اربط جهازًا»، واكتب الرمز الذي يظهر. يُطلب مرة واحدة لكل جهاز، ثم تسجّل الدخول بحسابك كالمعتاد.</p>
${error ? `<div class="error" role="alert">${escapeHtml(ar)}</div>` : ''}
<form method="post" action="/link/pair" autocomplete="off">
<label for="code">رمز الربط</label>
<input id="code" name="code" dir="ltr" required maxlength="20" value="${escapeHtml(code)}" inputmode="text" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX"${code ? '' : ' autofocus'}>
<label for="name">اسم هذا الجهاز (اختياري)</label>
<input id="name" name="name" maxlength="60" placeholder="مثلًا: موبايل المدير">
<button type="submit">اربط هذا الجهاز</button>
</form>
<p class="en">${error ? `${escapeHtml(en)} ` : ''}Link this device to ${escapeHtml(labName)}: on the laboratory's server PC open This PC → Space Link → Link a device, and type the code it shows. Asked once per device; then sign in as usual.</p>
</main></body></html>`;
}

/** Headers for the link page: nothing it does not need, and never inside a frame. */
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

/**
 * The site a phone reaches through the tunnel. An HTTP server that never
 * listens: SpaceLink hands it each stream as a connection.
 *
 * @param {{ labRoot: string, apiPort: number, devices: import('./pairing').PairingStore,
 *   labName: () => string, version?: string | null, log: (line: string) => void,
 *   audit?: (action: 'linked', details: Record<string, unknown>) => void, now?: () => number }} options
 */
function linkSite(options) {
  const { apiPort, devices, log } = options;
  const now = options.now ?? Date.now;
  const serveLab = labFiles(options.labRoot);
  /** @type {number[]} */
  let claims = [];

  /** The client's address, as the platform's nginx saw it (the relay passes the header through). @param {http.IncomingMessage} request */
  const clientOf = (request) => String(request.headers['x-real-ip'] ?? '').slice(0, 64) || 'space-link';
  const headersFor = (/** @type {http.IncomingMessage} */ request) => upstreamHeaders(request, { cookie: COOKIE, client: clientOf(request) });

  /** @param {http.IncomingMessage} request */
  const linked = (request) => {
    const device = devices.verify(cookieOf(request, COOKIE));
    if (device) devices.seen(device.id);
    return device;
  };

  /** @param {http.ServerResponse} response @param {number} status @param {keyof typeof MESSAGES} [error] @param {string} [code] */
  const page = (response, status, error, code) => {
    response.writeHead(status, PAGE_HEADERS);
    response.end(pairPage({ labName: options.labName(), error, code }));
  };

  /** POST /link/pair: the code and a name, as a plain form. @param {http.IncomingMessage} request @param {http.ServerResponse} response */
  function claim(request, response) {
    const at = now();
    claims = claims.filter((t) => at - t < 60_000);
    if (claims.length >= CLAIMS_PER_MINUTE) return page(response, 429, 'too-many-attempts');
    claims.push(at);
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) request.destroy();
    });
    request.on('end', () => {
      const form = new URLSearchParams(body);
      const name = (form.get('name') ?? '').trim() || deviceNameFrom(request.headers['user-agent']);
      const result = devices.claimCode({ code: form.get('code') ?? '', deviceName: name });
      const from = clientOf(request);
      if (!result.ok) {
        log(`space link: refused a link from ${from} (${result.reason})`);
        return page(response, result.reason === 'device-limit' ? 409 : 403, result.reason);
      }
      log(`space link: linked "${name.slice(0, 80)}" (${result.deviceId}) from ${from}`);
      options.audit?.('linked', { deviceId: result.deviceId, deviceName: name.slice(0, 80), from });
      response.writeHead(303, {
        Location: '/',
        'Cache-Control': 'no-store',
        'Set-Cookie': `${COOKIE}=${result.credential}; Path=/; Max-Age=${COOKIE_MAX_AGE_S}; HttpOnly; Secure; SameSite=Lax`,
      });
      response.end();
    });
  }

  const server = http.createServer((request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'https://link').pathname);
    } catch {
      return json(response, 400, { reason: 'bad-request' });
    }
    if (pathname === '/link/hello') return json(response, 200, { server: 'Space Lab Server', version: options.version ?? '', link: true });
    if (pathname === '/link/pair') {
      if (request.method === 'POST') return claim(request, response);
      // Already linked: straight to the laboratory.
      if (linked(request)) {
        response.writeHead(303, { Location: '/', 'Cache-Control': 'no-store' });
        return response.end();
      }
      // From the QR: the code filled in — only what a code can be, never anything to draw.
      const given = new URL(request.url ?? '/', 'https://link').searchParams.get('code') ?? '';
      return page(response, 200, undefined, /^[0-9A-Za-z-]{1,20}$/.test(given) ? given : '');
    }

    if (!linked(request)) {
      // A page goes to the link page; anything else is told plainly.
      if (request.method === 'GET' && String(request.headers.accept ?? '').includes('text/html')) {
        response.writeHead(303, { Location: '/link/pair', 'Cache-Control': 'no-store' });
        return response.end();
      }
      return json(response, 401, { reason: 'not-linked' });
    }

    const upstream = apiPath(request.url ?? '/', pathname);
    if (upstream !== null) return proxyToApi(apiPort, request, response, upstream, headersFor(request));
    serveLab(request, response, pathname);
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = (request.url ?? '').split('?')[0];
    if (!pathname.startsWith('/socket.io/') || !linked(request)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    upgradeToApi(apiPort, request, socket, head, headersFor(request));
  });
  return server;
}

/**
 * The tunnel to the relay, kept open.
 *
 * @typedef {'connecting' | 'connected' | 'refused' | 'unreachable' | 'stopped'} LinkState
 */
class SpaceLink {
  /**
   * @param {{ relayUrl: string, site: http.Server, headers: () => Record<string, string>,
   *   log: (line: string) => void, backoff: (attempt: number) => number, now?: () => Date, ca?: string }} options
   *   `headers`: the tunnel's two headers, made fresh at each attempt (space-link-request.js)
   *   `ca`: a certificate to trust for the relay — tests only; the real relay has a public one
   */
  constructor(options) {
    this.options = options;
    this.now = options.now ?? (() => new Date());
    /** @type {LinkState} */
    this.state = 'stopped';
    /** @type {string | null} */
    this.reason = null;
    /** @type {string | null} */
    this.since = null;
    /** @type {string | null} */
    this.connectedAt = null;
    this.attempt = 0;
    /** @type {NodeJS.Timeout | null} */
    this.retry = null;
    /** @type {NodeJS.Timeout | null} */
    this.pinger = null;
    /** @type {http2.ServerHttp2Session | null} */
    this.session = null;
    /** @type {http.ClientRequest | null} */
    this.request = null;
    this.h2 = http2.createServer({ settings: { initialWindowSize: STREAM_WINDOW, maxConcurrentStreams: 256 } });
    this.h2.on('stream', (stream, headers) => {
      if (headers[':method'] !== 'CONNECT') return stream.respond({ ':status': 405 }, { endStream: true });
      stream.respond({ ':status': 200 });
      options.site.emit('connection', bytesOnly(stream));
    });
    this.h2.on('sessionError', () => undefined);
  }

  /** @param {LinkState} state @param {string | null} [reason] */
  set(state, reason = null) {
    if (this.state !== state || this.reason !== reason) this.since = this.now().toISOString();
    this.state = state;
    this.reason = reason;
  }

  start() {
    if (this.state !== 'stopped') return;
    this.set('connecting');
    this.connect();
  }

  connect() {
    this.retry = null;
    if (this.state === 'stopped') return;
    let headers;
    try {
      headers = this.options.headers();
    } catch (error) {
      this.options.log(`space link: cannot make the request (${/** @type {Error} */ (error).message})`);
      return this.again('refused', 'no-licence', 10 * 60_000);
    }
    const url = new URL('/tunnel', this.options.relayUrl);
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(url, {
      headers: { Connection: 'Upgrade', Upgrade: 'space-link', ...headers },
      agent: false,
      timeout: 20_000,
      ...(this.options.ca ? { ca: this.options.ca } : {}),
    });
    this.request = request;
    request.on('upgrade', (_response, socket, head) => {
      this.request = null;
      socket.setTimeout(0);
      socket.setNoDelay(true);
      socket.setKeepAlive(true, PING_EVERY_MS);
      if (head?.length) socket.unshift(head);
      if (this.state === 'stopped') return socket.destroy();
      let taken = false;
      const onSession = (/** @type {http2.ServerHttp2Session} */ session) => {
        taken = true;
        this.opened(session);
      };
      this.h2.once('session', onSession);
      // 'session' comes synchronously when the server takes the socket.
      this.h2.emit('connection', /** @type {any} */ (socket).encrypted ? plainStream(socket) : socket);
      if (!taken) {
        this.h2.removeListener('session', onSession);
        socket.destroy();
        this.options.log('space link: the tunnel was not taken as HTTP/2 — connecting again');
        this.again('unreachable', 'not-http2', this.options.backoff(this.attempt++));
      }
    });
    request.on('response', (response) => {
      this.request = null;
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => (body = (body + chunk).slice(0, 4096)));
      response.on('end', () => {
        let reason = `http-${response.statusCode}`;
        try {
          reason = JSON.parse(body).reason || reason;
        } catch {
          // Not the relay's JSON (a proxy's page): the status says enough.
        }
        this.options.log(`space link: the relay refused (${reason})`);
        this.again('refused', reason, REFUSAL_WAIT_MS[/** @type {keyof typeof REFUSAL_WAIT_MS} */ (reason)] ?? 2 * 60_000);
      });
    });
    request.on('timeout', () => request.destroy(new Error('timed out')));
    request.on('error', (error) => {
      this.request = null;
      const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? error.message;
      if (this.state !== 'unreachable') this.options.log(`space link: the relay is unreachable (${code})`);
      this.again('unreachable', String(code), this.options.backoff(this.attempt++));
    });
    request.end();
  }

  /** @param {http2.ServerHttp2Session} session */
  opened(session) {
    this.session = session;
    this.attempt = 0;
    this.connectedAt = this.now().toISOString();
    this.set('connected');
    this.options.log('space link: connected');
    session.on('connect', () => session.setLocalWindowSize(8 * STREAM_WINDOW));
    this.pinger = setInterval(() => {
      if (session.destroyed) return;
      const sent = session.ping((error) => {
        if (error) session.destroy();
      });
      if (!sent) session.destroy();
    }, PING_EVERY_MS);
    const lost = () => {
      if (this.session !== session) return;
      this.session = null;
      if (this.pinger) clearInterval(this.pinger);
      this.pinger = null;
      if (this.state === 'stopped') return;
      this.options.log('space link: the connection was lost — connecting again');
      this.again('connecting', null, 1000);
    };
    session.on('close', lost);
    session.on('goaway', () => session.destroy());
    session.on('error', () => undefined);
  }

  /** @param {LinkState} state @param {string | null} reason @param {number} waitMs */
  again(state, reason, waitMs) {
    if (this.state === 'stopped') return;
    this.set(state, reason);
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), waitMs);
  }

  status() {
    return { state: this.state, reason: this.reason, since: this.since, connectedAt: this.state === 'connected' ? this.connectedAt : null };
  }

  async stop() {
    this.set('stopped');
    if (this.retry) clearTimeout(this.retry);
    if (this.pinger) clearInterval(this.pinger);
    this.retry = null;
    this.pinger = null;
    this.request?.destroy();
    const session = this.session;
    this.session = null;
    if (session && !session.destroyed) {
      await new Promise((resolve) => {
        session.close(() => resolve(undefined));
        setTimeout(() => {
          session.destroy();
          resolve(undefined);
        }, 2000).unref();
      });
    }
  }
}

/**
 * An HTTP/2 stream made safe to serve HTTP/1.1 on: every write turned into
 * bytes before it reaches the stream.
 *
 * Node's HTTP server writes its headers as latin1 STRINGS, and an Http2Stream
 * does not decode strings (`decodeStrings: false`): they reach the native
 * `writev` as strings, and on Node 24.2 (the bundle's) the head of a large
 * header block arrived as garbage — the lab API's answers, ~20 headers, failed
 * to parse on the phone ("Expected HTTP/"), while a static file's few headers
 * passed. Measured 2026-12-02 against the real API through the real relay.
 * As bytes, nothing is left for the native side to read late.
 *
 * @template {import('node:stream').Duplex} T
 * @param {T} stream
 * @returns {T}
 */
function bytesOnly(stream) {
  const toBytes = (/** @type {any} */ chunk, /** @type {any} */ encoding) =>
    typeof chunk === 'string' ? Buffer.from(chunk, typeof encoding === 'string' ? /** @type {BufferEncoding} */ (encoding) : 'utf8') : chunk;
  const write = stream.write.bind(stream);
  const end = stream.end.bind(stream);
  /** @type {any} */ (stream).write = (/** @type {any} */ chunk, /** @type {any} */ encoding, /** @type {any} */ callback) =>
    typeof encoding === 'function' ? write(toBytes(chunk, undefined), encoding) : write(toBytes(chunk, encoding), callback);
  /** @type {any} */ (stream).end = (/** @type {any} */ chunk, /** @type {any} */ encoding, /** @type {any} */ callback) => {
    if (typeof chunk === 'function') return end(chunk);
    if (chunk === undefined || chunk === null) return end(encoding);
    return typeof encoding === 'function' ? end(toBytes(chunk, undefined), encoding) : end(toBytes(chunk, encoding), callback);
  };
  return stream;
}

/**
 * The tunnel's TLS socket as a plain stream, for the HTTP/2 server.
 *
 * Over HTTPS (the real relay, behind nginx at link.spacea.dev) the upgraded
 * socket is a TLS socket that negotiated no ALPN. Handed to the HTTP/2 server
 * as it is, the server takes it for HTTP/1 ('unknownProtocol') and destroys it
 * with no error anywhere — the link said «connecting» for ever and logged
 * nothing (2026-12-03; every test had used a plain http relay). And taking a
 * TLS socket's native handle over directly once ABORTED Node
 * (`Http2Session::OnStreamAfterWrite … is_write_in_progress`). A plain stream
 * avoids both: no ALPN to judge, and HTTP/2 reads and writes it from
 * JavaScript, leaving the TLS socket to itself. The tunnel speaks HTTP/2
 * because the Upgrade agreed it, not because TLS did.
 *
 * @param {import('node:stream').Duplex} socket
 */
function plainStream(socket) {
  const plain = new Duplex({
    read() {
      socket.resume();
    },
    write(chunk, encoding, callback) {
      socket.write(chunk, encoding, callback);
    },
    final(callback) {
      socket.end(callback);
    },
    destroy(error, callback) {
      socket.destroy(error ?? undefined);
      callback(error);
    },
  });
  socket.on('data', (chunk) => {
    if (!plain.push(chunk)) socket.pause();
  });
  socket.on('end', () => plain.push(null));
  socket.on('error', (error) => plain.destroy(error));
  socket.on('close', () => plain.destroy());
  return plain;
}

/** Whether the licence lets Space Link run: usable, with the feature (or every feature). */
const LINK_FEATURE = 'integrations.link';
function linkAllowed(license) {
  if (!license || (license.state !== 'valid' && license.state !== 'grace')) return false;
  const features = license.license?.features;
  return features === 'all' || (Array.isArray(features) && features.includes(LINK_FEATURE));
}

module.exports = { SpaceLink, linkSite, linkAllowed, pairPage, deviceNameFrom, bytesOnly, LINK_FEATURE, COOKIE, CLAIMS_PER_MINUTE };
