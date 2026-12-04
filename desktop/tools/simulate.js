#!/usr/bin/env node
// @ts-check
'use strict';

/**
 * Plays an ANALYSER against the connector, over TCP — to try a laboratory's
 * set-up before the real analyser is cabled, and in the integration test.
 *
 *   node tools/simulate.js --port 5100 --sample V-00070 --results WBC=7.2,HGB=14.1
 *   node tools/simulate.js --port 5100 --sample V-00070 --query
 *   node tools/simulate.js --port 5100 --protocol hl7 --sample V-00070 --results 1=5.1 --code-component 1
 *   node tools/simulate.js --port 5100 --protocol hl7 --sample V-00070 --query      (Mindray QRY^Q02)
 *
 * Options
 *   --host 127.0.0.1        where the connector runs
 *   --port 5100             the analyser's port as set on the analysers screen
 *   --listen                the connector is the TCP CLIENT: wait for it here instead
 *   --protocol astm|hl7
 *   --lowlevel e1381|none   ASTM framing (default e1381)
 *   --code-component 4      where the code sits in R.3 / OBX-3
 *   --sample V-00070        the tube's barcode
 *   --results A=1,B=2       results to send
 *   --query                 ask what to run on the tube, and print the answer
 *   --histograms bitmap|data   HL7: send the WBC, RBC and PLT histograms too — as
 *                           bitmaps, or as the curves' channel heights — with their dividing lines
 */

const net = require('node:net');
const { AstmLowLevel } = require('../src/connector/protocols/astm/lowlevel');
const { astmStamp } = require('../src/connector/protocols/astm/records');
const { hl7Stamp } = require('../src/connector/protocols/hl7/message');

const VT = 0x0b;
const FS = 0x1c;
const CR = 0x0d;

class AnalyserSimulator {
  /**
   * @param {{ protocol?: 'astm' | 'hl7', lowLevel?: 'e1381' | 'none', codeComponent?: number,
   *   timeouts?: object }} [options]
   */
  constructor(options = {}) {
    this.protocol = options.protocol ?? 'astm';
    this.lowLevel = options.lowLevel ?? 'e1381';
    this.codeComponent = options.codeComponent ?? (this.protocol === 'hl7' ? 1 : 4);
    this.timeouts = options.timeouts;
    /** @type {net.Socket | null} */
    this.socket = null;
    /** @type {string[]} everything the connector said, one entry per transmission or message */
    this.heard = [];
    /** @type {((text: string) => void)[]} */
    this.waiting = [];
    /** @type {string[]} heard before anyone asked */
    this.unread = [];
    this.buffer = Buffer.alloc(0);
    /** @type {AstmLowLevel | null} */
    this.astm = null;
  }

  /** @param {net.Socket} socket */
  attach(socket) {
    this.socket = socket;
    if (this.protocol === 'astm' && this.lowLevel === 'e1381') {
      this.astm = new AstmLowLevel({
        write: (bytes) => socket.write(bytes),
        onTransmission: (text) => this.hear(text.toString('latin1')),
        timeouts: /** @type {any} */ (this.timeouts),
      });
    }
    socket.on('data', (chunk) => {
      if (this.astm) return this.astm.receive(chunk);
      if (this.protocol === 'hl7') return this.readMllp(chunk);
      this.hear(chunk.toString('latin1'));
    });
  }

