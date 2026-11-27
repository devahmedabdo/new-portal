// @ts-check
'use strict';

const http = require('node:http');
const { createHash, randomBytes } = require('node:crypto');

/**
 * Linking the laboratory's Google Drive to its server's backups (D34) — what
 * happens when someone presses «ربط جوجل درايف» on This PC → Backups.
 *
 * Google's way for an installed app: the person signs in in their own browser
 * (never in a window of ours, where we could see the password), Google sends
 * the browser back to a port on 127.0.0.1 that only this app listens on, with
 * a one-time code, and the app trades the code — with a PKCE verifier only it
 * holds — for a refresh token. That token goes to the server's secrets
 * (admin.js backup-drive-link, elevated) and never to the lab page.
 *
 * The OAuth client (its id and "secret", which Google says an installed app
 * cannot keep secret) is the PLATFORM's to give: `GET <platform>/desktop/google-drive`.
 * None in the code or the build: the owner creates it in Google Cloud and sets
 * it on the admin API, and can change it without a release. 404 = not offered yet.
 *
 * The scope is `drive.file`: only the files the app itself makes.
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = `${DRIVE_SCOPE} openid email`;
/** How long the browser has to come back. */
const WAIT_MS = 5 * 60_000;

/** @typedef {{ clientId: string, clientSecret: string }} DriveClient */

class LinkError extends Error {
  /** @param {'not-offered' | 'unreachable' | 'cancelled' | 'timeout' | 'refused'} reason @param {string} message */
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

/**
 * The OAuth client the platform gives, or null when it offers none.
 *
 * @param {string} platform
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<DriveClient | null>}
 */
async function driveClient(platform, fetchImpl = fetch) {
  let answer;
  try {
    answer = await fetchImpl(`${platform}/desktop/google-drive`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw new LinkError('unreachable', `The platform could not be reached: ${/** @type {Error} */ (error).message}`);
  }
  if (answer.status === 404) return null;
  if (!answer.ok) throw new LinkError('unreachable', `The platform answered ${answer.status}`);
  const body = await answer.json().catch(() => ({}));
  return typeof body.clientId === 'string' && body.clientId && typeof body.clientSecret === 'string' ? { clientId: body.clientId, clientSecret: body.clientSecret } : null;
}

/** @param {Buffer} buffer */
const base64url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * The account an id_token names — straight from Google's token endpoint over
 * TLS, read and not verified: it only says on screen which account is linked.
 *
 * @param {unknown} idToken
 */
function accountOf(idToken) {
  if (typeof idToken !== 'string') return '';
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return typeof payload.email === 'string' ? payload.email.slice(0, 200) : '';
  } catch {
    return '';
  }
}

/** What the browser shows when it comes back. @param {boolean} linked */
function page(linked) {
  const [ar, en] = linked
    ? ['تم ربط جوجل درايف بسبيس لاب. ارجع للبرنامج — تقدر تقفل الصفحة دي.', 'Google Drive is linked to Space Lab. Go back to the app — you can close this page.']
    : ['ما اتربطش جوجل درايف. ارجع للبرنامج وجرب تاني.', 'Google Drive was not linked. Go back to the app and try again.'];
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Space Lab</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#f6f7f9;color:#1f2937}main{max-width:32rem;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 1px 3px #0002;text-align:center}p{line-height:1.7}p[lang=en]{direction:ltr;color:#6b7280}</style></head><body><main><h1>${linked ? '✓' : '✕'} Space Lab</h1><p>${ar}</p><p lang="en">${en}</p></main></body></html>`;
}

/**
 * Listens on 127.0.0.1 (a free port) for the browser's return.
 *
 * @param {string} state what Google must send back unchanged
 * @param {number} waitMs
 */
async function listenForCode(state, waitMs) {
  /** @type {(code: string) => void} */
  let resolve = () => undefined;
  /** @type {(error: Error) => void} */
  let reject = () => undefined;
  /** @type {Promise<string>} */
  const code = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  // Awaited by the caller; this only keeps a refusal that comes first from being "unhandled".
  code.catch(() => undefined);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/' || url.searchParams.get('state') !== state) {
      res.writeHead(404).end();
      return;
    }
    const given = url.searchParams.get('code');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page(!!given));
    if (given) resolve(given);
    else reject(new LinkError('cancelled', `Google answered ${url.searchParams.get('error') ?? 'without a code'}`));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
  const timer = setTimeout(() => reject(new LinkError('timeout', 'Nobody signed in to Google in time.')), waitMs);
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    port: address.port,
    code,
    close: () => {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections?.();
    },
  };
}

/**
 * The whole link: the browser opened on Google's sign-in, its return awaited,
 * the code traded for a refresh token.
 *
 * @param {{ client: DriveClient, openExternal: (url: string) => Promise<unknown>, fetchImpl?: typeof fetch, waitMs?: number, authUrl?: string, tokenUrl?: string }} input
 * @returns {Promise<{ clientId: string, clientSecret: string, refreshToken: string, account: string }>}
 */
async function linkGoogleDrive({ client, openExternal, fetchImpl = fetch, waitMs = WAIT_MS, authUrl = AUTH_URL, tokenUrl = TOKEN_URL }) {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  const state = base64url(randomBytes(16));
  const listener = await listenForCode(state, waitMs);
  try {
    const redirect = `http://127.0.0.1:${listener.port}/`;
    const query = new URLSearchParams({
      client_id: client.clientId,
      redirect_uri: redirect,
      response_type: 'code',
      scope: SCOPES,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      // A refresh token, every time: the server goes on uploading with nobody signed in.
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    await openExternal(`${authUrl}?${query}`);
    const code = await listener.code;
    const body = new URLSearchParams({ code, client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier });
    let answer;
    try {
      answer = await fetchImpl(tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString(), signal: AbortSignal.timeout(30_000) });
    } catch (error) {
      throw new LinkError('unreachable', `Google could not be reached: ${/** @type {Error} */ (error).message}`);
    }
    const tokens = await answer.json().catch(() => ({}));
    if (!answer.ok || typeof tokens.refresh_token !== 'string') throw new LinkError('refused', `Google refused the link: ${tokens.error_description ?? tokens.error ?? answer.status}`);
    // Google asks for each permission with its own box, and the Drive one can be left unticked:
    // the link then "works" and every upload is refused. Refused here, while the person is still there.
    const granted = String(tokens.scope ?? '').split(/\s+/);
    if (!granted.includes(DRIVE_SCOPE)) throw new LinkError('refused', 'the Google Drive box was not ticked on Google’s page — link again and tick it');
    return { clientId: client.clientId, clientSecret: client.clientSecret, refreshToken: tokens.refresh_token, account: accountOf(tokens.id_token) };
  } finally {
    listener.close();
  }
}

module.exports = { LinkError, driveClient, linkGoogleDrive, accountOf, SCOPES };
