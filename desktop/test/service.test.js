'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { ConnectorService } = require('../src/connector/service');

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** A line with no wire: the test plays the analyser by calling `say`. */
class FakeLink extends EventEmitter {
  constructor(instrument, hooks) {
    super();
    this.instrument = instrument;
    this.hooks = hooks;
    this.state = 'unknown';
    this.error = '';
    this.lastMessageAt = null;
    this.summary = ':5100 ←';
    this.written = [];
    this.stops = 0;
    FakeLink.all.push(this);
  }
  start() {
    this.session = this.hooks.createSession((bytes) => this.written.push(bytes.toString('latin1')));
    this.state = 'connected';
    this.emit('state', 'connected', '');
  }
  stop() {
    this.stops++;
    this.session?.dispose();
  }
  touched() {
    this.lastMessageAt = new Date().toISOString();
  }
  say(text) {
    this.session.receive(Buffer.from(text, 'latin1'));
  }
}
FakeLink.all = [];

const INSTRUMENT = {
  id: '6a0000000000000000000041',
  name: 'Bench analyser',
  isActive: true,
  protocol: 'astm',
  direction: 'bidirectional',
  transport: 'tcp',
  tcp: { role: 'server', port: 5100 },
  astm: { lowLevel: 'none', sampleIdField: 'O.3', codeComponent: 4 },
  encoding: 'ascii',
  logQc: false,
  configRevision: 1,
};

/** The lab API, in memory. `reply(route, body)` decides each answer. */
function server(reply) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const route = url.split('/instrument-gateway/')[1];
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ route, body, key: init.headers['x-connector-key'] });
    const answer = await reply(route, body);
    if (answer instanceof Error) throw answer;
    const [status, data] = answer;
    return new Response(JSON.stringify(status < 300 ? { success: true, data } : { success: false, message: data }), { status });
  };
  return { fetchImpl, calls };
}

const config = (instruments = [INSTRUMENT], revision = 2) => ({
  connector: { id: 'c1', name: 'Bench PC' },
  revision,
  instruments,
  serverTime: new Date().toISOString(),
});

const running = [];
test.afterEach(() => {
  for (const s of running.splice(0)) s.stop();
});

function service(fetchImpl, dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'connector-'))) {
  FakeLink.all = [];
  const s = new ConnectorService({
    serverUrl: 'http://lab.test/api/',
    key: 'lck_testkey123456',
    dataDir,
    version: '1.0.0',
    fetchImpl,
    createLink: (instrument, hooks) => new FakeLink(instrument, hooks),
    heartbeatMs: 60_000,
    retryMs: 60_000,
  });
  running.push(s);
  return { s, dataDir };
}

const RESULT = (sampleId, code = 'GLU', value = '5.1') => `H|\\^&\rO|1|${sampleId}\rR|1|^^^${code}|${value}|mmol/L\rL|1|N\r`;

test('it opens the analysers the server lists, and reports their lines in the heartbeat', async () => {
  const api = server((route) => (route === 'heartbeat' ? [200, { ok: true, config: config() }] : [404, 'no']));
  const { s } = service(api.fetchImpl);
  s.start();
  await tick(10);
  assert.equal(s.state, 'online');
  assert.equal(FakeLink.all.length, 1);
  assert.equal(api.calls[0].key, 'lck_testkey123456');
  // The trailing slash of the address is not doubled.
  assert.equal(api.calls[0].route, 'heartbeat');

  await s.sync();
  const report = api.calls.at(-1).body;
  assert.equal(report.version, '1.0.0');
  assert.deepEqual(report.instruments, [{ id: INSTRUMENT.id, state: 'connected' }]);
  s.stop();
});

test('a result is on disk before it is sent, and leaves the queue once the server answers it', async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const api = server(async (route, body) => {
    if (route === 'heartbeat') return [200, { ok: true, config: config() }];
    if (route === 'results') {
      await gate;
      return [200, { messages: body.messages.map((m) => ({ messageId: m.messageId, status: 'applied', duplicate: false })) }];
    }
    return [404, 'no'];
  });
  const { s, dataDir } = service(api.fetchImpl);
  s.start();
  await tick(10);

  FakeLink.all[0].say(RESULT('V-00071'));
  const queued = JSON.parse(fs.readFileSync(path.join(dataDir, 'queue.json'), 'utf8'));
  assert.equal(queued.length, 1);
  assert.equal(queued[0].sampleId, 'V-00071');
  assert.equal(queued[0].instrument, INSTRUMENT.id);
  assert.deepEqual(queued[0].records, [{ code: 'GLU', value: '5.1', unit: 'mmol/L' }]);
  assert.match(queued[0].messageId, /^[0-9a-f-]{36}$/);

  release();
  await tick(20);
  assert.equal(s.queue.size, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'queue.json'), 'utf8')), []);
  assert.equal(s.stats.sent, 1);
  s.stop();
});

