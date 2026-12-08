'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const { test } = require('node:test');

const { DEFAULTS, apiEntry, validateServerConfig } = require('../server/config');
const { RollingLog, backoff, backupsToPrune, getHealth, nextDailyRun } = require('../server/supervisor');

// ── rules, without a server ────────────────────────────────────────────────

const valid = { ...DEFAULTS, serverRoot: 'C:/srv', node: 'C:/node.exe', mongod: { ...DEFAULTS.mongod, binary: 'C:/mongod.exe' } };
const everythingExists = { exists: () => true };

test('a sound configuration has no problems', () => {
  assert.deepEqual(validateServerConfig(valid, everythingExists), []);
});

test('the API is never put on the network by the configuration', () => {
  assert.match(validateServerConfig({ ...valid, api: { ...valid.api, bindHost: '0.0.0.0' } }, everythingExists).join(), /never on the network/);
});

test('ports, names and the backup time are checked, and a missing program is named', () => {
  const problems = validateServerConfig(
    { ...valid, api: { ...valid.api, port: 27117 }, database: 'bad name!', backup: { ...valid.backup, time: '25:00', keep: 0 } },
    { exists: (file) => file !== 'C:/mongod.exe' },
  ).join(' | ');
  for (const expected of ['same', 'database', 'HH:MM', 'keep', 'mongod.binary']) assert.match(problems, new RegExp(expected));
});

test('a restart waits longer after each quick failure, up to a minute', () => {
  assert.deepEqual([0, 1, 2, 3, 6, 10].map(backoff), [1000, 2000, 4000, 8000, 60000, 60000]);
});

test('the nightly backup is the next HH:MM after now, today or tomorrow', () => {
  const now = new Date(2026, 9, 14, 1, 0);
  assert.equal(nextDailyRun('02:30', now).getTime(), new Date(2026, 9, 14, 2, 30).getTime());
  assert.equal(nextDailyRun('00:30', now).getTime(), new Date(2026, 9, 15, 0, 30).getTime());
  assert.equal(nextDailyRun('01:00', now).getTime(), new Date(2026, 9, 15, 1, 0).getTime(), 'exactly now is tomorrow');
});

test('pruning keeps the newest backups and touches nothing else', () => {
  const names = ['space-lab-2026-10-01.slbackup', 'notes.txt', 'space-lab-2026-10-03.slbackup', 'space-lab-2026-10-02.slbackup'];
  assert.deepEqual(backupsToPrune(names, 2), ['space-lab-2026-10-01.slbackup']);
  assert.deepEqual(backupsToPrune(names, 5), []);
});

test('the log rolls over instead of filling the disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-log-'));
  const log = new RollingLog(path.join(dir, 'server.log'), { maxBytes: 100, keep: 2 });
  for (let i = 0; i < 20; i++) log.write('x'.repeat(30) + '\n');
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['server.log', 'server.log.1', 'server.log.2']);
  assert.ok(fs.statSync(path.join(dir, 'server.log')).size <= 100);
});

// ── the real thing, when a mongod and a built server are at hand ───────────
//
//   SPACE_TEST_MONGOD=<mongod.exe> SPACE_TEST_SERVER_ROOT=<D:\Back-End\space-sass> npm test
//
// Runs setup, then the supervisor as the service would, on throwaway ports and
// a throwaway folder: kills its processes and watches them come back, takes a
// backup, stops it, and starts it again.

const MONGOD = process.env.SPACE_TEST_MONGOD;
const SERVER_ROOT = process.env.SPACE_TEST_SERVER_ROOT;
const live = MONGOD && SERVER_ROOT && fs.existsSync(MONGOD) && fs.existsSync(apiEntry(SERVER_ROOT));

const until = async (condition, ms = 90_000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await condition();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('timed out');
};
const readStatus = (dir) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'status.json'), 'utf8'));
  } catch {
    return null;
  }
};

