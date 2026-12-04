'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { MessageQueue } = require('../src/connector/queue');

const message = (id) => ({ messageId: id, instrument: 'i1', kind: 'result', receivedAt: '2026-10-14T10:00:00.000Z', records: [] });

test('what is added is on disk, whole, and read back', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-queue-')), 'queue.json');
  new MessageQueue(file).load().add(message('a'), message('b'));
  assert.deepEqual(
    new MessageQueue(file).load().items.map((m) => m.messageId),
    ['a', 'b'],
  );
  assert.ok(!fs.existsSync(`${file}.tmp`), 'no temporary file is left behind');
});

test('a batch stops at its size as well as its count — and always takes one', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-queue-')), 'queue.json');
  const heavy = (id) => ({ ...message(id), attachments: [{ code: 'H', data: 'x'.repeat(400 * 1024) }] });
  const queue = new MessageQueue(file).load();
  queue.add(heavy('a'), heavy('b'), heavy('c'), message('d'));

  assert.deepEqual(queue.peekBatch(100, 1024 * 1024).map((m) => m.messageId), ['a', 'b']);
  assert.deepEqual(queue.peekBatch(1, 1024 * 1024).map((m) => m.messageId), ['a']);
  // One message larger than the whole budget still goes, alone: the queue must move.
  assert.deepEqual(queue.peekBatch(100, 1000).map((m) => m.messageId), ['a']);
});

test('an unreadable queue is copied aside before anything replaces it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-queue-'));
  const file = path.join(dir, 'queue.json');
  const damaged = '[{"messageId":"acknowledged-to-the-analyser"'; // a write cut short
  fs.writeFileSync(file, damaged);

  /** @type {string[]} */
  const log = [];
  const queue = new MessageQueue(file, (line) => log.push(line)).load();
  assert.equal(queue.size, 0);
  queue.add(message('new'));

  const kept = fs.readdirSync(dir).filter((name) => name.startsWith('queue.unreadable-'));
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), damaged, 'the copy is the damaged file, untouched');
  assert.match(log[0], /kept as queue\.unreadable-/);
});

test('a missing queue is simply empty, with nothing copied and nothing logged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-queue-'));
  /** @type {string[]} */
  const log = [];
  assert.equal(new MessageQueue(path.join(dir, 'queue.json'), (line) => log.push(line)).load().size, 0);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.deepEqual(log, []);
});
