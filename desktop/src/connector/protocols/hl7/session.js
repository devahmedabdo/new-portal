// @ts-check
'use strict';

const { decode, encode } = require('../../codec');
const { ackFor, parseHl7, resultsOf, unreadOf } = require('./message');
const { isMindrayQuery, mindrayAnswer, queriedSample } = require('./mindray-query');

/**
 * One HL7 conversation with one analyser.
 *
 * MLLP frames each message as `VT message FS CR` (0x0B … 0x1C 0x0D). Without
 * MLLP a message runs until the next MSH, and the last one is taken after a
 * pause on the line.
 *
 * Every message is acknowledged — an analyser that gets no ACK re-sends, or
 * stops sending altogether. A result is acknowledged once it is in the
 * connector's queue, which survives a restart: from there it reaches the
 * server whenever the server is reachable.
 */

const VT = 0x0b;
const FS = 0x1c;
const CR = 0x0d;

/**
 * @typedef {import('./message').Hl7Message} Hl7Message
 * @typedef {import('../astm/session').SessionHooks} SessionHooks
 */

class Hl7Session {
  /**
   * @param {any} instrument
   * @param {SessionHooks} hooks
   * @param {{ idleMs?: number }} [options]
   */
  constructor(instrument, hooks, options = {}) {
    this.instrument = instrument;
    this.hooks = hooks;
    this.encoding = instrument.encoding;
    this.hl7 = { mllp: true, sampleIdField: 'OBR.3', codeComponent: 1, ack: true, ...(instrument.hl7 ?? {}) };
    /** @type {Buffer} */
    this.buffer = Buffer.alloc(0);
    this.idleMs = options.idleMs ?? 1_500;
    /** @type {NodeJS.Timeout | null} */
    this.idleTimer = null;
  }

  /** @param {Buffer} chunk */
  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.hl7.mllp) this.readFramed();
    else this.readBare();
  }

  readFramed() {
    for (;;) {
      const start = this.buffer.indexOf(VT);
      if (start < 0) {
        this.buffer = Buffer.alloc(0);
        return;
      }
      const end = this.buffer.indexOf(FS, start + 1);
      if (end < 0) {
        if (start > 0) this.buffer = this.buffer.subarray(start);
        return;
      }
      const body = this.buffer.subarray(start + 1, end);
      // FS is followed by CR; tolerate an analyser that leaves it off.
      this.buffer = this.buffer.subarray(this.buffer[end + 1] === CR ? end + 2 : end + 1);
      this.message(decode(body, this.encoding));
    }
  }

  readBare() {
    const text = decode(this.buffer, this.encoding);
    const starts = [...text.matchAll(/(^|[\r\n])MSH/g)].map((m) => m.index + m[1].length);
    // Every message but the last is complete once the next one has begun.
    for (let i = 0; i < starts.length - 1; i++) this.message(text.slice(starts[i], starts[i + 1]));
    const rest = starts.length ? text.slice(starts[starts.length - 1]) : text;
    this.buffer = encode(rest, this.encoding);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (rest.trim()) {
      this.idleTimer = setTimeout(() => {
        const last = decode(this.buffer, this.encoding);
        this.buffer = Buffer.alloc(0);
        if (last.trim()) this.message(last);
      }, this.idleMs);
    }
  }

  reset() {
    this.buffer = Buffer.alloc(0);
    if (this.idleTimer) clearTimeout(this.idleTimer);
  }

  dispose() {
    this.reset();
  }

  /** @param {string} text */
  message(text) {
    /** @type {Hl7Message} */
    let message;
    try {
      message = parseHl7(text);
    } catch (error) {
      this.hooks.log(`HL7: could not read a message — ${/** @type {Error} */ (error).message}`);
      return;
    }

    if (isMindrayQuery(message)) {
      const sampleId = queriedSample(message);
      const answer = sampleId
        ? this.hooks.onQuery({ sampleIds: [sampleId], raw: text.slice(0, 64 * 1024) }).catch((error) => {
            this.hooks.log(`HL7: the server could not answer a query (${error.message}); answering "not found"`);
            return [];
          })
        : Promise.resolve([]);
      void answer.then((orders) => {
        const order = orders.find((o) => o.sampleId === sampleId) ?? null;
        for (const reply of mindrayAnswer(message, order)) this.send(reply);
      });
      return;
    }

    if (message.type === 'ORU' || message.segments.some((s) => s.name === 'OBX')) {
      const samples = resultsOf(message, this.hl7);
      if (samples.length) this.hooks.onResults(samples);
      else if (!message.segments.some((s) => s.name === 'OBX')) {
        this.hooks.log(`HL7: ${message.type}^${message.trigger} carried no results`);
      } else {
        // Sent all the same, as `unread`: the laboratory sees the raw text and
        // fixes the analyser's reading settings — no capture tool, no new app.
        this.hooks.log(`HL7: no result could be read from ${message.type}^${message.trigger} — sent as unread`);
        this.hooks.onResults([unreadOf(message, this.hl7)]);
      }
    } else if (message.type !== 'ACK') {
      this.hooks.log(`HL7: ${message.type}^${message.trigger} is not something the connector acts on; acknowledged`);
    }
    if (this.hl7.ack && message.type !== 'ACK') this.send(ackFor(message));
  }

  /** @param {string} text */
  send(text) {
    const body = encode(text.endsWith('\r') ? text : `${text}\r`, this.encoding);
    this.hooks.write(this.hl7.mllp ? Buffer.concat([Buffer.from([VT]), body, Buffer.from([FS, CR])]) : body);
  }
}

module.exports = { Hl7Session, VT, FS, CR };