test('without the server, the lines still open from the cached configuration and results wait', async () => {
  const online = server((route, body) =>
    route === 'heartbeat'
      ? [200, { ok: true, config: config() }]
      : [200, { messages: body.messages.map((m) => ({ messageId: m.messageId, status: 'applied' })) }],
  );
  const first = service(online.fetchImpl);
  first.s.start();
  await tick(10);
  first.s.stop();

  // Restarted on a PC with no internet.
  const offline = server(() => new TypeError('fetch failed'));
  const { s } = service(offline.fetchImpl, first.dataDir);
  s.start();
  await tick(10);
  assert.equal(s.state, 'offline');
  assert.equal(FakeLink.all.length, 1, 'the analyser line is open anyway');
  FakeLink.all[0].say(RESULT('V-00080'));
  assert.equal(s.queue.size, 1);
  s.stop();

  // Back online: the queue read from disk goes out.
  const back = server((route, body) =>
    route === 'heartbeat'
      ? [200, { ok: true, config: config() }]
      : [200, { messages: body.messages.map((m) => ({ messageId: m.messageId, status: 'applied' })) }],
  );
  const again = service(back.fetchImpl, first.dataDir);
  again.s.start();
  await tick(20);
  assert.equal(again.s.queue.size, 0);
  assert.equal(back.calls.find((c) => c.route === 'results').body.messages[0].sampleId, 'V-00080');
  again.s.stop();
});

test('the cache of another server or key is never used', async () => {
  const online = server(() => [200, { ok: true, config: config() }]);
  const first = service(online.fetchImpl);
  first.s.start();
  await tick(10);
  first.s.stop();

  FakeLink.all = [];
  const other = new ConnectorService({
    serverUrl: 'http://other-lab.test',
    key: 'lck_otherkey999999',
    dataDir: first.dataDir,
    fetchImpl: server(() => new TypeError('fetch failed')).fetchImpl,
    createLink: (instrument, hooks) => new FakeLink(instrument, hooks),
    heartbeatMs: 60_000,
    retryMs: 60_000,
  });
  running.push(other);
  other.start();
  await tick(10);
  assert.equal(FakeLink.all.length, 0);
  other.stop();
});

test('one message the server refuses is found and dropped; the rest of its batch goes through', async () => {
  const api = server((route, body) => {
    if (route === 'heartbeat') return [200, { ok: true, config: config() }];
    if (body.messages.some((m) => m.sampleId === 'BAD')) return [422, 'Validation failed'];
    return [200, { messages: body.messages.map((m) => ({ messageId: m.messageId, status: 'applied' })) }];
  });
  const { s } = service(api.fetchImpl);
  s.start();
  await tick(10);
  s.state = 'offline'; // hold the queue while three arrive
  FakeLink.all[0].say(RESULT('V-1') + RESULT('BAD') + RESULT('V-2'));
  assert.equal(s.queue.size, 3);
  s.state = 'online';
  await s.flush();

  assert.equal(s.queue.size, 0);
  assert.equal(s.stats.sent, 2);
  assert.equal(s.stats.dropped, 1);
  assert.ok(s.recent.some((e) => e.level === 'error' && e.line.includes('BAD')));
  s.stop();
});

test('a refused key keeps the queue whole until it is fixed', async () => {
  const api = server((route) => (route === 'heartbeat' ? [200, { ok: true, config: config() }] : [401, 'Unauthorized']));
  const { s } = service(api.fetchImpl);
  s.start();
  await tick(10);
  FakeLink.all[0].say(RESULT('V-00090'));
  await tick(10);
  assert.equal(s.state, 'unauthorized');
  assert.equal(s.queue.size, 1);
  s.stop();
});

