// @ts-check
'use strict';

/**
 * ASTM E1381 (CLSI LIS1-A) — the low-level protocol most analysers use under
 * their records, on a serial cable and, often, on TCP as well.
 *
 *   sender: ENQ          receiver: ACK
 *   sender: STX FN text ETB|ETX C1 C2 CR LF      receiver: ACK (or NAK)
 *   …one frame per record, a long record split across ETB frames…
 *   sender: EOT
 *
 * FN is the frame number, 1..7 then 0, and C1 C2 the checksum: the sum of the
 * bytes from FN through ETB/ETX, modulo 256, in two upper-case hex digits.
 *
 * The LIS RECEIVES results and queries, and SENDS the answers to queries. When
 * both sides bid at once (an ENQ answered by an ENQ) the LIS yields, as the
 * standard says: it takes the analyser's transmission and bids again after.
 */

const ENQ = 0x05;
const ACK = 0x06;
const NAK = 0x15;
const EOT = 0x04;
const STX = 0x02;
const ETX = 0x03;
const ETB = 0x17;
const CR = 0x0d;
const LF = 0x0a;

/** Text per frame: a frame is at most 247 bytes, seven of them overhead. */
const DEFAULT_FRAME_TEXT = 240;

/**
 * The checksum of a frame body — the bytes from FN through ETB/ETX.
 * @param {Buffer} body
 */
function checksum(body) {
  let sum = 0;
  for (const byte of body) sum = (sum + byte) & 0xff;
  return sum.toString(16).toUpperCase().padStart(2, '0');
}

/**
 * One frame, ready for the wire.
 * @param {number} frameNumber 0..7
 * @param {Buffer} text
 * @param {boolean} last ETX when true, ETB when the record continues
 */
function frame(frameNumber, text, last) {
  const body = Buffer.concat([Buffer.from(String(frameNumber % 8), 'latin1'), text, Buffer.from([last ? ETX : ETB])]);
  return Buffer.concat([Buffer.from([STX]), body, Buffer.from(checksum(body), 'latin1'), Buffer.from([CR, LF])]);
}

/**
 * Splits one transmission's records into frames: every record its own frame,
 * a record longer than `frameText` continued over ETB frames.
 * @param {Buffer[]} records each record's bytes, WITHOUT its trailing CR
 * @param {number} [frameText]
 */
function framesOf(records, frameText = DEFAULT_FRAME_TEXT) {
  /** @type {Buffer[]} */
  const frames = [];
  let fn = 1;
  for (const record of records) {
    const bytes = Buffer.concat([record, Buffer.from([CR])]);
    for (let offset = 0; offset < bytes.length; offset += frameText) {
      const piece = bytes.subarray(offset, offset + frameText);
      frames.push(frame(fn, piece, offset + frameText >= bytes.length));
      fn = (fn + 1) % 8;
    }
  }
  return frames;
}

/**
 * @typedef {object} LowLevelOptions
 * @property {(bytes: Buffer) => void} write
 * @property {(text: Buffer) => void} onTransmission the joined frame text of one ENQ…EOT
 * @property {(line: string) => void} [log]
 * @property {number} [frameText]
 * @property {{ receive?: number, ack?: number, retry?: number, contention?: number }} [timeouts] ms
 */

class AstmLowLevel {
  /** @param {LowLevelOptions} options */
  constructor(options) {
    this.write = options.write;
    this.onTransmission = options.onTransmission;
    this.log = options.log ?? (() => undefined);
    this.frameText = options.frameText && options.frameText > 0 ? Math.min(options.frameText, 240) : DEFAULT_FRAME_TEXT;
    this.timeouts = {
      receive: 30_000,
      ack: 15_000,
      retry: 10_000,
      contention: 1_000,
      ...options.timeouts,
    };

    /** @type {'idle' | 'receiving' | 'bidding' | 'sending'} */
    this.state = 'idle';

    // Receiving.
    /** @type {Buffer[]} */
    this.received = [];
    /** @type {number[] | null} bytes of the frame being read, from STX */
    this.frameBytes = null;
    this.expectedFn = 1;

    // Sending.
    /** @type {{ frames: Buffer[], resolve: () => void, reject: (e: Error) => void, attempts: number }[]} */
    this.outbox = [];
    /** @type {{ frames: Buffer[], resolve: () => void, reject: (e: Error) => void, attempts: number } | null} */
    this.current = null;
    this.frameIndex = 0;
    this.frameAttempts = 0;

    /** @type {NodeJS.Timeout | null} */
    this.timer = null;
  }

