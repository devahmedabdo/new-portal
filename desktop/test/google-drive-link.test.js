'use strict';

/**
 * Linking the laboratory's Google Drive (D34): the browser sent to Google with
 * a PKCE challenge and a state, its return caught on 127.0.0.1, the code
 * traded for a refresh token — and a return with the wrong state ignored.
 */

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');

const { LinkError, accountOf, driveClient, linkGoogleDrive } = require('../src/main/google-drive-link');

const idToken = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

test('the browser signs in, comes back with the code, and the code becomes a refresh token for the account', async () => {
  /** @type {URL | null} */
  let sentTo = null;
  /** @type {URLSearchParams | null} */
  let traded = null;
  const fetchImpl = async (/** @type {string} */ url, /** @type {any} */ init) => {
    assert.equal(url, 'https://token.test/token');
    traded = new URLSearchParams(init.body);
    return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'refresh-1', scope: 'openid https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email', id_token: idToken({ email: 'lab@example.com' }) }), { status: 200 });
  };
  const link = await linkGoogleDrive({
    client: { clientId: 'client-1', clientSecret: 'secret-1' },
    authUrl: 'https://auth.test/auth',
    tokenUrl: 'https://token.test/token',
    fetchImpl,
    openExternal: async (url) => {
      sentTo = new URL(url);
      const back = new URL(sentTo.searchParams.get('redirect_uri') ?? '');
      assert.equal(back.hostname, '127.0.0.1', 'back to this PC only');
      // Someone else's return first (wrong state): ignored.
      assert.equal((await fetch(`${back}?code=stolen&state=nope`)).status, 404);
      const page = await fetch(`${back}?code=code-1&state=${sentTo.searchParams.get('state')}`);
      assert.match(await page.text(), /تم ربط جوجل درايف/);
    },
  });
  assert.deepEqual(link, { clientId: 'client-1', clientSecret: 'secret-1', refreshToken: 'refresh-1', account: 'lab@example.com' });
  assert.equal(sentTo?.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file openid email', 'only the files the app makes');
  assert.equal(sentTo?.searchParams.get('access_type'), 'offline');
  assert.equal(sentTo?.searchParams.get('code_challenge_method'), 'S256');
  // The verifier sent with the code is the one the challenge was made from.
  const verifier = traded?.get('code_verifier') ?? '';
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), sentTo?.searchParams.get('code_challenge'));
  assert.equal(traded?.get('code'), 'code-1');
});

test('a person who says no at Google, or never comes back, ends the link with a reason', async () => {
  const deny = linkGoogleDrive({
    client: { clientId: 'c', clientSecret: 's' },
    authUrl: 'https://auth.test/auth',
    fetchImpl: async () => assert.fail('no token is asked for'),
    openExternal: async (url) => {
      const sent = new URL(url);
      await fetch(`${sent.searchParams.get('redirect_uri')}?error=access_denied&state=${sent.searchParams.get('state')}`);
    },
  });
  await assert.rejects(deny, (error) => error instanceof LinkError && error.reason === 'cancelled');
  const late = linkGoogleDrive({ client: { clientId: 'c', clientSecret: 's' }, authUrl: 'https://auth.test/auth', waitMs: 50, openExternal: async () => undefined });
  await assert.rejects(late, (error) => error instanceof LinkError && error.reason === 'timeout');
});

test('the Drive box left unticked on Google’s page is refused at once, not found out at the first upload', async () => {
  const link = linkGoogleDrive({
    client: { clientId: 'c', clientSecret: 's' },
    authUrl: 'https://auth.test/auth',
    // What Google gives when only the account was allowed (it happened on the first real link, 2026-11-26).
    fetchImpl: async () => new Response(JSON.stringify({ refresh_token: 'r', scope: 'openid https://www.googleapis.com/auth/userinfo.email' })),
    openExternal: async (url) => {
      const sent = new URL(url);
      await fetch(`${sent.searchParams.get('redirect_uri')}?code=c&state=${sent.searchParams.get('state')}`);
    },
  });
  await assert.rejects(link, (error) => error instanceof LinkError && error.reason === 'refused' && /Google Drive box/.test(error.message));
});

test('the OAuth client comes from the platform; none offered is a 404, not an error', async () => {
  assert.deepEqual(await driveClient('https://p.test/api', async () => new Response(JSON.stringify({ clientId: 'id', clientSecret: 's' }))), { clientId: 'id', clientSecret: 's' });
  assert.equal(await driveClient('https://p.test/api', async () => new Response('', { status: 404 })), null);
  await assert.rejects(driveClient('https://p.test/api', async () => { throw new Error('offline'); }), (error) => error.reason === 'unreachable');
  assert.equal(accountOf(idToken({ email: 'a@b.c' })), 'a@b.c');
  assert.equal(accountOf('garbage'), '');
});
