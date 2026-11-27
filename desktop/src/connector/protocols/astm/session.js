// @ts-check
'use strict';

const { decode, encode } = require('../../codec');
const { AstmLowLevel } = require('./lowlevel');
const { parseTransmission, queryAnswer } = require('./records');

/** The `L` record that ends a bare transmission, with its line break. */
const TERMINATOR = /(^|[\r\n])\d?L\|[^\r\n]*[\r\n]/;

/**
 * One ASTM conversation with one analyser, over whatever line holds it.
 *
 * With E1381 (`lowLevel: 'e1381'`) the transmissions come framed and
 * acknowledged; without it (`'none'`, common on TCP) they arrive as bare
 * records and a transmission ends at its `L` record.
 *
 * Results go to `onResults`; a query goes to `onQuery`, and its answer back to
 * the analyser — "no information" whenever the server could not be asked, so
 * the analyser skips the tube instead of waiting on it.
 */

/**
 * @typedef {import('./records').ParsedSample} ParsedSample
 * @typedef {import('./records').SampleOrder} SampleOrder
 * @typedef {object} SessionHooks
 * @property {(bytes: Buffer) => void} write
 * @property {(samples: ParsedSample[]) => void} onResults
 * @property {(query: { sampleIds: string[], raw: string }) => Promise<SampleOrder[]>} onQuery
 * @property {(line: string) => void} log
 */

class AstmSession {
  /**
   * @param {any} instrument the analyser as the server configures it
   * @param {SessionHooks} hooks
   * @param {{ timeouts?: object, idleMs?: number }} [options]
   */
  constructor(instrument, hooks, options = {}) {
    this.instrument = instrument;
    this.hooks = hooks;
    this.encoding = instrument.encoding;
    this.astm = { lowLevel: 'e1381', sampleIdField: 'O.3', codeComponent: 4, ...(instrument.astm ?? {}) };
    this.framed = this.astm.lowLevel !== 'none';
    /** Bare records collected until their L record. */
    this.pending = '';
    this.idleMs = options.idleMs ?? 2_000;
    /** @type {NodeJS.Timeout | null} */
    this.idleTimer = null;

    this.lowLevel = this.framed
      ? new AstmLowLevel({
          write: hooks.write,
          onTransmission: (bytes) => this.transmission(decode(bytes, this.encoding)),
          log: hooks.log,
          frameText: this.astm.frameSize ?? undefined,
          timeouts: /** @type {any} */ (options.timeouts),
        })
      : null;
  }

  /** @param {Buffer} chunk */
  receive(chunk) {
    if (this.lowLevel) {
      this.lowLevel.receive(chunk);
      return;
    }
    this.pending += decode(chunk, this.encoding);
    // A transmission is complete at its terminator record, ended by a line break.
    for (let end = TERMINATOR.exec(this.pending); end; end = TERMINATOR.exec(this.pending)) {
      const upTo = end.index + end[0].length;
      const text = this.pending.slice(0, upTo);
      this.pending = this.pending.slice(upTo);
      this.transmission(text);
    }
    // An analyser that never sends an L record still gets heard, after a pause.
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.pending.trim()) {
      this.idleTimer = setTimeout(() => {
        const text = this.pending;
        this.pending = '';
        if (text.trim()) this.transmission(text);
      }, this.idleMs);
    }
  }

  reset() {
    this.lowLevel?.reset();
    this.pending = '';
    if (this.idleTimer) clearTimeout(this.idleTimer);
  }

  dispose() {
    this.lowLevel?.dispose();
    if (this.idleTimer) clearTimeout(this.idleTimer);
  }

  /** @param {string} text */
  transmission(text) {
    let parsed;
    try {
      parsed = parseTransmission(text, this.astm);
    } catch (error) {
      this.hooks.log(`ASTM: could not read a transmission — ${/** @type {Error} */ (error).message}`);
      return;
    }
    // A sample whose results could not be read goes too, as `unread`: the
    // laboratory sees the raw records and fixes the reading settings.
    if (parsed.unread.length) this.hooks.log(`ASTM: no result could be read from ${parsed.unread.length} sample(s) — sent as unread`);
    if (parsed.samples.length || parsed.unread.length) this.hooks.onResults([...parsed.samples, ...parsed.unread]);

    const queries = parsed.queries.filter((q) => !q.cancel && q.sampleId);
    if (!queries.length) return;
    const sampleIds = [...new Set(queries.map((q) => q.sampleId))].slice(0, 50);
    const raw = queries.map((q) => q.raw).join('\r').slice(0, 64 * 1024);
    this.hooks
      .onQuery({ sampleIds, raw })
      .catch((error) => {
        this.hooks.log(`ASTM: the server could not answer a query (${error.message}); answering "no orders"`);
        return [];
      })
      .then((orders) => {
        const records = queryAnswer(queries, orders, { codeComponent: this.astm.codeComponent, delimiters: parsed.delimiters });
        return this.sendRecords(records);
      })
      .catch((error) => this.hooks.log(`ASTM: the answer to a query was not delivered — ${error.message}`));
  }

  /** @param {string[]} records */
  sendRecords(records) {
    if (this.lowLevel) return this.lowLevel.send(records.map((record) => encode(record, this.encoding)));
    this.hooks.write(encode(`${records.join('\r')}\r`, this.encoding));
    return Promise.resolve();
  }
}

module.exports = { AstmSession };