  /**
   * Queues one transmission for the analyser: ENQ, its frames, EOT.
   * @param {Buffer[]} records each record's bytes, without its CR
   * @returns {Promise<void>} settles when the analyser has taken it, or gave up on it
   */
  send(records) {
    return new Promise((resolve, reject) => {
      this.outbox.push({ frames: framesOf(records, this.frameText), resolve, reject, attempts: 0 });
      if (this.state === 'idle') this.bid();
    });
  }

  /** Bytes from the line, in whatever pieces they arrive. @param {Buffer} chunk */
  receive(chunk) {
    for (const byte of chunk) this.byte(byte);
  }

  /** The line dropped: whatever was half-way is abandoned. */
  reset() {
    this.clearTimer();
    this.state = 'idle';
    this.received = [];
    this.frameBytes = null;
    if (this.current) {
      this.outbox.unshift(this.current);
      this.current = null;
    }
  }

  dispose() {
    this.clearTimer();
    for (const pending of [this.current, ...this.outbox]) pending?.reject(new Error('link closed'));
    this.current = null;
    this.outbox = [];
  }

  // ── the byte machine ──────────────────────────────────────────────────────

  /** @param {number} byte */
  byte(byte) {
    switch (this.state) {
      case 'idle':
        if (byte === ENQ) this.startReceiving();
        return;
      case 'receiving':
        this.receivingByte(byte);
        return;
      case 'bidding':
        if (byte === ACK) {
          this.clearTimer();
          this.state = 'sending';
          this.frameIndex = 0;
          this.frameAttempts = 0;
          this.sendFrame();
        } else if (byte === ENQ) {
          // Contention: both bid. The LIS yields and takes the analyser's turn.
          this.clearTimer();
          if (this.current) this.outbox.unshift(this.current);
          this.current = null;
          this.startReceiving();
        } else if (byte === NAK) {
          // Busy: bid again shortly.
          this.clearTimer();
          this.retryLater();
        }
        return;
      case 'sending':
        if (byte === ACK || byte === EOT) {
          // EOT here acknowledges the frame AND asks us to stop soon. The rest
          // of an answer is still sent: half an order list is worse than a
          // moment's delay.
          this.clearTimer();
          this.frameIndex++;
          this.frameAttempts = 0;
          if (!this.current || this.frameIndex >= this.current.frames.length) this.finishSending(true);
          else this.sendFrame();
        } else if (byte === NAK) {
          this.clearTimer();
          this.frameAttempts++;
          if (this.frameAttempts >= 6) this.finishSending(false, 'the analyser refused a frame six times');
          else this.sendFrame();
        }
        return;
    }
  }

  startReceiving() {
    this.state = 'receiving';
    this.received = [];
    this.frameBytes = null;
    this.expectedFn = 1;
    this.write(Buffer.from([ACK]));
    this.armTimer(this.timeouts.receive, () => {
      this.log('ASTM: the analyser went quiet mid-transmission; it was discarded');
      this.state = 'idle';
      this.received = [];
      this.frameBytes = null;
      this.afterTurn();
    });
  }

  /** @param {number} byte */
  receivingByte(byte) {
    this.armTimer(this.timeouts.receive, () => {
      this.log('ASTM: the analyser went quiet mid-transmission; it was discarded');
      this.state = 'idle';
      this.received = [];
      this.frameBytes = null;
      this.afterTurn();
    });

    if (this.frameBytes === null) {
      if (byte === STX) this.frameBytes = [STX];
      else if (byte === EOT) this.endOfTransmission();
      else if (byte === ENQ) this.write(Buffer.from([ACK])); // a repeated bid: answer it again
      return;
    }

    this.frameBytes.push(byte);
    if (byte !== LF) return;

    const bytes = Buffer.from(this.frameBytes);
    this.frameBytes = null;
    const checked = this.checkFrame(bytes);
    if (checked.ok) {
      if (checked.fn === this.expectedFn) {
        this.received.push(checked.text);
        this.expectedFn = (this.expectedFn + 1) % 8;
      }
      // A frame re-sent because our ACK was lost (the previous number) is
      // acknowledged again but not kept twice.
      this.write(Buffer.from([ACK]));
    } else {
      this.log(`ASTM: a bad frame (${checked.reason}) was refused`);
      this.write(Buffer.from([NAK]));
    }
  }

