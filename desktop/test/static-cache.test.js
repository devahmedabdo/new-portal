'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { cacheFor, isHashed } = require('../src/shared/static-cache');
const { serveBuild } = require('../src/main/offline-server');

const FOREVER = 'public, max-age=31536000, immutable';

test('only a name that changes with the content is kept for ever', () => {
  for (const name of ['main-46FY4777.js', 'chunk-ABCD1234.js', 'styles-6C3CGDTZ.css', 'media/noto-kufi-arabic-latin-wght-normal-46FY4777.woff2']) {
    assert.equal(isHashed(name), true, name);
  }
  // What keeps its name from one build to the next — the translations above all.
  for (const name of ['i18n/ar.json', 'i18n/en.json', 'icons/icons.svg', 'favicon.ico', 'brand/logo.svg', 'space-lab-version.json', 'main.js', 'chunk-abcd1234.js']) {
    assert.equal(isHashed(name), false, name);
  }
});

test('cacheFor: hashed for ever; the rest checked again, "not modified" while it is the same file', () => {
  const stat = { size: 1234, mtimeMs: 1_794_924_913_157.7 };
  assert.deepEqual(cacheFor('C:\\lab\\chunk-ABCD1234.js', stat), { headers: { 'Cache-Control': FOREVER }, notModified: false });
  assert.deepEqual(cacheFor('C:\\lab\\index.html', stat, { index: true }), { headers: { 'Cache-Control': 'no-cache' }, notModified: false });

  const first = cacheFor('C:\\lab\\i18n\\ar.json', stat);
  assert.equal(first.headers['Cache-Control'], 'no-cache');
  assert.equal(first.notModified, false);
  const etag = first.headers.ETag;
  assert.equal(cacheFor('C:\\lab\\i18n\\ar.json', stat, { ifNoneMatch: etag }).notModified, true);
  assert.equal(cacheFor('C:\\lab\\i18n\\ar.json', stat, { ifNoneMatch: `"x", W/${etag}` }).notModified, true);
  // A new build's file, or an older one after a rollback: another tag, the whole file again.
  assert.equal(cacheFor('C:\\lab\\i18n\\ar.json', { ...stat, size: 1300 }, { ifNoneMatch: etag }).notModified, false);
  assert.equal(cacheFor('C:\\lab\\i18n\\ar.json', { ...stat, mtimeMs: stat.mtimeMs - 86_400_000 }, { ifNoneMatch: etag }).notModified, false);
});

test('the app’s server on 127.0.0.1: translations checked again and answered 304, chunks for ever', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-cache-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><app-root></app-root>');
  fs.writeFileSync(path.join(dir, 'chunk-ABCD1234.js'), 'export {}');
  fs.mkdirSync(path.join(dir, 'i18n'));
  fs.writeFileSync(path.join(dir, 'i18n', 'ar.json'), JSON.stringify({ lis: { thisPc: { tabs: {} } } }));
  const port = 5460 + Math.floor(Math.random() * 40);
  const served = await serveBuild(dir, { port, apiOrigin: 'http://127.0.0.1:5000' });
  try {
    const chunk = await fetch(`http://127.0.0.1:${port}/chunk-ABCD1234.js`);
    assert.equal(chunk.headers.get('cache-control'), FOREVER);

    const ar = await fetch(`http://127.0.0.1:${port}/i18n/ar.json?v=1.1.2`);
    assert.equal(ar.status, 200);
    assert.equal(ar.headers.get('cache-control'), 'no-cache');
    const etag = ar.headers.get('etag');
    assert.ok(etag);
    const again = await fetch(`http://127.0.0.1:${port}/i18n/ar.json`, { headers: { 'If-None-Match': etag } });
    assert.equal(again.status, 304);
    assert.equal(await again.text(), '');

    // The server updated: a new file under the same name is sent whole, under a new tag.
    fs.writeFileSync(path.join(dir, 'i18n', 'ar.json'), JSON.stringify({ lis: { thisPc: { tabs: { updates: 'التحديثات' } } } }));
    const updated = await fetch(`http://127.0.0.1:${port}/i18n/ar.json`, { headers: { 'If-None-Match': etag } });
    assert.equal(updated.status, 200);
    assert.notEqual(updated.headers.get('etag'), etag);
    assert.equal((await updated.json()).lis.thisPc.tabs.updates, 'التحديثات');

    const page = await fetch(`http://127.0.0.1:${port}/visits`, { headers: { 'If-None-Match': etag } });
    assert.equal(page.status, 200, 'index.html is never answered from a copy');
    assert.equal(page.headers.get('cache-control'), 'no-cache');
  } finally {
    served.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
