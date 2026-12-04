'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { ackFor, parseHl7, resultsOf } = require('../src/connector/protocols/hl7/message');
const { isMindrayQuery, mindrayAnswer, queriedSample } = require('../src/connector/protocols/hl7/mindray-query');
const { Hl7Session, VT, FS, CR } = require('../src/connector/protocols/hl7/session');

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const ORU = [
  'MSH|^~\\&|Mindray|BC-6800|||20261012093000||ORU^R01|1234|P|2.3.1||||||UNICODE',
  'PID|1||P-00042^^^^MR||Adel^Mona||19960412|F',
  'OBR|1||V-00071|00001^Automated Count^99MRC||||||||||||||||||||HM||||||||admin',
  'OBX|1|NM|6690-2^WBC^LN||7.20|10*3/uL|4.00-10.00|N|||F|||20261012093000',
  'OBX|2|NM|789-8^RBC^LN||4.80|10*6/uL|3.50-5.50|L~W|||F',
  'OBX|3|CE|9999^Blood Mode^99MRC||1^Whole blood||||||F',
  'OBX|4|ED|15000^WBC Histogram. BMP^99MRC||^Image^BMP^Base64^Qk02AAAAAAAAADYAAAAoAAAA||||||F',
  'NTE|1||Platelet clumps suspected',
  'OBR|2||V-00072|00001^Automated Count^99MRC',
  'OBX|1|NM|718-7^HGB^LN||13.1|g/dL|11.0-16.0|N|||F',
].join('\r');

test('MSH fields are numbered with MSH-1 as the separator', () => {
  const message = parseHl7(ORU);
  assert.equal(message.type, 'ORU');
  assert.equal(message.trigger, 'R01');
  assert.equal(message.controlId, '1234');
  assert.equal(message.version, '2.3.1');
  assert.equal(message.msh.fields[3], 'Mindray');
  assert.equal(message.msh.fields[4], 'BC-6800');
});

test('an ORU becomes one sample per OBR, histograms and all binary left out', () => {
  const samples = resultsOf(parseHl7(ORU), { sampleIdField: 'OBR.3', codeComponent: 2 });
  assert.equal(samples.length, 2);
  const [first, second] = samples;
  assert.equal(first.sampleId, 'V-00071');
  assert.deepEqual(
    first.records.map((r) => [r.code, r.value, r.unit, r.flags]),
    [
      ['WBC', '7.20', '10*3/uL', ['N']],
      ['RBC', '4.80', '10*6/uL', ['L', 'W']],
      ['Blood Mode', 'Whole blood', undefined, undefined],
    ],
  );
  assert.equal(first.records[0].completedAt, new Date(2026, 9, 12, 9, 30, 0).toISOString());
  // The histogram's bytes are not a record, and not in the raw text…
  assert.ok(!first.raw.includes('Qk02'));
  assert.ok(first.raw.includes('<binary omitted>'));
  // …they travel beside them, as sent, for the server to read.
  assert.deepEqual(first.attachments, [
    { code: 'WBC Histogram. BMP', name: '15000', data: '^Image^BMP^Base64^Qk02AAAAAAAAADYAAAAoAAAA' },
  ]);
  assert.equal(second.attachments, undefined);
  // A note follows the result before it.
  assert.equal(first.records[2].comment, 'Platelet clumps suspected');
  assert.equal(second.sampleId, 'V-00072');
  assert.deepEqual(second.records.map((r) => r.code), ['HGB']);
});

test('a histogram is kept with its code and the name beside it; one with no data, or too big, is not', () => {
  const big = 'A'.repeat(300 * 1024);
  const text = [
    'MSH|^~\\&|||||20261129174505||ORU^R01|1|P|2.3.1',
    'OBR|1||V-00090|00001^Automated Count^99MRC',
    'OBX|1|NM|15051^RBC Histogram. Left Line^99MRC||33||||||F',
    'OBX|2|ED|15008^WBC Histogram. BMP^99MRC||^Image^BMP^Base64^Qk1AAA||||||F',
    'OBX|3|ED|15056^RBC Histogram. BMP^99MRC||^Image^BMP^Base64^||||||F',
    `OBX|4|ED|15116^PLT Histogram. BMP^99MRC||^Image^BMP^Base64^${big}||||||F`,
    'OBX|5|ED|15200^PLT Data^99MRC||1,2,3,4||||||F',
  ].join('\r');
  const [sample] = resultsOf(parseHl7(text), { sampleIdField: 'OBR.3', codeComponent: 1 });
  // Its dividing line is a record, named, so the server can tell it from a result nobody mapped.
  assert.deepEqual(sample.records, [{ code: '15051', name: 'RBC Histogram. Left Line', value: '33', status: 'F' }]);
  assert.deepEqual(sample.attachments, [
    { code: '15008', name: 'WBC Histogram. BMP', data: '^Image^BMP^Base64^Qk1AAA' },
    // Written without the ED header: the value is the data.
    { code: '15200', name: 'PLT Data', data: '1,2,3,4' },
  ]);
  assert.ok(sample.raw.length < 64 * 1024, 'the raw text never carries the bytes');
});

