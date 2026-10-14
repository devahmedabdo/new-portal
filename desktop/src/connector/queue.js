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
 * Written whole on every change, to a temporary file then renamed over the
 * old one, so a power cut mid-write leaves the previous queue, not half of it.
 */

const MAX_MESSAGES = 50_000;

/**
 * @typedef {{ messageId: string, instrument: string, kind: 'result' | 'qc', receivedAt: string,
 *   sampleId?: string, raw?: string, records: object[] }} QueuedMessage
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
      if (/** @type {any} */ (error).code !== 'ENOENT') this.log(`queue: could not be read (${/** @type {Error} */ (error).message}); starting empty`);
      this.items = [];
    }
    return this;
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
    fs.writeFileSync(temporary, JSON.stringify(this.items));
    fs.renameSync(temporary, this.file);
  }
}

module.exports = { MessageQueue, MAX_MESSAGES };
