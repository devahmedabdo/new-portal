'use strict';

/**
 * The whole connector over real sockets: a simulated analyser talks to a real
 * line, the real protocol code reads it, and the server is an in-memory fake.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const { ConnectorService } = require('../src/connector/service');
const { AnalyserSimulator } = require('../tools/simulate');

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function until(check, ms = 8_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await tick(20);
  }
  throw new Error('timed out waiting');
}

function connector(instruments) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const route = url.split('/instrument-gateway/')[1];
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ route, body });
    let data;
    if (route === 'heartbeat') data = { ok: true, config: { connector: { id: 'c1', name: 'PC' }, revision: 1, instruments } };
    else if (route === 'results') data = { messages: body.messages.map((m) => ({ messageId: m.messageId, status: 'applied' })) };
    else if (route === 'orders') data = { orders: body.sampleIds.map((sampleId) => ({ sampleId, codes: sampleId === 'NONE' ? [] : ['WBC', 'HGB'] })) };
    return new Response(JSON.stringify({ success: true, data }), { status: 200 });
  };
  const service = new ConnectorService({
    serverUrl: 'http://lab.test',
    key: 'lck_integration0001',
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'connector-it-')),
    fetchImpl,
    heartbeatMs: 60_000,
    retryMs: 60_000,
  });
  return { service, calls };
}

const base = (id, port, extra) => ({
  id,
  name: `Analyser ${id}`,
  isActive: true,
  direction: 'bidirectional',
  transport: 'tcp',
  tcp: { role: 'server', port },
  encoding: 'ascii',
  logQc: true,
  configRevision: 1,
  ...extra,
});

test('ASTM over E1381: results reach the server, and a query is answered over the wire', async () => {
  const port = await freePort();
  const { service, calls } = connector([base('6a0000000000000000000001', port, { protocol: 'astm', astm: { lowLevel: 'e1381', sampleIdField: 'O.3', codeComponent: 4 } })]);
  service.start();
  await until(() => service.status().instruments[0]?.state === 'listening');

  const analyser = await new AnalyserSimulator({ protocol: 'astm' }).connect('127.0.0.1', port);
  try {
    await until(() => service.status().instruments[0].state === 'connected');
    await analyser.results('V-00070', { WBC: '7.2', HGB: '14.1' });
    await until(() => calls.some((c) => c.route === 'results'));
    const sent = calls.find((c) => c.route === 'results').body.messages[0];
    assert.equal(sent.sampleId, 'V-00070');
    assert.deepEqual(sent.records.map((r) => [r.code, r.value]), [['WBC', '7.2'], ['HGB', '14.1']]);
    await until(() => service.queue.size === 0);

    const answer = await analyser.query('V-00070');
    assert.ok(answer.includes('^^^WBC\\^^^HGB'), answer);
    assert.ok(answer.includes('L|1|F'));

    const none = await analyser.query('NONE');
    assert.ok(none.includes('L|1|I'), none);
    assert.ok(service.status().instruments[0].lastMessageAt);
  } finally {
    analyser.close();
    service.stop();
  }
});

test('HL7 over MLLP: an ORU is acknowledged and sent on; a Mindray query gets QCK and DSR', async () => {
  const port = await freePort();
  const { service, calls } = connector([
    base('6a0000000000000000000002', port, { protocol: 'hl7', hl7: { mllp: true, sampleIdField: 'OBR.3', codeComponent: 1, ack: true } }),
  ]);
  service.start();
  await until(() => service.status().instruments[0]?.state === 'listening');

  const analyser = await new AnalyserSimulator({ protocol: 'hl7', codeComponent: 1 }).connect('127.0.0.1', port);
  try {
    const ack = await analyser.results('V-00071', { 1: '5.1', 7: '30' });
    assert.ok(ack.includes('MSA|AA|'), ack);
    await until(() => calls.some((c) => c.route === 'results'));
    const sent = calls.find((c) => c.route === 'results').body.messages[0];
    assert.equal(sent.sampleId, 'V-00071');
    assert.deepEqual(sent.records.map((r) => r.code), ['1', '7']);

    const answer = await analyser.query('V-00071');
    assert.ok(answer.includes('QAK|SR|OK'));
    assert.ok(answer.includes('DSR^Q03'));
    assert.ok(answer.includes('DSP|21||V-00071'));
  } finally {
    analyser.close();
    service.stop();
  }
});

test('an analyser that hangs up the moment it has sent — a Finecare sending its history — never brings the app down', async () => {
  // It did: the connection the ANALYSER opened had no 'error' listener, so the
  // reset (ECONNRESET, or ECONNABORTED on the ACK) became an uncaught exception
  // in Electron's main process, whose modal error box then froze the connector
  // — queue and heartbeat — until somebody clicked OK.
  const port = await freePort();
  const { service, calls } = connector([
    base('6a0000000000000000000004', port, { protocol: 'hl7', hl7: { mllp: true, sampleIdField: 'OBR.3', codeComponent: 1, ack: true } }),
  ]);
  const uncaught = [];
  const onUncaught = (error) => uncaught.push(error);
  process.on('uncaughtException', onUncaught);
  service.start();
  try {
    await until(() => service.status().instruments[0]?.state === 'listening');
    for (let i = 1; i <= 5; i++) {
      const message = `MSH|^~\\&|FineCarePlus|FS-113|POCT|PC|20261123||ORU^R01|${i}|P|2.4\rOBR|${i}||V-0007${i}\rOBX|${i}|NM||TSH|3.3${i}|mIU/L`;
      const socket = net.connect(port, '127.0.0.1');
      await new Promise((resolve) => socket.once('connect', resolve));
      socket.write(Buffer.concat([Buffer.from([0x0b]), Buffer.from(message), Buffer.from([0x1c, 0x0d])]));
      // Sent, read by the connector — then the analyser resets instead of reading the ACK.
      await until(() => calls.filter((c) => c.route === 'results').flatMap((c) => c.body.messages).length === i);
      socket.resetAndDestroy();
    }
    await tick(100);
    assert.deepEqual(uncaught.map((e) => e.message), []);
    // Still listening for the next one.
    assert.equal(service.status().instruments[0].state, 'listening');
  } finally {
    process.off('uncaughtException', onUncaught);
    service.stop();
  }
});

test('as the TCP client, the connector calls the analyser and calls again after a drop', async () => {
  const port = await freePort();
  const { service } = connector([
    base('6a0000000000000000000003', port, { protocol: 'astm', tcp: { role: 'client', host: '127.0.0.1', port }, astm: { lowLevel: 'none', codeComponent: 4 } }),
  ]);
  const first = new AnalyserSimulator({ protocol: 'astm', lowLevel: 'none' });
  const waiting = first.listen(port);
  service.start();
  await waiting;
  await until(() => service.status().instruments[0]?.state === 'connected');

  first.close();
  await until(() => service.status().instruments[0].state !== 'connected');
  const second = new AnalyserSimulator({ protocol: 'astm', lowLevel: 'none' });
  await second.listen(port);
  await until(() => service.status().instruments[0].state === 'connected');
  second.close();
  service.stop();
});