test('the sample id can come from the patient instead', () => {
  const samples = resultsOf(parseHl7(ORU), { sampleIdField: 'PID.3', codeComponent: 2 });
  assert.equal(samples[0].sampleId, 'P-00042');
});

test('an ACK goes back to the sender, accepting its control id', () => {
  const ack = ackFor(parseHl7(ORU));
  const [msh, msa] = ack.split('\r');
  const fields = msh.split('|');
  assert.equal(fields[0], 'MSH');
  assert.equal(fields[1], '^~\\&');
  assert.equal(fields[4], 'Mindray'); // MSH-5 receiving application
  assert.equal(fields[5], 'BC-6800'); // MSH-6 receiving facility
  assert.equal(fields[8], 'ACK^R01');
  assert.equal(fields[11], '2.3.1');
  assert.equal(fields[17], 'UNICODE'); // MSH-18 echoed
  assert.equal(msa, 'MSA|AA|1234|Message accepted|||0');
});

const QUERY = [
  'MSH|^~\\&|Mindray|BS-240|||20261012100000||QRY^Q02|77|P|2.3.1||||||ASCII|||',
  'QRD|20261012100000|R|D|77|||RD|V-00071|OTH|||T|',
  'QRF|BS-240|||||RCT|COR|ALL||',
].join('\r');

test('a Mindray query: QCK then DSR, the barcode in DSP-21 and one test per DSP from 29', () => {
  const query = parseHl7(QUERY);
  assert.ok(isMindrayQuery(query));
  assert.equal(queriedSample(query), 'V-00071');

  const [qck, dsr] = mindrayAnswer(query, {
    sampleId: 'V-00071',
    codes: ['1', '7'],
    priority: 'normal',
    patient: { code: 'P-00042', name: 'Mona Adel', gender: 'female', dateOfBirth: '1996-04-12T00:00:00.000Z' },
  });
  assert.ok(qck.includes('QCK^Q02'));
  assert.ok(qck.includes('MSA|AA|77|'));
  assert.ok(qck.includes('QAK|SR|OK'));

  const lines = dsr.split('\r');
  assert.ok(lines[0].includes('DSR^Q03'));
  assert.ok(lines.includes('QRD|20261012100000|R|D|77|||RD|V-00071|OTH|||T|'));
  const dsp = (n) => lines.find((line) => line.startsWith(`DSP|${n}|`))?.split('|')[3];
  assert.equal(dsp(1), 'P-00042');
  assert.equal(dsp(3), 'Mona Adel');
  assert.equal(dsp(5), 'F');
  assert.equal(dsp(21), 'V-00071');
  assert.equal(dsp(24), 'N');
  assert.equal(dsp(29), '1^^^');
  assert.equal(dsp(30), '7^^^');
  assert.equal(lines.at(-1), 'DSC||');
});

test('a Mindray query with nothing to run answers "not found" alone', () => {
  const replies = mindrayAnswer(parseHl7(QUERY), { sampleId: 'V-00071', codes: [] });
  assert.equal(replies.length, 1);
  assert.ok(replies[0].includes('QAK|SR|NF'));
});

function hl7Session(hl7 = {}, onQuery = async () => []) {
  const written = [];
  const results = [];
  const session = new Hl7Session(
    { encoding: 'utf8', hl7: { mllp: true, sampleIdField: 'OBR.3', codeComponent: 2, ack: true, ...hl7 } },
    {
      write: (b) => written.push(Buffer.from(b)),
      onResults: (samples) => results.push(...samples),
      onQuery,
      log: () => undefined,
    },
    { idleMs: 30 },
  );
  return { session, written, results };
}

const mllp = (text) => Buffer.concat([Buffer.from([VT]), Buffer.from(text, 'utf8'), Buffer.from([FS, CR])]);

test('MLLP: messages split across chunks, or two in one, each read and acknowledged', () => {
  const { session, written, results } = hl7Session();
  const both = Buffer.concat([mllp(ORU), mllp(ORU.replace('V-00071', 'V-00090').replace('|1234|', '|1235|'))]);
  session.receive(both.subarray(0, 50));
  session.receive(both.subarray(50, 400));
  session.receive(both.subarray(400));
  assert.deepEqual(results.map((r) => r.sampleId), ['V-00071', 'V-00072', 'V-00090', 'V-00072']);
  assert.equal(written.length, 2);
  for (const reply of written) {
    assert.equal(reply[0], VT);
    assert.deepEqual([...reply.subarray(-2)], [FS, CR]);
  }
  assert.ok(written[1].toString('utf8').includes('MSA|AA|1235'));
});