test('the server: set up, supervised, recovered, backed up, stopped and started again', { skip: !live && 'set SPACE_TEST_MONGOD and SPACE_TEST_SERVER_ROOT', timeout: 600_000 }, async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-server-'));
  // A failed assertion must not leave a supervisor (and its mongod) running: shut down what is still up.
  /** @type {Set<{ child: import('child_process').ChildProcess, stop: () => Promise<unknown> }>} */
  const running = new Set();
  t.after(async () => {
    for (const server of running) if (server.child.exitCode === null) await Promise.race([server.stop(), new Promise((r) => setTimeout(r, 30_000))]);
  });
  const API = 5299;
  const env = { ...process.env, OFFLINE_OWNER_PASSWORD: 'OwnerPass!2026', OFFLINE_BACKUP_ADMIN_PASSWORD: 'BackupPass!2026', OFFLINE_BACKUP_PASSPHRASE: 'a recovery passphrase for tests' };
  const setupArgs = [
    `--data-dir=${dataDir}`, `--server-root=${SERVER_ROOT}`, `--mongod=${MONGOD}`, '--mongo-port=27217', `--api-port=${API}`,
    '--tenant-id=6a3a23fb5248934a9c821efa', '--code=ServerTest', '--name-ar=اختبار', '--name-en=Server test', '--username=owner', '--backup-username=backup', '--no-catalogue',
  ];

  const runSetup = () =>
    new Promise((resolve) => {
      const child = fork(path.join(__dirname, '..', 'server', 'setup.js'), setupArgs, { env, silent: true });
      let out = '';
      child.stdout.on('data', (c) => (out += c));
      child.stderr.on('data', (c) => (out += c));
      child.on('exit', (code) => resolve({ code, out }));
    });
  const first = await runSetup();
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /replica set .* initiated/);
  const again = await runSetup();
  assert.equal(again.code, 0, `setup can be run again: ${again.out}`);
  assert.doesNotMatch(again.out, /initiated|created —/, 'a second setup sets nothing up twice');

  const secrets = fs.readFileSync(path.join(dataDir, 'secrets', 'secrets.json'), 'utf8');
  assert.ok(!fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8').includes(JSON.parse(secrets).jwtSecret), 'no secret in server.json');

  const start = () => {
    const child = fork(path.join(__dirname, '..', 'server', 'main.js'), [`--data-dir=${dataDir}`], { silent: true });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (out += c));
    const started = new Promise((resolve, reject) => {
      child.on('message', (m) => m?.started && resolve(undefined));
      child.on('exit', (code) => reject(new Error(`exited ${code}: ${out}`)));
    });
    const server = { child, started, stop: () => new Promise((resolve) => { child.once('exit', resolve); child.send('shutdown'); }) };
    running.add(server);
    return server;
  };

  const server = start();
  await server.started;
  const health = await until(async () => {
    const h = await getHealth(API);
    return h?.status === 200 ? h : null;
  });
  assert.equal(health.body.laboratory.code, 'servertest');
  assert.equal(health.body.database.primary, true);

  // The API dies: the supervisor starts it again.
  const apiPid = await until(() => readStatus(dataDir)?.api?.pid);
  process.kill(apiPid);
  await until(async () => {
    const s = readStatus(dataDir);
    return s?.api?.pid && s.api.pid !== apiPid && (await getHealth(API))?.status === 200;
  });

  // MongoDB dies: the supervisor starts it again, and the API reconnects.
  const mongoPid = readStatus(dataDir).mongo.pid;
  process.kill(mongoPid);
  await until(async () => {
    const s = readStatus(dataDir);
    return s?.mongo?.pid && s.mongo.pid !== mongoPid && s.mongo.running && (await getHealth(API))?.status === 200;
  });

  // The way back in (B6): the backup administrator made at setup signs in, and
  // accounts.js gives the owner a temporary password through the real, authenticated MongoDB.
  const signIn = async (username, password) => {
    const response = await fetch(`http://127.0.0.1:${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serviceCode: 'servertest', username, password }) });
    return response.status;
  };
  assert.equal(await signIn('backup', 'BackupPass!2026'), 200, 'the backup administrator signs in');
  const { accounts } = require('../server/accounts');
  const admins = await accounts(['list-admins', `--data-dir=${dataDir}`]);
  assert.deepEqual(admins.administrators.map((a) => [a.username, a.owner]), [['backup', false], ['owner', true]]);
  const reset = await accounts(['reset-password', '--username=owner', `--data-dir=${dataDir}`]);
  assert.equal(reset.temporary, true);
  assert.notEqual(await signIn('owner', 'OwnerPass!2026'), 200, 'the old password stops working');
  assert.equal(await signIn('owner', reset.password), 200, 'the temporary one works');

  // A backup, on request.
  const backup = await new Promise((resolve) => {
    server.child.on('message', (m) => m?.backup && resolve(m.backup));
    server.child.send('backup');
  });
  assert.equal(backup.ok, true, JSON.stringify(backup));
  assert.ok(fs.existsSync(backup.file));
  assert.equal(readStatus(dataDir).backup.last.ok, true);

  // Not moving online: the API says so to anyone on this PC, and the status file carries nothing.
  const summary = await (await fetch(`http://127.0.0.1:${API}/offline-migration/summary`)).json();
  assert.deepEqual(summary, { stage: null, running: null, movedTo: null, api: null, frozen: false });
  assert.equal(readStatus(dataDir).migration, null);

  // The backup restored beside the laboratory, while it runs — into a new database, checked.
  const { restoreCommand } = require('../server/restore');
  process.env.OFFLINE_BACKUP_PASSPHRASE = env.OFFLINE_BACKUP_PASSPHRASE;
  const listed = await restoreCommand(['list', `--data-dir=${dataDir}`]);
  assert.ok(listed.backups.some((b) => b.file === backup.file), 'the backup is listed');
  const restored = await restoreCommand(['restore', `--file=${backup.file}`, `--data-dir=${dataDir}`]);
  assert.notEqual(restored.database, listed.database, 'never into the database in use');
  await assert.rejects(restoreCommand(['use', `--restored=${restored.name}`, `--data-dir=${dataDir}`]), /stop the service/, 'never switched under a running server');

  // An orderly stop: nothing left listening.
  const code = await server.stop();
  assert.equal(code, 0);
  assert.equal(await getHealth(API, 1000), null);
  assert.equal(readStatus(dataDir).state, 'stopping');

  // Put into service with the server stopped; it starts on the restored copy, its database
  // user following the configuration — and without setting anything up twice.
  const used = await restoreCommand(['use', `--restored=${restored.name}`, `--data-dir=${dataDir}`]);
  assert.equal(used.using, restored.database);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8')).database, restored.database);
  const second = start();
  await second.started;
  const back = await until(async () => {
    const h = await getHealth(API);
    return h?.status === 200 ? h : null;
  });
  assert.equal(back.body.laboratory.code, 'servertest', 'the laboratory answers from the restored database');
  await second.stop();
  const log = fs.readFileSync(path.join(dataDir, 'logs', 'server.log'), 'utf8');
  assert.doesNotMatch(log, /initiated|administrator created/, 'the service never re-initialises what setup made');
});

