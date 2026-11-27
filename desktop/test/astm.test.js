'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { AstmLowLevel, checksum, frame, ENQ, ACK, NAK, EOT, STX } = require('../src/connector/protocols/astm/lowlevel');
const { parseTransmission, queryAnswer, querySampleId, DEFAULT_DELIMITERS } = require('../src/connector/protocols/astm/records');
const { AstmSession } = require('../src/connector/protocols/astm/session');

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const bytes = (...values) => Buffer.from(values);

/** A receiver wired to arrays, with timeouts short enough for a test. */
function receiver(extra = {}) {
  const written = [];
  const transmissions = [];
  const link = new AstmLowLevel({
    write: (b) => written.push(Buffer.from(b)),
    onTransmission: (text) => transmissions.push(text.toString('latin1')),
    timeouts: { receive: 200, ack: 100, retry: 50, contention: 10 },
    ...extra,
  });
  return { link, written, transmissions };
}

test('the checksum is the low byte of the sum from FN through ETX, in hex', () => {
  // '1'(0x31) 'A' 'B' 'C' ETX(0x03) = 250 = FA
  assert.equal(checksum(Buffer.from([0x31, 0x41, 0x42, 0x43, 0x03])), 'FA');
  // Wraps at 256 and keeps two digits.
  assert.equal(checksum(Buffer.from([0xff, 0x02])), '01');
});

test('a transmission is acknowledged frame by frame and handed on at EOT', () => {
  const { link, written, transmissions } = receiver();
  link.receive(bytes(ENQ));
  assert.deepEqual(written.at(-1), bytes(ACK));

  link.receive(frame(1, Buffer.from('H|\\^&\r'), true));
  link.receive(frame(2, Buffer.from('R|1|^^^WBC|7.2\r'), true));
  assert.equal(written.filter((b) => b[0] === ACK).length, 3);

  link.receive(bytes(EOT));
  assert.deepEqual(transmissions, ['H|\\^&\rR|1|^^^WBC|7.2\r']);
  link.dispose();
});

test('a frame arriving in pieces is read whole', () => {
  const { link, transmissions } = receiver();
  link.receive(bytes(ENQ));
  const whole = frame(1, Buffer.from('H|\\^&\r'), true);
  for (const byte of whole) link.receive(Buffer.from([byte]));
  link.receive(bytes(EOT));
  assert.deepEqual(transmissions, ['H|\\^&\r']);
  link.dispose();
});

test('a bad checksum is refused with NAK, and the re-sent frame accepted', () => {
  const { link, written, transmissions } = receiver();
  link.receive(bytes(ENQ));
  const good = frame(1, Buffer.from('H|\\^&\r'), true);
  const bad = Buffer.from(good);
  bad[bad.length - 4] = bad[bad.length - 4] === 0x30 ? 0x31 : 0x30; // spoil C1
  link.receive(bad);
  assert.deepEqual(written.at(-1), bytes(NAK));
  link.receive(good);
  assert.deepEqual(written.at(-1), bytes(ACK));
  link.receive(bytes(EOT));
  assert.deepEqual(transmissions, ['H|\\^&\r']);
  link.dispose();
});

test('a frame re-sent after a lost ACK is acknowledged but not kept twice', () => {
  const { link, transmissions } = receiver();
  link.receive(bytes(ENQ));
  const one = frame(1, Buffer.from('H|\\^&\r'), true);
  link.receive(one);
  link.receive(one);
  link.receive(frame(2, Buffer.from('L|1|N\r'), true));
  link.receive(bytes(EOT));
  assert.deepEqual(transmissions, ['H|\\^&\rL|1|N\r']);
  link.dispose();
});

test('a long record over ETB frames is joined into one', () => {
  const { link, transmissions } = receiver();
  link.receive(bytes(ENQ));
  link.receive(frame(1, Buffer.from('R|1|^^^WB'), false));
  link.receive(frame(2, Buffer.from('C|7.2\r'), true));
  link.receive(bytes(EOT));
  assert.deepEqual(transmissions, ['R|1|^^^WBC|7.2\r']);
  link.dispose();
});

