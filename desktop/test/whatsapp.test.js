'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { DEFAULTS, validateServerConfig, whatsappEntry } = require('../server/config');
const { ensureSecrets } = require('../server/secrets');
const { EXIT_CODE: REFUSED_FILES, MARK } = require('../server/integrity');
const { WhatsappGateway, gatewayEnv, labApiWhatsappEnv, whatsappAllowed } = require('../server/whatsapp');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-whatsapp-'));
const licence = (state, features) => ({ state, daysRemaining: 100, license: { edition: 'offline-standalone', features, limits: {} } });

/** A free port on 127.0.0.1. */
async function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {net.AddressInfo} */ (server.address());
      server.close(() => resolve(port));
    });
  });
}

/**
 * A server root whose "gateway" is a few lines: listens on WA_PORT, closes on
 * the IPC 'shutdown' — or, by `behaviour`, crashes once, or refuses its files.
 */
function fakeRoot(behaviour = 'normal') {
  const root = tempDir();
  const entry = whatsappEntry(root);
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  const crashedFlag = path.join(root, 'crashed-once');
  fs.writeFileSync(
    entry,
    `
    const fs = require('fs');
    if (${JSON.stringify(behaviour)} === 'refuse') {
      process.stderr.write('refused\\n${MARK} ' + JSON.stringify({ reason: 'changed-file', file: 'api/dist/x.js' }) + '\\n');
      process.exit(${REFUSED_FILES});
    }
    if (${JSON.stringify(behaviour)} === 'crash-once' && !fs.existsSync(${JSON.stringify(crashedFlag)})) {
      fs.writeFileSync(${JSON.stringify(crashedFlag)}, 'x');
      process.exit(3);
    }
    const server = require('net').createServer().listen(Number(process.env.WA_PORT), '127.0.0.1');
    console.log('fake gateway', process.env.WA_PORT, process.env.DEPLOYMENT_PROFILE, process.env.BIND_HOST);
    process.on('message', (m) => { if (m === 'shutdown') server.close(() => process.exit(0)); });
    `,
  );
  return root;
}

function gateway(root, port, overrides = {}) {
  const lines = [];
  const damaged = [];
  const g = new WhatsappGateway({
    node: process.execPath,
    serverRoot: root,
    port,
    env: () => ({ ...process.env, WA_PORT: String(port), DEPLOYMENT_PROFILE: 'offline', BIND_HOST: '127.0.0.1' }),
    output: () => undefined,
    log: (line) => lines.push(line),
    backoff: () => 50,
    onDamaged: (reason, file) => damaged.push({ reason, file }),
    ...overrides,
  });
  return { g, lines, damaged };
}

const until = async (condition, ms = 10_000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
};

// ── the licence decides ─────────────────────────────────────────────────────

test('WhatsApp runs only on a usable licence that includes it', () => {
  assert.equal(whatsappAllowed(licence('valid', 'all')), true);
  assert.equal(whatsappAllowed(licence('valid', ['labs.core', 'integrations.whatsapp'])), true);
  assert.equal(whatsappAllowed(licence('grace', ['integrations.whatsapp'])), true);
  assert.equal(whatsappAllowed(licence('valid', ['labs.core'])), false, 'the feature is not in the licence');
  assert.equal(whatsappAllowed(licence('expired', 'all')), false, 'read-only: nothing new goes out');
  assert.equal(whatsappAllowed({ state: 'missing', license: null }), false);
  assert.equal(whatsappAllowed(null), false, 'unknown is not allowed');
});

// ── the two processes are wired to each other ──────────────────────────────

test('the lab API and the gateway share one key and one webhook secret, and the gateway stays on this PC', () => {
  const secrets = /** @type {any} */ ({ whatsappApiKey: 'wak_0123456789ab_' + 'k'.repeat(43), whatsappWebhookSecret: 'w'.repeat(43), whatsappJwtSecret: 'j'.repeat(64) });
  const lab = labApiWhatsappEnv({ port: 5103, secrets });
  const wa = gatewayEnv({ inherited: {}, version: '1.2.0', port: 5103, apiPort: 5000, mongoUri: 'mongodb://whatsapp:x@127.0.0.1:27117/whatsapp', mediaDir: 'C:\\data\\whatsapp', secrets });
  assert.equal(lab.WA_GATEWAY_URL, 'http://127.0.0.1:5103');
  assert.equal(lab.WA_GATEWAY_API_KEY, wa.WA_PROVISION_API_KEY);
  assert.equal(lab.WA_GATEWAY_WEBHOOK_SECRET, wa.WA_PROVISION_WEBHOOK_SECRET);
  assert.equal(wa.WA_PROVISION_WEBHOOK_URL, 'http://127.0.0.1:5000/integrations/whatsapp/webhook');
  assert.equal(wa.BIND_HOST, '127.0.0.1');
  assert.equal(wa.DEPLOYMENT_PROFILE, 'offline');
  assert.equal(wa.WA_PORT, '5103');
  assert.equal(wa.JWT_SECRET, secrets.whatsappJwtSecret, 'its own token secret, never the laboratory’s');
});

