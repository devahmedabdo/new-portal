'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { copyCall, copyDecision, copyLaboratory, copyReady, readCopySettings } = require('../src/main/branch-copy');

const LAB = '6b105cf65ade3de3bc84399c';
const synced = { enabled: true, phase: 'following', firstSyncedAt: '2026-12-02T10:00:00Z', error: null };

test('the copy settings are read from the server’s configuration, and only a real copy is one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-branch-copy-'));
  try {
    assert.equal(readCopySettings(dir), null);
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ copy: { cloud: '', tenantId: '', code: '', name: '' } }));
    assert.equal(readCopySettings(dir), null);
    const copy = { cloud: 'https://lab.spacea.dev/api', tenantId: LAB, code: 'alandalus', name: 'الأندلس' };
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ copy }));
    assert.deepEqual(readCopySettings(dir), copy);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the laboratory a page asks a copy of is checked, its name made whole', () => {
  assert.deepEqual(copyLaboratory({ id: LAB, code: 'AlAndalus', name: { ar: 'الأندلس', en: '' } }), { id: LAB, code: 'alandalus', name: { ar: 'الأندلس', en: 'الأندلس' } });
  assert.deepEqual(copyLaboratory({ id: LAB, code: 'x1', name: 'Lab' }), { id: LAB, code: 'x1', name: { ar: 'Lab', en: 'Lab' } });
  assert.equal(copyLaboratory({ id: 'nope', code: 'x1', name: 'Lab' }), null);
  assert.equal(copyLaboratory({ id: LAB, code: '../x', name: 'Lab' }), null);
  assert.equal(copyLaboratory(null), null);
});

test('a copy carries the branch only once it has held the laboratory whole, and is not refused', () => {
  assert.equal(copyReady(synced), true);
  assert.equal(copyReady({ ...synced, phase: 'snapshot' }), true);
  assert.equal(copyReady({ ...synced, firstSyncedAt: null }), false);
  assert.equal(copyReady({ ...synced, error: { reason: 'revoked' } }), false);
  assert.equal(copyReady({ ...synced, error: { reason: 'clock' } }), true);
  assert.equal(copyReady(null), false);
  // One copy per branch: a copy replaced by another PC's (or removed) carries nothing.
  assert.equal(copyReady({ ...synced, phase: 'removed' }), false);
  assert.equal(copyReady({ ...synced, removed: { reason: 'replaced', at: '2026-12-03T10:00:00.000Z' } }), false);
  // Its week without the cloud over, it is still shown — to be read; the copy refuses new work.
  assert.equal(copyReady({ ...synced, lease: { state: 'expired', until: '2026-12-03T10:00:00.000Z' } }), true);
});

test('moving: to the copy when the cloud is gone, back to following once the window shows the cloud', () => {
  assert.equal(copyDecision({ cloud: 'unreachable', onCopy: false, view: synced }), 'move');
  assert.equal(copyDecision({ cloud: 'unreachable', onCopy: false, view: { ...synced, firstSyncedAt: null } }), 'none');
  assert.equal(copyDecision({ cloud: 'unreachable', onCopy: true, view: { ...synced, phase: 'local' } }), 'none');
  // The window never leaves the copy by itself: a person may be half-way through a visit.
  assert.equal(copyDecision({ cloud: 'reachable', onCopy: true, view: { ...synced, phase: 'local' } }), 'tell');
  assert.equal(copyDecision({ cloud: 'reachable', onCopy: false, view: { ...synced, phase: 'local' } }), 'finish');
  assert.equal(copyDecision({ cloud: 'reachable', onCopy: false, view: synced }), 'none');
});

test('the copy is asked on this PC, and a server that is no copy (404) or none at all answers null', async () => {
  /** @type {string[]} */
  const asked = [];
  const answer = (status, body) => async (url, init) => {
    asked.push(`${init.method} ${url}`);
    return new Response(JSON.stringify(body), { status });
  };
  assert.deepEqual(await copyCall({ localApi: 'http://127.0.0.1:5000', fetchImpl: answer(200, synced) }, 'GET'), synced);
  assert.deepEqual(await copyCall({ localApi: 'http://127.0.0.1:5000', fetchImpl: answer(200, { ok: true }) }, 'POST', '/finish'), { ok: true });
  assert.equal(await copyCall({ localApi: 'http://127.0.0.1:5000', fetchImpl: answer(404, {}) }, 'GET'), null);
  assert.equal(await copyCall({ localApi: 'http://127.0.0.1:5000', fetchImpl: async () => { throw new Error('ECONNREFUSED'); } }, 'GET'), null);
  assert.deepEqual(asked, ['GET http://127.0.0.1:5000/copy', 'POST http://127.0.0.1:5000/copy/finish', 'GET http://127.0.0.1:5000/copy']);
});