test('frame numbers wrap from 7 to 0', () => {
  const { link, transmissions } = receiver();
  link.receive(bytes(ENQ));
  for (let i = 1; i <= 9; i++) link.receive(frame(i % 8, Buffer.from(`C|${i}\r`), true));
  link.receive(bytes(EOT));
  assert.equal(transmissions[0].split('\r').filter(Boolean).length, 9);
  link.dispose();
});

test('sending: bids, sends each frame on ACK, closes with EOT, and resolves', async () => {
  const { link, written } = receiver();
  const sent = link.send([Buffer.from('H|\\^&'), Buffer.from('L|1|N')]);
  assert.deepEqual(written.at(-1), bytes(ENQ));
  link.receive(bytes(ACK));
  assert.equal(written.at(-1)[0], STX);
  assert.ok(written.at(-1).toString('latin1').includes('H|\\^&\r'));
  link.receive(bytes(ACK));
  assert.ok(written.at(-1).toString('latin1').includes('L|1|N\r'));
  link.receive(bytes(ACK));
  assert.deepEqual(written.at(-1), bytes(EOT));
  await sent;
  link.dispose();
});

test('sending: a refused frame is sent again', async () => {
  const { link, written } = receiver();
  const sent = link.send([Buffer.from('L|1|N')]);
  link.receive(bytes(ACK));
  const first = written.at(-1);
  link.receive(bytes(NAK));
  assert.deepEqual(written.at(-1), first);
  link.receive(bytes(ACK));
  await sent;
  link.dispose();
});

test('contention: when both bid, the LIS yields, takes the analyser’s turn, then bids again', async () => {
  const { link, written, transmissions } = receiver();
  const sent = link.send([Buffer.from('L|1|I')]);
  assert.deepEqual(written.at(-1), bytes(ENQ));
  link.receive(bytes(ENQ)); // the analyser bid too
  assert.deepEqual(written.at(-1), bytes(ACK));
  link.receive(frame(1, Buffer.from('L|1|N\r'), true));
  link.receive(bytes(EOT));
  assert.equal(transmissions.length, 1);
  await tick(30);
  assert.deepEqual(written.at(-1), bytes(ENQ)); // our turn now
  link.receive(bytes(ACK));
  link.receive(bytes(ACK));
  await sent;
  link.dispose();
});

// ── records ─────────────────────────────────────────────────────────────────

const RESULTS = [
  'H|\\^&|||XN-1000^00-22^12345^^^^1234|||||||E1394-97',
  'P|1|||100|^Mona Adel||19960412|F',
  'O|1||^^      V-00071^B|^^^^WBC\\^^^^RBC|||||||N||||||||||||||F',
  'R|1|^^^^WBC^1|7.20|10*3/uL||N||F||||20261012093015',
  'R|2|^^^^RBC^1|4.80|10*6/uL||L\\W||F||||20261012093015',
  'C|1|I|Check smear&S&repeat|G',
  'O|2||^^      V-00072^B|^^^^HGB|||||||Q||||||||||||||F',
  'R|1|^^^^HGB^1|13.1|g/dL||||F',
  'L|1|N',
].join('\r');

test('one transmission, two tubes: each its own sample, with its codes, units, flags and time', () => {
  const { samples } = parseTransmission(RESULTS, { sampleIdField: 'O.4', codeComponent: 5 });
  assert.equal(samples.length, 2);
  const [first, second] = samples;
  assert.equal(first.sampleId, 'V-00071');
  assert.equal(first.kind, 'result');
  assert.deepEqual(
    first.records.map((r) => [r.code, r.value, r.unit, r.flags]),
    [
      ['WBC', '7.20', '10*3/uL', ['N']],
      ['RBC', '4.80', '10*6/uL', ['L', 'W']],
    ],
  );
  assert.equal(first.records[0].status, 'F');
  assert.equal(first.records[0].completedAt, new Date(2026, 9, 12, 9, 30, 15).toISOString());
  // A comment belongs to the result before it, its escapes undone.
  assert.equal(first.records[1].comment, 'Check smear^repeat');
  // The second tube is a QC specimen (O.12 = Q).
  assert.equal(second.sampleId, 'V-00072');
  assert.equal(second.kind, 'qc');
  // Each sample's raw text carries its own header, patient and order.
  assert.ok(first.raw.startsWith('H|'));
  assert.ok(first.raw.includes('V-00071') && !first.raw.includes('V-00072'));
});