// ── a Windows reinstalled over a laboratory's data on another drive (D39) ──────

test('a laboratory continued from its folder: the program is new, the laboratory is not — nothing set up twice, the owner\'s own password', { skip: !live && 'set SPACE_TEST_MONGOD and SPACE_TEST_SERVER_ROOT', timeout: 600_000 }, async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-continued-'));
  const dataDir = path.join(work, 'data');
  /** @type {{ child: import('child_process').ChildProcess, stop: () => Promise<unknown> } | null} */
  let server = null;
  t.after(async () => {
    if (server && server.child.exitCode === null) await Promise.race([server.stop(), new Promise((r) => setTimeout(r, 30_000))]);
  });
  const API = 5297;
  // The program as one Windows had it, and as the next one has it: two folders, the same server.
  const program = (/** @type {string} */ name) => {
    const dir = path.join(work, name);
    fs.mkdirSync(dir);
    fs.symlinkSync(SERVER_ROOT, path.join(dir, 'api'), 'junction');
    return path.join(dir, 'api');
  };
  const runSetup = (/** @type {string[]} */ args, /** @type {NodeJS.ProcessEnv} */ env) =>
    new Promise((resolve) => {
      const child = fork(path.join(__dirname, '..', 'server', 'setup.js'), args, { env, silent: true });
      let out = '';
      child.stdout.on('data', (c) => (out += c));
      child.stderr.on('data', (c) => (out += c));
      child.on('exit', (code) => resolve({ code, out }));
    });

  const before = program('old-windows');
  const first = /** @type {{ code: number, out: string }} */ (
    await runSetup(
      [
        `--data-dir=${dataDir}`, `--server-root=${before}`, `--mongod=${MONGOD}`, '--mongo-port=27218', `--api-port=${API}`,
        '--tenant-id=6a3a23fb5248934a9c821efc', '--code=Continued', '--name-ar=مستمر', '--name-en=Continued', '--username=owner', '--no-catalogue',
      ],
      { ...process.env, OFFLINE_OWNER_PASSWORD: 'OwnerPass!2026', OFFLINE_BACKUP_PASSPHRASE: 'a recovery passphrase for tests' },
    )
  );
  assert.equal(first.code, 0, first.out);
  const keysBefore = fs.readFileSync(path.join(dataDir, 'secrets', 'backup-keys.json'), 'utf8');

  // Windows goes, and its program with it; the folder stays.
  fs.rmSync(path.dirname(before), { recursive: true, force: true });
  const after = program('new-windows');
  const refused = /** @type {{ code: number, out: string }} */ (await runSetup(['--existing', `--data-dir=${path.join(work, 'nothing-here')}`, `--server-root=${after}`, `--mongod=${MONGOD}`], process.env));
  assert.notEqual(refused.code, 0);
  assert.match(refused.out, /holds no laboratory server/);

  // No password, no passphrase: nothing of the laboratory is asked for, because nothing is made.
  const { OFFLINE_OWNER_PASSWORD: _o, OFFLINE_BACKUP_PASSPHRASE: _p, OFFLINE_BACKUP_ADMIN_PASSWORD: _b, ...bare } = process.env;
  const continued = /** @type {{ code: number, out: string }} */ (await runSetup(['--existing', `--data-dir=${dataDir}`, `--server-root=${after}`, `--mongod=${MONGOD}`], bare));
  assert.equal(continued.code, 0, continued.out);
  assert.doesNotMatch(continued.out, /initiated|created|key created/, 'nothing is set up twice');
  assert.match(continued.out, /continued from/);
  const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
  assert.equal(config.serverRoot, after, 'the configuration names the new program');
  assert.equal(config.api.port, API, 'and keeps everything else');
  assert.equal(config.mongod.port, 27218);
  assert.equal(fs.readFileSync(path.join(dataDir, 'secrets', 'backup-keys.json'), 'utf8'), keysBefore, 'the backup key — the first recovery sheet opens every backup');

  const child = fork(path.join(__dirname, '..', 'server', 'main.js'), [`--data-dir=${dataDir}`], { silent: true });
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (out += c));
  server = { child, stop: () => new Promise((resolve) => { child.once('exit', resolve); child.send('shutdown'); }) };
  await new Promise((resolve, reject) => {
    child.on('message', (m) => m?.started && resolve(undefined));
    child.on('exit', (code) => reject(new Error(`exited ${code}: ${out}`)));
  });
  const health = await until(async () => {
    const h = await getHealth(API);
    return h?.status === 200 ? h : null;
  });
  assert.equal(health.body.laboratory.code, 'continued');
  const signIn = await fetch(`http://127.0.0.1:${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serviceCode: 'continued', username: 'owner', password: 'OwnerPass!2026' }) });
  assert.equal(signIn.status, 200, 'the owner signs in with the password they had');
  assert.equal(await server.stop(), 0);
});

// ── a LAN host: the gateway, a client paired with it, and the real API behind ──

const LAB_ROOT = process.env.SPACE_TEST_LAB_ROOT;
const lanLive = live && LAB_ROOT && fs.existsSync(path.join(LAB_ROOT ?? '', 'index.html'));

test('a LAN host: pairing through admin.js, the lab and its API through the gateway, an audit entry, a removal', { skip: !lanLive && 'also set SPACE_TEST_LAB_ROOT (a lab build)', timeout: 600_000 }, async () => {
  const https = require('node:https');
  const tls = require('node:tls');
  const { admin } = require('../server/admin');
  const { pairWithHost } = require('../server/pairing-client');

  const crypto = require('node:crypto');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-host-'));
  const GATEWAY = 8543;
  // A throwaway platform key, trusted by an API told it is not production.
  const platform = crypto.generateKeyPairSync('ed25519');
  const env = {
    ...process.env,
    OFFLINE_OWNER_PASSWORD: 'OwnerPass!2026',
    OFFLINE_BACKUP_PASSPHRASE: 'a recovery passphrase for tests',
    SPACE_LAB_API_NODE_ENV: 'development',
    LICENSE_EXTRA_KEYS: JSON.stringify({ 'test-1': platform.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }),
  };
  const setupOut = await new Promise((resolve) => {
    const child = fork(path.join(__dirname, '..', 'server', 'setup.js'), [
      `--data-dir=${dataDir}`, `--server-root=${SERVER_ROOT}`, `--mongod=${MONGOD}`, '--mongo-port=27317', '--api-port=5399',
      '--tenant-id=6a3a23fb5248934a9c821efb', '--code=HostTest', '--name-ar=مضيف', '--name-en=Host test', '--username=owner', '--no-catalogue',
      '--lan', `--lab-root=${LAB_ROOT}`, `--gateway-port=${GATEWAY}`, '--no-firewall',
    ], { env, silent: true });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (out += c));
    child.on('exit', (code) => resolve({ code, out }));
  });
  assert.equal(setupOut.code, 0, setupOut.out);

  const server = fork(path.join(__dirname, '..', 'server', 'main.js'), [`--data-dir=${dataDir}`], { silent: true, env });
  let serverOut = '';
  server.stdout.on('data', (c) => (serverOut += c));
  server.stderr.on('data', (c) => (serverOut += c));
  await new Promise((resolve, reject) => {
    server.on('message', (m) => m?.started && resolve(undefined));
    server.on('exit', (code) => reject(new Error(`exited ${code}: ${serverOut}`)));
  });
  try {
    const base = `https://127.0.0.1:${GATEWAY}`;

    // No licence: no PC may pair.
    const early = await admin(['pair', `--data-dir=${dataDir}`]);
    await assert.rejects(pairWithHost({ url: base, code: early.code }), (error) => error.reason === 'device-limit');

    // A licence for this installation, through the API on this PC.
    const api = 'http://127.0.0.1:5399';
    const login = await (await fetch(`${api}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serviceCode: 'hosttest', username: 'owner', password: 'OwnerPass!2026' }) })).json();
    const auth = { Authorization: `Bearer ${login.access_token}`, 'Content-Type': 'application/json' };
    const request = await (await fetch(`${api}/license/activation-request`, { headers: auth })).json();
    const core = require(path.join(SERVER_ROOT, 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'offline', 'license', 'license-core.js'));
    const license = core.signLicense({
      schema: 1, licenseId: crypto.randomUUID(), kid: 'test-1', laboratory: request.laboratory, edition: 'offline-host', features: 'all',
      limits: { maxDevices: 2 }, issuedAt: new Date().toISOString(), notBefore: new Date(Date.now() - 86400000).toISOString(),
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(), graceDays: 7, binding: { installation: request.installation },
    }, platform.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const installed = await (await fetch(`${api}/license`, { method: 'POST', headers: auth, body: JSON.stringify({ license: JSON.stringify(license) }) })).json();
    assert.equal(installed.state, 'valid', JSON.stringify(installed));
    // The supervisor reads it at its next health check, or when restarted; a message asks now.
    await until(() => readStatus(dataDir)?.license?.state === 'valid', 30_000);

    const issued = await admin(['pair', `--data-dir=${dataDir}`, '--label=test']);
    assert.match(issued.code, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const paired = await pairWithHost({ url: base, code: issued.code, deviceName: 'TEST-CLIENT' });
    const credential = `${paired.deviceId}.${paired.token}`;
    const certPem = fs.readFileSync(path.join(dataDir, 'gateway-cert.pem'), 'utf8');

    const get = (pathname, headers = {}) =>
      new Promise((resolve, reject) => {
        https.get(`${base}${pathname}`, { ca: certPem, checkServerIdentity: () => undefined, headers }, (r) => {
          let body = '';
          r.on('data', (c) => (body += c));
          r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body }));
        }).on('error', reject);
      });

    const health = await until(async () => {
      const h = await get('/api/health', { 'x-space-device': credential });
      return h.status === 200 ? h : null;
    });
    assert.equal(JSON.parse(health.body).laboratory.code, 'hosttest', 'the real API, through the gateway');
    assert.equal((await get('/api/health')).status, 401, 'not without the credential');

    const page = await get('/patients', { Cookie: `space_device=${encodeURIComponent(credential)}`, Accept: 'text/html' });
    assert.equal(page.status, 200);
    assert.match(page.body, /<app-root/);
    assert.match(page.headers['content-security-policy'], /connect-src 'self';/);

    // The socket.io handshake of the real API, upgraded through the gateway.
    const upgraded = await new Promise((resolve, reject) => {
      const socket = tls.connect({ host: '127.0.0.1', port: GATEWAY, ca: certPem, checkServerIdentity: () => undefined }, () => {
        socket.write(['GET /socket.io/?EIO=4&transport=websocket HTTP/1.1', 'Host: 127.0.0.1', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', `Cookie: space_device=${encodeURIComponent(credential)}`, '', ''].join('\r\n'));
      });
      let text = '';
      socket.on('data', (d) => {
        text += d.toString('latin1');
        if (text.includes('"sid"')) {
          socket.destroy();
          resolve(text);
        }
      });
      socket.on('error', reject);
      setTimeout(() => {
        socket.destroy();
        resolve(text);
      }, 10_000);
    });
    assert.match(upgraded, /101 Switching Protocols/);
    assert.match(upgraded, /"sid"/, 'socket.io opened the session over the joined connection');

    const status = await until(() => {
      const s = readStatus(dataDir);
      return s?.gateway?.devices?.length ? s : null;
    }, 30_000);
    assert.equal(status.gateway.devices[0].name, 'TEST-CLIENT');
    assert.ok(!JSON.stringify(status).includes(paired.token), 'the status never holds a token');

    // The laboratory's own audit log records the pairing.
    const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
    const secrets = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets', 'secrets.json'), 'utf8'));
    const { MongoClient } = require(path.join(SERVER_ROOT, 'node_modules', 'mongodb'));
    const client = await MongoClient.connect(`mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:27317/${config.database}?replicaSet=spacelab&authSource=admin`);
    const entry = await until(() => client.db().collection('audit_logs').findOne({ module: 'connected_devices', action: 'create' }), 15_000);
    await client.close();
    assert.equal(entry.newData.deviceName, 'TEST-CLIENT');

    const removed = await admin(['revoke', `--data-dir=${dataDir}`, `--device=${paired.deviceId}`]);
    assert.equal(removed.revoked, paired.deviceId);
    assert.equal((await get('/api/health', { 'x-space-device': credential })).status, 401, 'a removed PC is refused');
  } finally {
    await new Promise((resolve) => {
      server.once('exit', resolve);
      server.send('shutdown');
    });
  }
});