  /** @param {Buffer} bytes STX … CR LF */
  checkFrame(bytes) {
    // STX FN … ETX|ETB C1 C2 CR LF — at least 7 bytes.
    if (bytes.length < 7) return { ok: false, reason: 'too short', fn: -1, text: Buffer.alloc(0) };
    const end = bytes.length - 5; // index of ETX/ETB
    const terminator = bytes[end];
    if (terminator !== ETX && terminator !== ETB) return { ok: false, reason: 'no ETX/ETB', fn: -1, text: Buffer.alloc(0) };
    const body = bytes.subarray(1, end + 1);
    const sent = bytes.subarray(end + 1, end + 3).toString('latin1').toUpperCase();
    if (sent !== checksum(body)) return { ok: false, reason: `checksum ${sent} ≠ ${checksum(body)}`, fn: -1, text: Buffer.alloc(0) };
    const fn = Number(String.fromCharCode(bytes[1]));
    if (!Number.isInteger(fn) || fn < 0 || fn > 7) return { ok: false, reason: 'bad frame number', fn: -1, text: Buffer.alloc(0) };
    if (fn !== this.expectedFn && fn !== (this.expectedFn + 7) % 8) {
      return { ok: false, reason: `frame ${fn}, expected ${this.expectedFn}`, fn, text: Buffer.alloc(0) };
    }
    return { ok: true, reason: '', fn, text: Buffer.from(bytes.subarray(2, end)) };
  }

  endOfTransmission() {
    this.clearTimer();
    const text = Buffer.concat(this.received);
    this.received = [];
    this.state = 'idle';
    if (text.length) this.onTransmission(text);
    this.afterTurn();
  }

  // ── sending ───────────────────────────────────────────────────────────────

  /** After a turn ends, our own transmissions go — a moment later, so the analyser settles. */
  afterTurn() {
    if (this.outbox.length) {
      this.armTimer(this.timeouts.contention, () => {
        if (this.state === 'idle') this.bid();
      });
    }
  }

  bid() {
    if (this.state !== 'idle') return;
    if (!this.current) this.current = this.outbox.shift() ?? null;
    if (!this.current) return;
    this.current.attempts++;
    if (this.current.attempts > 6) {
      // Never acknowledged, so nothing to close with an EOT.
      const failed = this.current;
      this.current = null;
      this.log('ASTM: the analyser did not take the answer after six bids');
      failed.reject(new Error('the analyser did not take the answer after six bids'));
      this.afterTurn();
      return;
    }
    this.state = 'bidding';
    this.write(Buffer.from([ENQ]));
    this.armTimer(this.timeouts.ack, () => {
      this.write(Buffer.from([EOT]));
      this.retryLater();
    });
  }

  retryLater() {
    this.state = 'idle';
    this.armTimer(this.timeouts.retry, () => {
      if (this.state === 'idle') this.bid();
    });
  }

  sendFrame() {
    if (!this.current) return;
    this.write(this.current.frames[this.frameIndex]);
    this.armTimer(this.timeouts.ack, () => this.finishSending(false, 'the analyser did not acknowledge a frame'));
  }

  /** @param {boolean} ok @param {string} [why] */
  finishSending(ok, why) {
    this.clearTimer();
    this.write(Buffer.from([EOT]));
    const done = this.current;
    this.current = null;
    this.state = 'idle';
    if (done) {
      if (ok) done.resolve();
      else {
        this.log(`ASTM: ${why}`);
        done.reject(new Error(why));
      }
    }
    this.afterTurn();
  }

  // ── timers ────────────────────────────────────────────────────────────────

  /** @param {number} ms @param {() => void} run */
  armTimer(ms, run) {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      run();
    }, ms);
  }

  clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

module.exports = { AstmLowLevel, checksum, frame, framesOf, ENQ, ACK, NAK, EOT, STX, ETX, ETB, CR, LF };