test('the code is read from the configured component, else the first that says something', () => {
  const text = 'H|\\^&\rO|1|S1\rR|1|^^^GLU|5.1\rR|2|ALB|40\rL|1|N';
  const { samples } = parseTransmission(text, { codeComponent: 4 });
  assert.deepEqual(samples[0].records.map((r) => r.code), ['GLU', 'ALB']);
});

test('results whose test cannot be read come back as unread, raw text and all; an order with no results does not', () => {
  const text = 'H|\\^&\rO|1|S1\rR|1|^^^|5.1\rO|2|S2\rL|1|N';
  const { samples, unread } = parseTransmission(text, { codeComponent: 4 });
  assert.deepEqual(samples, []);
  assert.equal(unread.length, 1);
  assert.equal(unread[0].sampleId, 'S1');
  assert.deepEqual(unread[0].records, []);
  assert.ok(unread[0].raw.includes('R|1|^^^|5.1'));
});

test('custom delimiters from the header are honoured', () => {
  const text = 'H!@#$\rO!1!S9\rR!1!###K#1!4.2!mmol/L\rL!1!N';
  const { samples } = parseTransmission(text, { codeComponent: 4 });
  assert.equal(samples[0].sampleId, 'S9');
  assert.deepEqual(samples[0].records.map((r) => [r.code, r.value, r.unit]), [['K', '4.2', 'mmol/L']]);
});

test('a frame number left at the front of a bare record is dropped', () => {
  const text = '1H|\\^&\r2O|1|S5\r3R|1|^^^NA|140\r4L|1|N';
  const { samples } = parseTransmission(text);
  assert.equal(samples[0].sampleId, 'S5');
  assert.equal(samples[0].records[0].code, 'NA');
});

test('the queried tube is the longest part of Q.3 — a bare id, a patient and an id, a Sysmex rack and position', () => {
  assert.equal(querySampleId('^V-00071', DEFAULT_DELIMITERS), 'V-00071');
  assert.equal(querySampleId('P-1^V-00071', DEFAULT_DELIMITERS), 'V-00071');
  assert.equal(querySampleId('2^1^      V-00071^B', DEFAULT_DELIMITERS), 'V-00071');
  const { queries } = parseTransmission('H|\\^&\rQ|1|^260912001||^^^ALL||||||||O\rL|1|N');
  assert.deepEqual(queries.map((q) => [q.sampleId, q.cancel]), [['260912001', false]]);
});

test('a query is answered with the orders, codes in the configured component; nothing to run answers "no information"', () => {
  const queries = parseTransmission('H|\\^&\rQ|1|2^1^      V-00071^B||^^^^ALL||||||||O\rL|1|N').queries;
  const records = queryAnswer(
    queries,
    [{ sampleId: 'V-00071', codes: ['WBC', 'RBC'], priority: 'urgent', patient: { code: 'P-1', name: 'Mona|Adel', gender: 'female', dateOfBirth: '1996-04-12T00:00:00.000Z' } }],
    { codeComponent: 5, now: new Date(2026, 9, 12, 9, 0, 0) },
  );
  assert.equal(records[0].slice(0, 6), 'H|\\^&|');
  const patient = records[1].split('|');
  assert.equal(patient[0], 'P');
  assert.equal(patient[5], 'Mona&F&Adel'); // a delimiter in a name is escaped
  assert.equal(patient[8], 'F');
  const order = records[2].split('|');
  assert.equal(order[0], 'O');
  assert.equal(order[2], '2^1^      V-00071^B'); // the specimen as the analyser named it
  assert.equal(order[4], '^^^^WBC\\^^^^RBC');
  assert.equal(order[5], 'S'); // urgent
  assert.equal(order[11], 'N');
  assert.equal(order[25], 'Q');
  assert.equal(records.at(-1), 'L|1|F');

  const none = queryAnswer(queries, [{ sampleId: 'V-00071', codes: [] }]);
  assert.equal(none.length, 2);
  assert.equal(none[1], 'L|1|I');
});