// ── secrets: added once to an existing installation, never regenerated ──────

test('an installation from before gets the WhatsApp secrets added, and keeps its own', () => {
  const file = path.join(tempDir(), 'secrets.json');
  const old = { jwtSecret: 'old-jwt', mongoRootPassword: 'old-root', mongoAppPassword: 'old-app' };
  fs.writeFileSync(file, JSON.stringify(old));
  const lines = [];
  const first = ensureSecrets(file, (line) => lines.push(line));
  assert.equal(first.jwtSecret, 'old-jwt');
  assert.equal(first.mongoRootPassword, 'old-root');
  assert.equal(first.mongoAppPassword, 'old-app');
  assert.match(first.whatsappApiKey, /^wak_[a-f0-9]{12}_[A-Za-z0-9_-]{20,}$/, 'a key the gateway accepts');
  assert.ok(first.whatsappWebhookSecret.length >= 16);
  assert.ok(first.whatsappDbPassword && first.whatsappJwtSecret);
  assert.match(lines.join('\n'), /added whatsappDbPassword, whatsappJwtSecret, whatsappApiKey, whatsappWebhookSecret/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), first, 'written to the file');
  assert.deepEqual(ensureSecrets(file), first, 'and never made again');
  assert.equal(fs.existsSync(`${file}.tmp`), false);
});

test('a new installation has every secret from the start', () => {
  const file = path.join(tempDir(), 'secrets', 'secrets.json');
  const secrets = ensureSecrets(file);
  for (const name of ['jwtSecret', 'mongoRootPassword', 'mongoAppPassword', 'whatsappDbPassword', 'whatsappJwtSecret', 'whatsappApiKey', 'whatsappWebhookSecret']) {
    assert.equal(typeof secrets[name], 'string', name);
  }
});

// ── configuration ───────────────────────────────────────────────────────────

test('the gateway’s port and database must be its own', () => {
  const defaults = structuredClone(DEFAULTS);
  const base = { ...defaults, serverRoot: 'x', node: 'x', mongod: { ...defaults.mongod, binary: 'mongod.exe' } };
  const exists = () => true;
  assert.deepEqual(validateServerConfig(base, { exists }), []);
  assert.match(validateServerConfig({ ...base, whatsapp: { ...base.whatsapp, port: base.api.port } }, { exists }).join(), /whatsapp\.port/);
  assert.match(validateServerConfig({ ...base, whatsapp: { ...base.whatsapp, database: base.database } }, { exists }).join(), /whatsapp\.database/);
});

// ── the process ─────────────────────────────────────────────────────────────

test('started when the licence allows it, stopped cleanly when it no longer does', async () => {
  const port = await freePort();
  const { g, lines } = gateway(fakeRoot(), port);
  await g.sync(true);
  assert.equal(g.running, true);
  assert.equal(g.status().allowed, true);
  await g.sync(true); // a health check later: nothing new
  assert.equal(lines.filter((l) => /started/.test(l)).length, 1, 'started once');
  const child = g.child;
  await g.sync(false);
  assert.equal(g.running, false);
  assert.equal(child.exitCode, 0, 'closed itself on the IPC request, not killed');
  assert.match(lines.join('\n'), /no longer includes WhatsApp/);
});

test('a licence that flips off and back on: the new gateway waits for the old one to close', async () => {
  const port = await freePort();
  const { g, lines } = gateway(fakeRoot(), port);
  await g.sync(true);
  const first = g.child;
  const stopping = g.sync(false);
  await g.sync(true);
  await stopping;
  assert.equal(first.exitCode, 0, 'the first closed itself');
  assert.equal(g.running, true, 'and a second serves');
  assert.notEqual(g.child, first);
  assert.ok(lines.indexOf('whatsapp: stopped') < lines.findLastIndex((l) => /started/.test(l)), lines.join('\n'));
  assert.equal(lines.filter((l) => /exited/.test(l)).length, 0, 'no crash on a shared port');
  await g.stop();
});