  /** @param {string} host @param {number} port */
  connect(host, port) {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host, port }, () => resolve(this));
      socket.once('error', reject);
      this.attach(socket);
    });
  }

  /** Waits for the connector to call in. @param {number} port */
  listen(port) {
    return new Promise((resolve) => {
      const server = net.createServer((socket) => {
        this.attach(socket);
        server.close();
        resolve(this);
      });
      server.listen(port);
    });
  }

  close() {
    this.astm?.dispose();
    this.socket?.destroy();
  }

  /** @param {Buffer} chunk */
  readMllp(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const start = this.buffer.indexOf(VT);
      const end = this.buffer.indexOf(FS, start + 1);
      if (start < 0 || end < 0) return;
      this.hear(this.buffer.subarray(start + 1, end).toString('utf8'));
      this.buffer = this.buffer.subarray(end + 2);
    }
  }

  /** @param {string} text */
  hear(text) {
    this.heard.push(text);
    const waiter = this.waiting.shift();
    // Two replies often share one TCP read: keep the second until it is asked for.
    if (waiter) waiter(text);
    else this.unread.push(text);
  }

  /** The connector's next transmission or message. @param {number} [ms] */
  next(ms = 10_000) {
    const ready = this.unread.shift();
    if (ready !== undefined) return Promise.resolve(ready);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the connector did not answer')), ms);
      this.waiting.push((text) => {
        clearTimeout(timer);
        resolve(text);
      });
    });
  }

  /** @param {string[]} records */
  async sendAstm(records) {
    if (this.astm) return this.astm.send(records.map((r) => Buffer.from(r, 'latin1')));
    this.socket?.write(`${records.join('\r')}\r`);
  }

  /** @param {string} message */
  sendHl7(message) {
    this.socket?.write(Buffer.concat([Buffer.from([VT]), Buffer.from(message, 'utf8'), Buffer.from([FS, CR])]));
  }

  code(code) {
    return `${'^'.repeat(this.codeComponent - 1)}${code}`;
  }

  /**
   * One tube's results — and, over HL7, its histograms (`histograms`): the
   * three a cell counter sends, as a Mindray does, either as BITMAPS
   * (`^Image^BMP^Base64^…`) or as the curve's own channel heights, with their
   * dividing lines as numbered results named beside their codes.
   * @param {string} sampleId @param {Record<string, string>} results @param {'bitmap' | 'data'} [histograms]
   */
  async results(sampleId, results, histograms) {
    const stamp = astmStamp();
    if (this.protocol === 'hl7') {
      const id = String(Date.now() % 1e6);
      const obx = Object.entries(results).map(([code, value], i) => `OBX|${i + 1}|NM|${this.code(code)}||${value}||||||F|||${stamp}`);
      if (histograms) obx.push(...histogramSegments(histograms, obx.length + 1));
      const message = [
        `MSH|^~\\&|SIM|SIMULATOR|||${hl7Stamp()}||ORU^R01|${id}|P|2.3.1||||0||ASCII|||`,
        'PID|1||||Test^Patient',
        `OBR|1|${sampleId}|${sampleId}|^`,
        ...obx,
      ].join('\r');
      this.sendHl7(message);
      return this.next();
    }
    await this.sendAstm([
      'H|\\^&|||SIMULATOR^1.0|||||||P|1394-97|' + stamp,
      'P|1',
      `O|1|${sampleId}||${Object.keys(results).map((c) => this.code(c)).join('\\')}|R||||||N||||||||||||||F`,
      ...Object.entries(results).map(([code, value], i) => `R|${i + 1}|${this.code(code)}|${value}||||N||F||||${stamp}`),
      'L|1|N',
    ]);
    return '';
  }

  /** Asks what to run on a tube; answers with what the connector replied. @param {string} sampleId */
  async query(sampleId) {
    if (this.protocol === 'hl7') {
      const id = String(Date.now() % 1e6);
      this.sendHl7(
        [
          `MSH|^~\\&|SIM|SIMULATOR|||${hl7Stamp()}||QRY^Q02|${id}|P|2.3.1||||||ASCII|||`,
          `QRD|${hl7Stamp()}|R|D|${id}|||RD|${sampleId}|OTH|||T|`,
          'QRF|SIMULATOR|||||RCT|COR|ALL||',
        ].join('\r'),
      );
      const qck = await this.next();
      if (!qck.includes('QAK|SR|OK')) return qck;
      return `${qck}\n${await this.next()}`;
    }
    const answer = this.next(40_000);
    await this.sendAstm(['H|\\^&|||SIMULATOR^1.0', `Q|1|^${sampleId}||^^^ALL||${astmStamp()}|||||||O`, 'L|1|N']);
    return answer;
  }
}

// ─── histograms, as a cell counter sends them ────────────────────────────────

/** A curve over 256 channels: humps at `peaks`, each `[centre, width, height]`, 0–255. */
function curve(peaks) {
  return Array.from({ length: 256 }, (_, x) =>
    Math.min(255, Math.round(peaks.reduce((sum, [c, w, h]) => sum + h * Math.exp(-((x - c) ** 2) / (2 * w * w)), 0))),
  );
}