// ── the session ─────────────────────────────────────────────────────────────

function astmSession(instrument, onQuery = async () => []) {
  const written = [];
  const results = [];
  const queries = [];
  const logs = [];
  const session = new AstmSession(
    { encoding: 'ascii', ...instrument },
    {
      write: (b) => written.push(Buffer.from(b)),
      onResults: (samples) => results.push(...samples),
      onQuery: (query) => {
        queries.push(query);
        return onQuery(query);
      },
      log: (line) => logs.push(line),
    },
    { timeouts: { receive: 200, ack: 100, retry: 50, contention: 10 }, idleMs: 30 },
  );
  return { session, written, results, queries, logs };
}

test('session (E1381): results reach the queue, a query is answered with framed orders', async () => {
  const { session, written, results, queries } = astmSession(
    { astm: { lowLevel: 'e1381', sampleIdField: 'O.3', codeComponent: 4 } },
    async ({ sampleIds }) => sampleIds.map((sampleId) => ({ sampleId, codes: ['GLU', 'UREA'] })),
  );

  session.receive(bytes(ENQ));
  ['H|\\^&', 'O|1|V-00071', 'R|1|^^^GLU|5.1|mmol/L', 'L|1|N'].forEach((record, i) =>
    session.receive(frame(i + 1, Buffer.from(`${record}\r`), true)),
  );
  session.receive(bytes(EOT));
  assert.equal(results.length, 1);
  assert.equal(results[0].sampleId, 'V-00071');

  session.receive(bytes(ENQ));
  ['H|\\^&', 'Q|1|^V-00071||^^^ALL||||||||O', 'L|1|N'].forEach((record, i) =>
    session.receive(frame(i + 1, Buffer.from(`${record}\r`), true)),
  );
  session.receive(bytes(EOT));
  assert.deepEqual(queries[0].sampleIds, ['V-00071']);

  await tick(30);
  assert.deepEqual(written.at(-1), bytes(ENQ)); // bidding to answer
  const sentFrames = [];
  for (let i = 0; i < 5 && written.at(-1)[0] !== EOT; i++) {
    session.receive(bytes(ACK));
    if (written.at(-1)[0] === STX) sentFrames.push(written.at(-1).toString('latin1'));
  }
  assert.ok(sentFrames.some((f) => f.includes('^^^GLU\\^^^UREA')), sentFrames.join(' | '));
  assert.ok(sentFrames.some((f) => f.includes('L|1|F')));
  session.dispose();
});

test('session (bare records): a transmission ends at its L record; one without an L is heard after a pause', async () => {
  const { session, results } = astmSession({ astm: { lowLevel: 'none' } });
  session.receive(Buffer.from('H|\\^&\rO|1|S1\rR|1|^^^NA|140\r'));
  assert.equal(results.length, 0);
  session.receive(Buffer.from('L|1|N\rH|\\^&\rO|1|S2\rR|1|^^^K|4.1\rL|1|N\r'));
  assert.deepEqual(results.map((r) => r.sampleId), ['S1', 'S2']);

  session.receive(Buffer.from('H|\\^&\rO|1|S3\rR|1|^^^CL|101\r'));
  await tick(60);
  assert.deepEqual(results.map((r) => r.sampleId), ['S1', 'S2', 'S3']);
  session.dispose();
});

test('session: a query the server cannot answer is answered "no information", so the analyser moves on', async () => {
  const { session, written } = astmSession({ astm: { lowLevel: 'none' } }, async () => {
    throw new Error('offline');
  });
  session.receive(Buffer.from('H|\\^&\rQ|1|^V-1||^^^ALL||||||||O\rL|1|N\r'));
  await tick(10);
  assert.ok(written.at(-1).toString('latin1').includes('L|1|I'));
  session.dispose();
});