test('a gateway that falls over is started again', async () => {
  const port = await freePort();
  const { g, lines } = gateway(fakeRoot('crash-once'), port);
  await g.sync(true);
  assert.ok(await until(() => g.running && lines.some((l) => /exited \(3\); restarting/.test(l))), lines.join('\n'));
  await g.stop();
});

test('a gateway whose program files are refused makes the server damaged, and is not restarted', async () => {
  const port = await freePort();
  const { g, damaged, lines } = gateway(fakeRoot('refuse'), port);
  await g.sync(true);
  assert.ok(await until(() => damaged.length === 1));
  assert.deepEqual(damaged[0], { reason: 'changed-file', file: 'api/dist/x.js' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(g.running, false);
  assert.equal(lines.filter((l) => /started/.test(l)).length, 1);
});

test('a release without the gateway says so once and runs nothing', async () => {
  const { g, lines } = gateway(tempDir(), await freePort());
  assert.equal(g.available(), false);
  await g.sync(true);
  await g.sync(true);
  assert.equal(g.running, false);
  assert.equal(lines.filter((l) => /carries no gateway/.test(l)).length, 1);
});

// ── the real thing: a server whose licence gains WhatsApp, then loses it ─────
//
//   SPACE_TEST_MONGOD=<mongod.exe> SPACE_TEST_SERVER_ROOT=<D:\Back-End\space-sass> npm test
//   (the backend built: npx nest build lab && npx nest build whatsapp)
//
// Set up and supervised as the service would, on throwaway ports and folder; a
// licence is signed here with a throwaway key the API trusts outside production.

const { fork } = require('node:child_process');
const crypto = require('node:crypto');
const { apiEntry, loadServerConfig, writeServerConfig } = require('../server/config');
const { getHealth } = require('../server/supervisor');

const MONGOD = process.env.SPACE_TEST_MONGOD;
const SERVER_ROOT = process.env.SPACE_TEST_SERVER_ROOT;
const live = MONGOD && SERVER_ROOT && fs.existsSync(MONGOD) && fs.existsSync(apiEntry(SERVER_ROOT)) && fs.existsSync(whatsappEntry(SERVER_ROOT));

test('WhatsApp follows the licence on a real server: started when it is added, the lab API links through it, stopped when it is removed', { skip: !live && 'set SPACE_TEST_MONGOD and SPACE_TEST_SERVER_ROOT (with the WhatsApp gateway built)', timeout: 600_000 }, async (t) => {
  const core = require(path.join(SERVER_ROOT, 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'offline', 'license', 'license-core.js'));
  const dataDir = tempDir();
  const API = 5298;
  const WA = 5296;
  const LAB_ID = '6a3a23fb5248934a9c821efb';
  const platform = crypto.generateKeyPairSync('ed25519');
  const env = {
    ...process.env,
    OFFLINE_OWNER_PASSWORD: 'OwnerPass!2026',
    OFFLINE_BACKUP_ADMIN_PASSWORD: 'BackupPass!2026',
    OFFLINE_BACKUP_PASSPHRASE: 'a recovery passphrase for tests',
    // From a repository only: the API is not production, so it trusts this test's key.
    SPACE_LAB_API_NODE_ENV: 'development',
    LICENSE_EXTRA_KEYS: JSON.stringify({ 'wa-test': platform.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }),
    SPACE_LAB_PLATFORM_API: 'http://127.0.0.1:9',
  };

  const setup = await new Promise((resolve) => {
    const child = fork(path.join(__dirname, '..', 'server', 'setup.js'), [
      `--data-dir=${dataDir}`, `--server-root=${SERVER_ROOT}`, `--mongod=${MONGOD}`, '--mongo-port=27218', `--api-port=${API}`,
      `--tenant-id=${LAB_ID}`, '--code=WaTest', '--name-ar=واتساب', '--name-en=WhatsApp test', '--username=owner', '--backup-username=backup', '--no-catalogue',
    ], { env, silent: true });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (out += c));
    child.on('exit', (code) => resolve({ code, out }));
  });
  assert.equal(setup.code, 0, setup.out);
  const config = loadServerConfig(dataDir);
  writeServerConfig(dataDir, { ...config, whatsapp: { ...config.whatsapp, port: WA } });

  const child = fork(path.join(__dirname, '..', 'server', 'main.js'), [`--data-dir=${dataDir}`], { env, silent: true });
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (out += c));
  t.after(async () => {
    if (child.exitCode === null) await Promise.race([new Promise((r) => { child.once('exit', r); child.send('shutdown'); }), new Promise((r) => setTimeout(r, 30_000))]);
  });
  await new Promise((resolve, reject) => {
    child.on('message', (m) => m?.started && resolve(undefined));
    child.on('exit', (code) => reject(new Error(`exited ${code}: ${out}`)));
  });
  const status = () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dataDir, 'status.json'), 'utf8'));
    } catch {
      return null;
    }
  };
  const log = (name) => fs.readFileSync(path.join(dataDir, 'logs', name), 'utf8');
  const listening = (port) => new Promise((resolve) => { const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); resolve(true); }); s.on('error', () => resolve(false)); });

  assert.ok(await until(async () => (await getHealth(API))?.status === 200, 120_000), 'the API answers');
  const call = async (p, { token, method = 'GET', body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${API}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const token = (await call('/auth/login', { method: 'POST', body: { serviceCode: 'watest', username: 'owner', password: 'OwnerPass!2026' } })).json?.access_token;
  assert.ok(token, 'the owner signs in');

  // No licence: no WhatsApp, and nothing on its port.
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(status()?.whatsapp?.allowed, false);
  assert.equal(await listening(WA), false, 'no gateway without a licence that includes WhatsApp');

  const installation = (await call('/license')).json?.installation;
  const licence = (features) => {
    const now = Date.now();
    const payload = {
      schema: 1, licenseId: crypto.randomUUID(), kid: 'wa-test', laboratory: { id: LAB_ID, code: 'watest', name: 'WhatsApp test' },
      edition: 'offline-standalone', features, limits: {}, issuedAt: new Date(now).toISOString(), notBefore: new Date(now - 86_400_000).toISOString(),
      expiresAt: new Date(now + 365 * 86_400_000).toISOString(), graceDays: 14, binding: { installation },
    };
    return JSON.stringify(core.signLicense(payload, platform.privateKey.export({ type: 'pkcs8', format: 'pem' })));
  };

  // A licence WITH WhatsApp: the supervisor starts the gateway by itself, within a health check or two.
  const withWa = await call('/license', { token, method: 'POST', body: { license: licence(['labs.core', 'integrations.whatsapp']) } });
  assert.equal(withWa.json?.state, 'valid', JSON.stringify(withWa.json));
  assert.ok(await until(async () => status()?.whatsapp?.running && (await listening(WA)), 120_000), `the gateway starts: ${log('server.log').slice(-1500)}`);

  // The lab API reaches it with the generated key: its number is created on the gateway.
  const before = await call('/whatsapp/status', { token });
  assert.equal(before.status, 200, JSON.stringify(before.json));
  assert.equal(before.json.configured, true, 'configured: the supervisor gave the API its gateway');
  assert.equal(before.json.linked, false);
  const linked = await call('/whatsapp/connect', { token, method: 'POST' });
  assert.ok(linked.status === 200 || linked.status === 201, `connect: ${linked.status} ${JSON.stringify(linked.json)} ${log('whatsapp.log').slice(-2000)}`);
  assert.equal(linked.json.linked, true, 'the gateway now holds this laboratory’s number');
  assert.ok(linked.json.connection, 'and reports its connection (a QR to scan, or connecting)');
  assert.match(log('whatsapp.log'), /lab API's key is provisioned/);
  assert.doesNotMatch(log('whatsapp.log'), /password\s*:/i, 'no operator password in the log');

  // A licence WITHOUT it: the gateway is stopped, and the API refuses WhatsApp (402).
  const without = await call('/license', { token, method: 'POST', body: { license: licence(['labs.core']) } });
  assert.equal(without.json?.state, 'valid');
  assert.ok(await until(async () => status()?.whatsapp?.running === false && !(await listening(WA)) && /whatsapp: stopped/.test(log('server.log')), 120_000), `the gateway stops: ${log('server.log').slice(-800)}`);
  assert.equal((await call('/whatsapp/status', { token })).status, 402);
  assert.match(log('server.log'), /no longer includes WhatsApp — stopping the gateway[\s\S]*whatsapp: stopped/);
  assert.doesNotMatch(log('server.log'), /whatsapp: exited/, 'stopped on request, not crashed and restarted');
});