test('without MLLP, a message runs to the next MSH, and the last is taken after a pause', async () => {
  const { session, results, written } = hl7Session({ mllp: false });
  session.receive(Buffer.from(`${ORU}\r${ORU.replace('V-00071', 'V-00090')}\r`));
  assert.deepEqual(results.map((r) => r.sampleId), ['V-00071', 'V-00072']);
  await tick(60);
  assert.deepEqual(results.map((r) => r.sampleId), ['V-00071', 'V-00072', 'V-00090', 'V-00072']);
  assert.equal(written[0][0], 'M'.charCodeAt(0)); // no MLLP wrapping either
});

test('a Mindray query asks the server, then sends QCK and DSR', async () => {
  const asked = [];
  const { session, written } = hl7Session({}, async ({ sampleIds }) => {
    asked.push(...sampleIds);
    return [{ sampleId: 'V-00071', codes: ['3'] }];
  });
  session.receive(mllp(QUERY));
  await tick(5);
  assert.deepEqual(asked, ['V-00071']);
  assert.equal(written.length, 2);
  assert.ok(written[0].toString('utf8').includes('QCK^Q02'));
  assert.ok(written[1].toString('utf8').includes('DSP|29||3^^^'));
});

// Wondfo Finecare FIA Meter Plus, exactly as one sent a prolactin over TCP
// (2026-11-23): the test named in OBX-4 with OBX-3 empty, the unit written
// into the value as well, the sample number in OBR-3.
const FINECARE = Buffer.from(
  '0b4d53487c5e7e5c267c46696e6543617265506c75737ce9a39ee6b58be285a1506c75735e30303a31383a46383a45363a46363a43355e46532d3131337c504f43547c504f43545f5345525645525e5e50437c32303236313132333139323830327c7c4f52555e5230315e4f52555f5230317c3230323631313233303030317c507c322e347c7c7c7c307c43484e7c555446380d5049447c3230323631313233303030317c7c7c7c7c7c32303236313132337c4f0d4f42527c3230323631313233303030317c4632343631363930' +
    '417c317c7c7c7c32303236313132333137323933327c32303236313132333137323933327c7c7c7c7c7c7c536572756d2f506c61736d610d4f42587c3230323631313233303030317c4e4d7c7c50524c7c3e3230302e30206e672f6d4c7c6e672f6d4c7c2d7c7c7c7c7c7c3231312e38317c32303236313132333137323933320d4453437c317c460d1c0d',
  'hex',
);

test('a Finecare result: the code from OBX-4, the unit taken out of the value, acknowledged', () => {
  const { session, written, results } = hl7Session({ codeComponent: 1, sampleIdField: 'OBR.3' });
  session.receive(FINECARE);
  assert.equal(results.length, 1);
  assert.equal(results[0].sampleId, '1');
  assert.deepEqual(results[0].records, [
    { code: 'PRL', value: '>200.0', unit: 'ng/mL', completedAt: new Date(2026, 10, 23, 17, 29, 32).toISOString() },
  ]);
  assert.equal(written.length, 1);
  assert.ok(written[0].toString('utf8').includes('MSA|AA|202611230001'));
});

test('a unit is taken out of a value only after a number', () => {
  const oru = (value, unit) =>
    `MSH|^~\\&|X|Y|||20261123||ORU^R01|1|P|2.4\rOBR|1||S-1\rOBX|1|ST|GLU||${value}|${unit}|||||F`;
  const value = (v, u) => resultsOf(parseHl7(oru(v, u)))[0].records[0].value;
  assert.equal(value('12.5ng/mL', 'ng/mL'), '12.5');
  assert.equal(value('6.1 %', '%'), '6.1');
  assert.equal(value('NORMAL', 'L'), 'NORMAL');
  assert.equal(value('7.20', 'mmol/L'), '7.20');
});

test('codeField OBX.4 reads the test from OBX-4, even when OBX-3 says something else', () => {
  const oru = 'MSH|^~\\&|X|Y|||20261123||ORU^R01|1|P|2.4\rOBR|1||S-1\rOBX|1|NM|7|GLU|5.4|mmol/L|||||F';
  assert.deepEqual(resultsOf(parseHl7(oru))[0].records.map((r) => r.code), ['7']);
  assert.deepEqual(resultsOf(parseHl7(oru), { codeField: 'OBX.4' })[0].records.map((r) => r.code), ['GLU']);
});

test('a message nothing can be read from is sent anyway, as unread: its raw text, the tube, no records — and acknowledged', () => {
  const { session, written, results } = hl7Session({ codeComponent: 1, sampleIdField: 'OBR.3' });
  const oru = 'MSH|^~\\&|X|Y|||20261123||ORU^R01|42|P|2.4\rOBR|1||V-00071\rOBX|1|NM|||5.4|mmol/L|||||F';
  session.receive(mllp(oru));
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].records, []);
  assert.equal(results[0].kind, 'result');
  assert.equal(results[0].sampleId, 'V-00071');
  assert.ok(results[0].raw.startsWith('MSH|') && results[0].raw.includes('OBX|1|NM|||5.4'));
  assert.ok(written[0].toString('utf8').includes('MSA|AA|42'));
});
