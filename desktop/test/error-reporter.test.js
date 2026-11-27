'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');

const { ErrorReporter, QUEUE_FILE, scrubPaths, watchProcess } = require('../src/main/error-reporter');

function setup({ status = 202, offline = false, profile = 'standalone' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-errors-'));
  /** @type {{ url: string, body: any }[]} */
  const posted = [];
  let clock = Date.parse('2026-11-17T10:00:00Z');
  const reporter = new ErrorReporter({
    dir,
    platform: 'https://portal.example/api/',
    context: () => ({ version: '1.0.2', profile }),
    now: () => clock,
    fetchImpl: async (url, init) => {
      if (offline) throw new Error('getaddrinfo ENOTFOUND');
      posted.push({ url, body: JSON.parse(init.body) });
      return { ok: status < 300, status };
    },
  });
  const onDisk = () => JSON.parse(fs.readFileSync(path.join(dir, QUEUE_FILE), 'utf8'));
  return { dir, reporter, posted, onDisk, advance: (ms) => (clock += ms) };
}

test('a failure is on disk at once, before anything is sent', () => {
  const { reporter, onDisk, posted } = setup();
  reporter.capture(new TypeError("Cannot read properties of undefined (reading 'port')"), 'main');
  const [entry] = onDisk();
  assert.equal(entry.name, 'TypeError');
  assert.equal(entry.where, 'main');
  assert.match(entry.stack, /TypeError/);
  assert.equal(posted.length, 0);
});

test('sent to the platform with the version and the edition, then gone from disk', async () => {
  const { reporter, onDisk, posted } = setup();
  reporter.capture(new Error('one'), 'main');
  reporter.capture(new Error('two'), 'main:rejection');
  await reporter.flush();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].url, 'https://portal.example/api/telemetry/desktop-errors');
  assert.equal(posted[0].body.version, '1.0.2');
  assert.equal(posted[0].body.profile, 'standalone');
  assert.deepEqual(posted[0].body.errors.map((e) => e.message), ['one', 'two']);
  assert.deepEqual(onDisk(), []);
});

test('offline, or refused by a server that is down: kept for the next try', async () => {
  for (const options of [{ offline: true }, { status: 503 }]) {
    const { reporter, onDisk } = setup(options);
    reporter.capture(new Error('waits'), 'main');
    await reporter.flush();
    assert.equal(onDisk().length, 1, JSON.stringify(options));
  }
});

test('a report the platform cannot read (422, as its validation answers; or 400) is dropped rather than blocking every one after it', async () => {
  for (const status of [422, 400]) {
    const { reporter, onDisk } = setup({ status });
    reporter.capture(new Error('malformed'), 'main');
    await reporter.flush();
    assert.deepEqual(onDisk(), [], String(status));
  }
});

test('ten to a request, however many waited', async () => {
  const { reporter, posted, advance } = setup();
  for (let i = 0; i < 23; i++) {
    reporter.capture(new Error(`failure ${i}`), 'main');
    advance(1);
  }
  await reporter.flush();
  assert.deepEqual(posted.map((p) => p.body.errors.length), [10, 10, 3]);
});

test('the same failure again within ten minutes is one report; after, it is another', () => {
  const { reporter, onDisk, advance } = setup();
  reporter.capture(new Error('again'), 'main');
  reporter.capture(new Error('again'), 'main');
  assert.equal(onDisk().length, 1);
  advance(11 * 60_000);
  reporter.capture(new Error('again'), 'main');
  assert.equal(onDisk().length, 2);
});

test('at most a hundred wait on disk, the oldest dropped first', () => {
  const { reporter, onDisk } = setup();
  for (let i = 0; i < 130; i++) reporter.capture(new Error(`failure ${i}`), 'main');
  const queue = onDisk();
  assert.equal(queue.length, 100);
  assert.equal(queue[0].message, 'failure 30');
});

test('the Windows account name is taken out of messages and stacks', () => {
  assert.equal(
    scrubPaths("ENOENT: no such file or directory, open 'C:\\Users\\Sara Ali\\AppData\\Roaming\\Space Lab\\x.json'"),
    "ENOENT: no such file or directory, open '~\\AppData\\Roaming\\Space Lab\\x.json'",
  );
  const { reporter, onDisk } = setup();
  const error = new Error('open C:\\Users\\Mona\\AppData\\x');
  error.stack = 'Error: open C:\\Users\\Mona\\AppData\\x\n    at load (C:\\Users\\Mona\\AppData\\Local\\Programs\\Space Lab\\resources\\app.asar\\src\\main\\main.js:10:5)';
  reporter.capture(error, 'main');
  const [entry] = onDisk();
  assert.doesNotMatch(entry.message + entry.stack, /Mona/);
  assert.match(entry.stack, /app\.asar\\src\\main\\main\.js:10:5/);
});

test('a window that crashed is a report; one closed normally or ended by someone is not', () => {
  const { reporter, onDisk } = setup();
  reporter.captureGone('renderer', { reason: 'clean-exit' });
  reporter.captureGone('renderer', { reason: 'killed' });
  reporter.captureGone('renderer', { reason: 'oom' });
  reporter.captureGone('GPU', { reason: 'crashed', exitCode: -1073741819 });
  assert.deepEqual(onDisk().map((e) => [e.where, e.message]), [
    ['renderer', 'Process gone: oom'],
    ['GPU', 'Process gone: crashed'],
  ]);
});

test('watching changes nothing about what happens to an uncaught exception', () => {
  const processRef = new EventEmitter();
  const app = new EventEmitter();
  const { reporter, onDisk } = setup();
  watchProcess(reporter, { app, processRef: /** @type {any} */ (processRef) });
  // A MONITOR, not a handler: Electron's own dialog still decides what happens next.
  assert.equal(processRef.listenerCount('uncaughtException'), 0);
  processRef.emit('uncaughtExceptionMonitor', new Error('boom'), 'uncaughtException');
  const original = console.error;
  console.error = () => undefined;
  try {
    processRef.emit('unhandledRejection', new Error('nobody waited'));
  } finally {
    console.error = original;
  }
  app.emit('render-process-gone', {}, {}, { reason: 'crashed' });
  assert.deepEqual(onDisk().map((e) => e.where), ['main', 'main:rejection', 'renderer']);
});

test('a broken queue file is started over, not a reason to stop reporting', () => {
  const { dir, reporter, onDisk } = setup();
  fs.writeFileSync(path.join(dir, QUEUE_FILE), '{not json');
  reporter.capture(new Error('after'), 'main');
  assert.deepEqual(onDisk().map((e) => e.message), ['after']);
});