test('while the internet is cut, results go to the branch’s copy — same lines, same queue — and back once it takes none', async () => {
  const cloud = server((route, body) =>
    route === 'heartbeat'
      ? [200, { ok: true, config: config() }]
      : [200, { messages: body.messages.map((m) => ({ messageId: m.messageId, status: 'applied' })) }],
  );
  const { s, dataDir } = service(cloud.fetchImpl);
  s.start();
  await tick(10);
  assert.equal(FakeLink.all.length, 1);

  // The copy: this PC's server or the copy PC's gateway, with a header of its own.
  let following = false;
  const toCopy = [];
  const copyFetch = async (url, init) => {
    toCopy.push({ url, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const route = url.split('/instrument-gateway/')[1];
    if (following && route === 'results') {
      return new Response(JSON.stringify({ success: false, message: 'follows the cloud', errors: { copy: 'following' } }), { status: 402 });
    }
    const data = route === 'heartbeat' ? { ok: true, config: config() } : { messages: JSON.parse(init.body).messages.map((m) => ({ messageId: m.messageId, status: 'applied' })) };
    return new Response(JSON.stringify({ success: true, data }), { status: 200 });
  };
  s.retarget({ serverUrl: 'http://127.0.0.1:4310/api', headers: { 'x-space-device': 'dev-1' }, fetchImpl: copyFetch, via: 'copy' });
  await tick(10);
  assert.equal(s.status().via, 'copy');
  assert.equal(FakeLink.all.length, 1, 'the analyser line is not reopened');
  assert.equal(FakeLink.all[0].stops, 0);

  FakeLink.all[0].say(RESULT('V-00120-1'));
  await tick(20);
  const sent = toCopy.find((call) => call.url.endsWith('/instrument-gateway/results'));
  assert.ok(sent, 'the result went to the copy');
  assert.equal(sent.url, 'http://127.0.0.1:4310/api/instrument-gateway/results');
  assert.equal(sent.headers['x-connector-key'], 'lck_testkey123456');
  assert.equal(sent.headers['x-space-device'], 'dev-1');
  assert.equal(cloud.calls.filter((c) => c.route === 'results').length, 0);
  assert.equal(s.queue.size, 0);
  // The cached configuration stays the laboratory's: a PC started without internet still opens its analysers.
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'config-cache.json'), 'utf8')).serverUrl, 'http://lab.test/api');

  // The copy follows the cloud again: it takes nothing, the result waits, and whoever moved the connector is told.
  following = true;
  let told = 0;
  s.on('copy-following', () => told++);
  FakeLink.all[0].say(RESULT('V-00121-1'));
  await tick(20);
  assert.equal(told, 1);
  assert.equal(s.queue.size, 1, 'nothing is lost');

  s.retarget({ serverUrl: 'http://lab.test/api/', fetchImpl: cloud.fetchImpl, via: null });
  await tick(20);
  assert.equal(s.status().via, null);
  assert.equal(s.queue.size, 0);
  assert.equal(cloud.calls.find((c) => c.route === 'results').body.messages[0].sampleId, 'V-00121-1');
  s.stop();
});

test('a copy past its week keeps the results waiting, and says why', async () => {
  const copyFetch = async (url) => {
    const route = url.split('/instrument-gateway/')[1];
    if (route === 'heartbeat') return new Response(JSON.stringify({ success: true, data: { ok: true, config: config() } }), { status: 200 });
    return new Response(JSON.stringify({ success: false, message: 'a week at most', errors: { copy: 'lease', lease: 'expired' } }), { status: 402 });
  };
  const { s } = service(copyFetch);
  s.start();
  await tick(10);
  FakeLink.all[0].say(RESULT('V-00130'));
  await tick(20);
  assert.equal(s.state, 'offline');
  assert.equal(s.error, 'a week at most');
  assert.equal(s.queue.size, 1);
  s.stop();
});

test('QC runs are dropped at the bench when the analyser is set not to log them', async () => {
  const api = server((route) => (route === 'heartbeat' ? [200, { ok: true, config: config() }] : [503, 'down']));
  const { s } = service(api.fetchImpl);
  s.start();
  await tick(10);
  FakeLink.all[0].say('H|\\^&\rO|1|QC-LOW|||||||||Q\rR|1|^^^GLU|3.0\rL|1|N\r');
  assert.equal(s.queue.size, 0);
  s.stop();
});

test('a changed line is reopened; a rename alone is not', async () => {
  let current = config();
  const api = server(() => [200, { ok: true, config: current }]);
  const { s } = service(api.fetchImpl);
  s.start();
  await tick(10);
  const first = FakeLink.all[0];

  current = config([{ ...INSTRUMENT, name: 'Renamed' }], 3);
  await s.sync();
  assert.equal(FakeLink.all.length, 1);
  assert.equal(first.stops, 0);
  assert.equal(s.status().instruments[0].name, 'Renamed');

  current = config([{ ...INSTRUMENT, tcp: { role: 'server', port: 5200 }, configRevision: 2 }], 4);
  await s.sync();
  assert.equal(first.stops, 1);
  assert.equal(FakeLink.all.length, 2);

  current = config([], 0);
  await s.sync();
  assert.equal(FakeLink.all[1].stops, 1);
  assert.equal(s.status().instruments.length, 0);
  s.stop();
});

test('a host query is asked of the server and answered with its orders', async () => {
  const api = server((route, body) => {
    if (route === 'heartbeat') return [200, { ok: true, config: config() }];
    if (route === 'orders') return [200, { orders: body.sampleIds.map((sampleId) => ({ sampleId, codes: ['GLU', 'UREA'] })) }];
    return [404, 'no'];
  });
  const { s } = service(api.fetchImpl);
  s.start();
  await tick(10);
  FakeLink.all[0].say('H|\\^&\rQ|1|^V-00071||^^^ALL||||||||O\rL|1|N\r');
  await tick(10);
  const asked = api.calls.find((c) => c.route === 'orders').body;
  assert.equal(asked.instrument, INSTRUMENT.id);
  assert.deepEqual(asked.sampleIds, ['V-00071']);
  assert.ok(asked.raw.includes('Q|1|^V-00071'));
  assert.ok(FakeLink.all[0].written.join('').includes('^^^GLU\\^^^UREA'));
  s.stop();
});
