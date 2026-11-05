'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { connectionState, describe, notices } = require('../src/main/lab-connection');

test('online and client PCs: what the probe saw', () => {
  assert.equal(connectionState({ profile: null }).state, 'not-set-up');
  assert.equal(connectionState({ profile: 'online', probe: { ok: true, status: 200 } }).state, 'connected');
  assert.equal(connectionState({ profile: 'online', probe: { ok: true, status: 404 } }).state, 'connected', 'the cloud answered: it is reachable');
  assert.equal(connectionState({ profile: 'online', probe: { ok: false } }).state, 'unreachable');
  assert.equal(connectionState({ profile: 'client', probe: { ok: true, status: 401 } }).state, 'refused', 'a removed PC is told so, not "unreachable"');
  assert.equal(connectionState({ profile: 'client', probe: { ok: true, status: 503 } }).state, 'degraded');
  assert.equal(connectionState({ profile: 'client', probe: null }).state, 'unreachable');
});

test('the server PC: its own status file, and what is worth a warning', () => {
  assert.equal(connectionState({ profile: 'standalone', status: null }).state, 'no-server');
  assert.deepEqual(connectionState({ profile: 'host', status: { state: 'running', license: { state: 'valid', daysRemaining: 200 }, backup: { enabled: true, last: { ok: true } } } }), { state: 'connected', warnings: [] });
  assert.deepEqual(
    connectionState({ profile: 'standalone', status: { state: 'degraded', license: { state: 'expired' }, backup: { enabled: true, last: { ok: false } }, disk: { low: true } } }),
    { state: 'degraded', warnings: ['read-only', 'backup-failed', 'disk-low'] },
  );
  assert.deepEqual(connectionState({ profile: 'standalone', status: { state: 'running', license: { state: 'valid', daysRemaining: 10 } } }).warnings, ['expiring']);
  assert.deepEqual(connectionState({ profile: 'standalone', status: { state: 'running', license: { state: 'grace', daysRemaining: 0 } } }).warnings, ['expiring']);
  assert.deepEqual(connectionState({ profile: 'host', status: { state: 'running', migration: { stage: 'moving', frozen: true } } }).warnings, ['moving']);
  assert.deepEqual(connectionState({ profile: 'host', status: { state: 'running', migration: { stage: 'completed', frozen: true } } }).warnings, ['moved']);
  // Program files that no longer match their release: not merely degraded — it will not run until repaired.
  assert.deepEqual(connectionState({ profile: 'standalone', status: { state: 'damaged', damaged: { reason: 'changed-file', file: 'server/supervisor.jsc' } } }), { state: 'degraded', warnings: ['damaged'] });
});

test('a person is told once: going away, coming back, a new warning — never on the first look', () => {
  const ok = { state: 'connected', warnings: [] };
  const down = { state: 'unreachable', warnings: [] };
  assert.deepEqual(notices(null, down), []);
  assert.deepEqual(notices(ok, down), [{ kind: 'unreachable', level: 'error' }]);
  assert.deepEqual(notices(down, down), []);
  assert.deepEqual(notices(down, ok), [{ kind: 'back', level: 'info' }]);
  assert.deepEqual(notices(ok, { state: 'connected', warnings: ['backup-failed'] }), [{ kind: 'backup-failed', level: 'warning' }]);
  assert.deepEqual(notices({ state: 'connected', warnings: ['backup-failed'] }, { state: 'connected', warnings: ['backup-failed'] }), []);
  assert.deepEqual(notices({ state: 'not-set-up', warnings: [] }, down), []);
});

test('said in both languages', () => {
  const connection = { state: 'connected', warnings: ['expiring'] };
  assert.equal(describe(connection, 'en'), 'Connected to the laboratory · The licence ends soon');
  assert.equal(describe(connection, 'ar'), 'متصل بالمعمل · الترخيص ينتهي قريباً');
});

test('a server removed from this PC is no server, not a broken one', () => {
  assert.equal(connectionState({ profile: 'standalone', status: { state: 'uninstalled' } }).state, 'no-server');
});