const HISTOGRAMS = {
  WBC: { codes: { bmp: '15008', data: '15000' }, points: curve([[28, 9, 150], [70, 10, 40], [118, 22, 200]]), lines: [['15010', 'Lym left line.', 10], ['15011', 'Lym Mid line.', 40], ['15012', 'Mid Gran line.', 58], ['15013', 'Gran right line', 162]] },
  RBC: { codes: { bmp: '15056', data: '15050' }, points: curve([[88, 16, 230]]), lines: [['15051', 'Histogram. Left Line', 33], ['15052', 'Histogram. Right Line', 152]] },
  PLT: { codes: { bmp: '15116', data: '15100' }, points: curve([[22, 12, 210], [60, 30, 30]]), lines: [['15111', 'Histogram. Left Line', 6], ['15112', 'Histogram. Right Line', 192]] },
};

/**
 * A 24-bit BMP of a curve, black on white, its dividing lines in grey — what a
 * cell counter's bitmap looks like, small enough to read in a test.
 * @param {number[]} points @param {number[]} lines
 */
function bitmapOf(points, lines) {
  const width = 256;
  const height = 64;
  const row = Math.ceil((width * 3) / 4) * 4;
  const pixels = Buffer.alloc(row * height, 0xff);
  const set = (x, y, shade) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    pixels.fill(shade, y * row + x * 3, y * row + x * 3 + 3); // rows bottom-up: y 0 is the foot
  };
  for (const line of lines) for (let y = 0; y < height; y += 2) set(line, y, 0x99);
  points.forEach((value, x) => {
    const top = Math.round((value / 255) * (height - 2));
    for (let y = 0; y <= top; y++) set(x, y, y === top ? 0x00 : 0xd0);
  });
  const header = Buffer.alloc(54);
  header.write('BM', 0);
  header.writeUInt32LE(54 + pixels.length, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(width, 18);
  header.writeInt32LE(height, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  header.writeUInt32LE(pixels.length, 34);
  return Buffer.concat([header, pixels]);
}

/**
 * The OBX segments of the three histograms, numbered from `first`.
 * @param {'bitmap' | 'data'} as @param {number} first
 */
function histogramSegments(as, first) {
  const out = [];
  let n = first;
  for (const [kind, h] of Object.entries(HISTOGRAMS)) {
    for (const [code, name, at] of h.lines) out.push(`OBX|${n++}|NM|${code}^${kind} ${name}^99MRC||${at}||||||F`);
    const value =
      as === 'bitmap'
        ? `^Image^BMP^Base64^${bitmapOf(h.points, h.lines.map(([, , at]) => at)).toString('base64')}`
        : `^Histogram^Binary^Base64^${Buffer.from(h.points).toString('base64')}`;
    const code = as === 'bitmap' ? h.codes.bmp : h.codes.data;
    out.push(`OBX|${n++}|ED|${code}^${kind} Histogram. ${as === 'bitmap' ? 'BMP' : 'Binary'}^99MRC||${value}||||||F`);
  }
  return out;
}

/** @param {string[]} argv */
function options(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[arg.slice(2)] = true;
    else {
      out[arg.slice(2)] = next;
      i++;
    }
  }
  return out;
}

async function main() {
  const o = options(process.argv.slice(2));
  const port = Number(o.port ?? 5100);
  const sim = new AnalyserSimulator({
    protocol: o.protocol === 'hl7' ? 'hl7' : 'astm',
    lowLevel: o.lowlevel === 'none' ? 'none' : 'e1381',
    codeComponent: o['code-component'] ? Number(o['code-component']) : undefined,
  });
  if (o.listen) {
    console.log(`waiting for the connector on port ${port}…`);
    await sim.listen(port);
  } else {
    await sim.connect(String(o.host ?? '127.0.0.1'), port);
  }
  console.log('connected');
  const sample = String(o.sample ?? 'V-00001');

  if (o.results) {
    /** @type {Record<string, string>} */
    const results = Object.fromEntries(
      String(o.results)
        .split(',')
        .map((pair) => pair.split('='))
        .filter((pair) => pair.length === 2)
        .map(([code, value]) => [code.trim(), value.trim()]),
    );
    const histograms = o.histograms === 'data' ? 'data' : o.histograms ? 'bitmap' : undefined;
    const reply = await sim.results(sample, results, histograms);
    console.log(`sent ${Object.keys(results).length} result(s) for ${sample}${reply ? `\nconnector replied:\n${reply.replace(/\r/g, '\n')}` : ''}`);
  }
  if (o.query) {
    const reply = await sim.query(sample);
    console.log(`the connector answered:\n${reply.replace(/\r/g, '\n')}`);
  }
  setTimeout(() => sim.close(), 500);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { AnalyserSimulator, histogramSegments, bitmapOf, HISTOGRAMS };
