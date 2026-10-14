'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { isAppUrl, mayOpenExternally, mayOpenInApp, originOf } = require('../src/main/security/url-policy');
const { unreachablePage } = require('../src/main/pages');

const LAB = 'https://lab.example.com';

// ── where the lab window may go ─────────────────────────────────────────────

test('the lab window may go anywhere on its own origin', () => {
  assert.ok(isAppUrl('https://lab.example.com/visits/12', LAB));
  assert.ok(isAppUrl('https://LAB.example.com:443/', LAB), 'the default port and letter case are the same origin');
});

test('an address that only starts like the lab is not the lab', () => {
  assert.ok(!isAppUrl('https://lab.example.com.evil.net/', LAB));
  assert.ok(!isAppUrl('https://lab.example.com@evil.net/', LAB));
  assert.ok(!isAppUrl('http://127.0.0.1:43100/', 'http://127.0.0.1:4310'));
});

test('another scheme or port on the same host is another origin', () => {
  assert.ok(!isAppUrl('http://lab.example.com/', LAB));
  assert.ok(!isAppUrl('https://lab.example.com:8443/', LAB));
});

test('with no configured origin the window may go nowhere', () => {
  assert.ok(!isAppUrl('https://lab.example.com/', null));
  assert.ok(!mayOpenInApp('https://lab.example.com/', null));
});

test('the app opens its own pages, its own blobs and blank pages; nothing else', () => {
  assert.ok(mayOpenInApp('https://lab.example.com/report', LAB));
  assert.ok(mayOpenInApp('blob:https://lab.example.com/7b1c2f3e-0000-4000-8000-000000000000', LAB));
  assert.ok(mayOpenInApp('about:blank', LAB));
  assert.ok(!mayOpenInApp('blob:https://evil.net/7b1c2f3e-0000-4000-8000-000000000000', LAB));
  assert.ok(!mayOpenInApp('data:text/html,<script>alert(1)</script>', LAB));
  assert.ok(!mayOpenInApp('javascript:alert(1)', LAB));
  assert.ok(!mayOpenInApp('file:///C:/Windows/win.ini', LAB));
});

test('only the web, mail and phone are handed to the system', () => {
  assert.ok(mayOpenExternally('https://example.com/'));
  assert.ok(mayOpenExternally('http://example.com/'));
  assert.ok(mayOpenExternally('mailto:lab@example.com'));
  assert.ok(mayOpenExternally('tel:+201000000000'));
  for (const target of ['file:///C:/Windows/System32/calc.exe', 'smb://server/share', 'ms-settings:', 'ms-msdt:/id', 'javascript:alert(1)', 'vbscript:x', 'not a url']) {
    assert.ok(!mayOpenExternally(target), target);
  }
  assert.ok(!mayOpenExternally('https://user:pass@example.com/'), 'credentials in an address are never sent on');
});

test('originOf reads only http(s) origins', () => {
  assert.equal(originOf('https://lab.example.com/x?y'), LAB);
  assert.equal(originOf('file:///C:/x'), null);
  assert.equal(originOf('blob:https://lab.example.com/x'), null);
});

// ── the page the main process writes ───────────────────────────────────────

test('the unreachable page runs no script, whatever is put into it', () => {
  const hostile = `https://lab.example.com/'"><script>alert(1)</script><img src=x onerror=alert(1)>`;
  const html = unreachablePage({ url: hostile, why: '<b onmouseover=alert(1)>', ar: false });
  assert.ok(!/<script/i.test(html));
  assert.ok(!/<[^>]+\son\w+=/i.test(html), 'no element carries an event handler');
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
});

test('"Try again" is a plain link, and only to an http(s) address', () => {
  assert.match(unreachablePage({ url: 'https://lab.example.com/', why: '', ar: true }), /<a href="https:\/\/lab\.example\.com\/"/);
  assert.ok(!unreachablePage({ url: 'javascript:alert(1)', why: '', ar: true }).includes('<a '));
});

test('a redirect off the lab says so and offers no link to follow it', () => {
  const html = unreachablePage({ url: 'https://elsewhere.example.net/', why: '', ar: false, reason: 'redirected' });
  assert.match(html, /redirects to another site/);
  assert.ok(!html.includes('<a '));
});

// ── a LAN client's certificate decision ─────────────────────────────────────

const { pinDecision } = require('../src/main/security/pinning');
const PIN = { pinnedHostname: '192.168.1.20', pinnedFingerprint: 'lG8KypelFNNy3azLIMSunkto1fFEKgfdhM6zT3u+RgM=' };

test('the paired server, with the pinned key: accepted', () => {
  assert.equal(pinDecision({ ...PIN, hostname: '192.168.1.20', fingerprint: PIN.pinnedFingerprint }), 0);
});

test('the paired server’s name with any other key is refused — even a certificate an authority would vouch for', () => {
  assert.equal(pinDecision({ ...PIN, hostname: '192.168.1.20', fingerprint: 'X'.repeat(43) + '=' }), -2);
  assert.equal(pinDecision({ ...PIN, hostname: '192.168.1.20', fingerprint: null }), -2, 'an unreadable certificate too');
});

test('every other site keeps Chromium’s own verification; with no pairing nothing is pinned', () => {
  assert.equal(pinDecision({ ...PIN, hostname: 'lab.spacea.dev', fingerprint: 'anything' }), -3);
  assert.equal(pinDecision({ pinnedHostname: null, pinnedFingerprint: '', hostname: '192.168.1.20', fingerprint: 'x' }), -3);
});

test('IPv6 and letter case are the same name', () => {
  assert.equal(pinDecision({ pinnedHostname: '[FE80::1]', pinnedFingerprint: 'F', hostname: 'fe80::1', fingerprint: 'F' }), 0);
});
