// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * The messages waiting for the server, kept on disk.
 *
 * A result is in this file before the analyser is told it was received, so a
 * closed app, a crash or a day without internet loses nothing: the queue is
 * read back on start and sent whenever the server answers. Each message keeps
 * the id it was given when it arrived, and the server answers a re-sent id
 * from its first answer — so sending twice never enters anything twice.
 *
 * Written whole on every change, to a temporary file that is flushed to the
 * disk and then renamed over the old one, so a power cut mid-write leaves the
 * previous queue, not half of it. Without the flush, Windows may rename a file
 * whose contents are still in its cache, and a power cut then leaves an empty
 * one.
 *
 * A queue file that cannot be read is copied aside before anything is
 * written, never overwritten: the results in it were already acknowledged to
 * the analyser, and that copy is the only one left.
 */

const MAX_MESSAGES = 50_000;

/**
 * @typedef {{ messageId: string, instrument: string, kind: 'result' | 'qc', receivedAt: string,
 *   sampleId?: string, raw?: string, records: object[],
 *   attachments?: { code: string, name?: string, data: string }[] }} QueuedMessage
 */

class MessageQueue {
  /** @param {string} file @param {(line: string) => void} [log] */
  constructor(file, log = () => undefined) {
    this.file = file;
    this.log = log;
    /** @type {QueuedMessage[]} */
    this.items = [];
  }

  load() {
    try {
      const text = fs.readFileSync(this.file, 'utf8');
      const items = JSON.parse(text);
      this.items = Array.isArray(items) ? items : [];
    } catch (error) {
      if (/** @type {any} */ (error).code !== 'ENOENT') {
        const kept = this.setAside();
        this.log(
          `queue: could not be read (${/** @type {Error} */ (error).message}); starting empty` +
            (kept ? ` — the unreadable file is kept as ${path.basename(kept)}` : ' — and it could not be copied aside'),
        );
      }
      this.items = [];
    }
    return this;
  }

  /** Copies the queue file aside before it is replaced. Returns the copy's path, or '' if none could be made. */
  setAside() {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const copy = path.join(path.dirname(this.file), `queue.unreadable-${stamp}.json`);
      fs.copyFileSync(this.file, copy);
      return copy;
    } catch {
      return '';
    }
  }

  get size() {
    return this.items.length;
  }

  /** @param {QueuedMessage[]} messages */
  add(...messages) {
    this.items.push(...messages);
    if (this.items.length > MAX_MESSAGES) {
      const dropped = this.items.length - MAX_MESSAGES;
      this.items.splice(0, dropped);
      this.log(`queue: over ${MAX_MESSAGES} messages waiting — the ${dropped} oldest were dropped`);
    }
    this.save();
  }

  /** The oldest `count`, still in the queue. @param {number} count */
  peek(count) {
    return this.items.slice(0, count);
  }

  /**
   * The oldest messages, up to `count` of them and about `maxBytes` of JSON —
   * always at least one. A message carrying histograms is a few hundred
   * kilobytes where one without is a few: counted alone, a hundred of them
   * would be a request the server refuses whole, every time, and the queue
   * would never move.
   * @param {number} count @param {number} maxBytes
   */
  peekBatch(count, maxBytes) {
    const batch = [];
    let bytes = 0;
    for (const item of this.items) {
      if (batch.length >= count) break;
      const size = Buffer.byteLength(JSON.stringify(item));
      if (batch.length && bytes + size > maxBytes) break;
      batch.push(item);
      bytes += size;
    }
    return batch;
  }

  /** @param {Iterable<string>} messageIds */
  remove(messageIds) {
    const gone = new Set(messageIds);
    const before = this.items.length;
    this.items = this.items.filter((item) => !gone.has(item.messageId));
    if (this.items.length !== before) this.save();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    const fd = fs.openSync(temporary, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(this.items));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, this.file);
  }
}

module.exports = { MessageQueue, MAX_MESSAGES };
