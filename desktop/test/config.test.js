'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const schema = require('../src/main/config/schema');
const { ConfigStore } = require('../src/main/config/store');

/** Stands in for Electron's safeStorage: reversible, and never the plain text. */
const vault = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`sealed:${Buffer.from(text).toString('hex')}`),
  decryptString: (bytes) => Buffer.from(bytes.toString().slice('sealed:'.length), 'hex').toString(),
};

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-config-'));
}

/** @param {Partial<import('../src/main/config/schema').Config>} overrides */
function config(overrides = {}) {
  const base = schema.defaults();
  return {
    ...base,
    ...overrides,
    deployment: { ...base.deployment, ...overrides.deployment },
    connector: { ...base.connector, ...overrides.connector },
    preferences: { ...base.preferences, ...overrides.preferences },
  };
}

const codes = (problems) => problems.map((p) => `${p.path}:${p.code}`);

// ── migration from the first version's flat file ────────────────────────────

test('a version-1 online install keeps its address, server and key', () => {
  const stored = schema.migrate({ mode: 'online', appUrl: 'https://lab.example.com', serverUrl: 'https://lab.example.com/api', keyEncrypted: 'abc', language: 'en', openAtLogin: true, startHidden: false });
  assert.deepEqual(stored.deployment, { profile: 'online', cloudUrl: 'https://lab.example.com' });
  assert.equal(stored.connector.keyEncrypted, 'abc');
  assert.equal(stored.connector.serverUrl, 'https://lab.example.com/api');
  assert.deepEqual(stored.preferences, { language: 'en', openAtLogin: true, startHidden: false });
});

test('version 1 "offline" is this version\'s standalone', () => {
  assert.equal(schema.migrate({ mode: 'offline', appUrl: '' }).deployment.profile, 'standalone');
});

test('a version-1 file that was never set up stays not set up, rather than "online" with no address', () => {
  assert.equal(schema.migrate({ mode: 'online', appUrl: '' }).deployment.profile, null);
});

test('a file from a newer version is refused, not misread', () => {
  assert.throws(() => schema.migrate({ schemaVersion: 3 }), (error) => error.problems[0].code === 'newer-version');
});

// ── validation ──────────────────────────────────────────────────────────────

test('the installed app reaches the cloud over HTTPS only', () => {
  const plain = config({ deployment: { profile: 'online', cloudUrl: 'http://lab.example.com' } });
  assert.deepEqual(codes(schema.validate(plain, { packaged: true })), ['deployment.cloudUrl:https-required']);
  assert.deepEqual(schema.validate(plain, { packaged: false }), [], "a developer's copy may use a plain dev server");
});

test('online needs an address', () => {
  assert.deepEqual(codes(schema.validate(config({ deployment: { profile: 'online', cloudUrl: '' } }), { packaged: true })), ['deployment.cloudUrl:required']);
});

test('only http and https, and never a user name or password in the address', () => {
  const check = (cloudUrl) => codes(schema.validate(config({ deployment: { profile: 'online', cloudUrl } }), { packaged: false }));
  assert.deepEqual(check('javascript:alert(1)'), ['deployment.cloudUrl:unsupported-scheme']);
  assert.deepEqual(check('file:///C:/Windows'), ['deployment.cloudUrl:unsupported-scheme']);
  assert.deepEqual(check('https://user:secret@lab.example.com'), ['deployment.cloudUrl:credentials-in-url']);
  assert.deepEqual(check('not a url'), ['deployment.cloudUrl:invalid-url']);
});

test('plain HTTP to this PC itself is allowed in the installed app; to anywhere else it is not', () => {
  const server = (serverUrl) => codes(schema.validate(config({ deployment: { profile: 'standalone' }, connector: { serverUrl } }), { packaged: true }));
  assert.deepEqual(server('http://127.0.0.1:5000'), []);
  assert.deepEqual(server('http://localhost:5000'), []);
  assert.deepEqual(server('http://[::1]:5000'), []);
  assert.deepEqual(server('http://192.168.1.20:5000'), ['connector.serverUrl:https-required']);
  assert.deepEqual(server('http://127.0.0.1.evil.example:5000'), ['connector.serverUrl:https-required']);
});

const PAIRED = { url: 'https://192.168.1.20:8443', fingerprint: 'lG8KypelFNNy3azLIMSunkto1fFEKgfdhM6zT3u+RgM=', deviceId: 'a'.repeat(24), token: 't'.repeat(43) };

test('a host needs nothing more; an unknown profile is refused by name', () => {
  assert.deepEqual(codes(schema.validate(config({ deployment: { profile: 'host' } }), { packaged: true })), []);
  assert.deepEqual(codes(schema.validate(config({ deployment: { profile: 'cloud' } }), { packaged: true })), ['deployment.profile:unknown-profile']);
});

test('a client must be paired: an https address, a pinned fingerprint, a device', () => {
  assert.deepEqual(codes(schema.validate(config({ deployment: { profile: 'client', host: PAIRED } }), { packaged: true })), []);
  assert.deepEqual(
    codes(schema.validate(config({ deployment: { profile: 'client' } }), { packaged: true })),
    ['deployment.host.url:required', 'deployment.host.fingerprint:not-paired', 'deployment.host.deviceId:not-paired'],
  );
  assert.deepEqual(
    codes(schema.validate(config({ deployment: { profile: 'client', host: { ...PAIRED, url: 'http://192.168.1.20:8443' } } }), { packaged: false })),
    ['deployment.host.url:https-required'],
    'even a developer’s copy reaches a LAN server over https only',
  );
});

test('the device token is stored encrypted and never handed to a window', () => {
  const dir = tempDir();
  const store = new ConfigStore(dir, vault, { packaged: true });
  store.load();
  store.changeDeployment({ profile: 'client', host: PAIRED });
  assert.ok(!fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').includes(PAIRED.token));
  const again = new ConfigStore(dir, vault, { packaged: true });
  assert.equal(again.load().deployment.host.token, PAIRED.token);
  assert.ok(!JSON.stringify(again.public()).includes(PAIRED.token));
  assert.equal(again.public().host.paired, true);
  assert.equal(again.hostCredential(), `${PAIRED.deviceId}.${PAIRED.token}`);
});

test('an address typed without a scheme means HTTPS', () => {
  assert.equal(schema.normalizeUrl(' lab.example.com/ '), 'https://lab.example.com');
  assert.equal(schema.normalizeUrl('http://127.0.0.1:5000/'), 'http://127.0.0.1:5000');
  assert.equal(schema.normalizeUrl(''), '');
});

test('the key never appears in what may be logged or shown', () => {
  const shown = schema.redact(config({ connector: { serverUrl: '', key: 'lck_secret_value_wxyz' } }));
  assert.ok(!JSON.stringify(shown).includes('lck_secret'));
  assert.equal(shown.connector.keyHint, 'wxyz');
});

// ── the store ───────────────────────────────────────────────────────────────

test('a fresh install has no profile, and nothing opens until it is set up', () => {
  const store = new ConfigStore(tempDir(), vault, { packaged: true });
  assert.equal(store.load().deployment.profile, null);
  assert.equal(store.recovery, null);
});

test('the key is stored encrypted, read back, and never handed to a window', () => {
  const dir = tempDir();
  const store = new ConfigStore(dir, vault, { packaged: true });
  store.load();
  store.saveConnector({ serverUrl: 'https://lab.example.com/api', key: 'lck_abcdefgh' });

  assert.ok(!fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').includes('lck_abcdefgh'));
  const again = new ConfigStore(dir, vault, { packaged: true });
  assert.equal(again.load().connector.key, 'lck_abcdefgh');
  assert.ok(!JSON.stringify(again.public()).includes('lck_abcdefgh'));
  assert.equal(again.public().keyHint, 'efgh');
});

test('a blank key keeps the saved one', () => {
  const store = new ConfigStore(tempDir(), vault, { packaged: true });
  store.load();
  store.saveConnector({ key: 'lck_first' });
  store.saveConnector({ serverUrl: 'https://lab.example.com/api', key: '  ' });
  assert.equal(store.config.connector.key, 'lck_first');
});

test('saving preferences or the connector never changes the profile', () => {
  const store = new ConfigStore(tempDir(), vault, { packaged: true });
  store.load();
  store.changeDeployment({ profile: 'online', cloudUrl: 'https://lab.example.com' });
  store.savePreferences({ language: 'en' });
  store.saveConnector({ serverUrl: 'https://other.example.com/api' });
  assert.equal(store.config.deployment.profile, 'online');
  assert.equal(store.config.deployment.cloudUrl, 'https://lab.example.com');
});

test('an invalid deployment change is refused and the old one stays', () => {
  const dir = tempDir();
  const store = new ConfigStore(dir, vault, { packaged: true });
  store.load();
  store.changeDeployment({ profile: 'online', cloudUrl: 'https://lab.example.com' });
  assert.throws(() => store.changeDeployment({ cloudUrl: 'http://lab.example.com' }), schema.ConfigError);
  assert.throws(() => store.changeDeployment({ profile: 'client' }), schema.ConfigError, 'a client that was never paired');
  const kept = new ConfigStore(dir, vault, { packaged: true }).load().deployment;
  assert.equal(kept.profile, 'online');
  assert.equal(kept.cloudUrl, 'https://lab.example.com');
});

test('a version-1 file is upgraded on disk at the next save, key included', () => {
  const dir = tempDir();
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ mode: 'online', appUrl: 'https://lab.example.com', serverUrl: '', keyEncrypted: vault.encryptString('lck_old').toString('base64'), language: 'ar' }),
  );
  const store = new ConfigStore(dir, vault, { packaged: true });
  assert.equal(store.load().connector.key, 'lck_old');
  store.savePreferences({ language: 'en' });
  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.equal(onDisk.schemaVersion, 2);
  assert.equal(onDisk.deployment.profile, 'online');
  assert.equal(new ConfigStore(dir, vault, { packaged: true }).load().connector.key, 'lck_old');
});

test('a damaged file is set aside and the last good copy restored', () => {
  const dir = tempDir();
  const store = new ConfigStore(dir, vault, { packaged: true });
  store.load();
  store.changeDeployment({ profile: 'online', cloudUrl: 'https://lab.example.com' });
  store.savePreferences({ language: 'en' }); // the first file is now the backup
  fs.writeFileSync(path.join(dir, 'settings.json'), '{ "schemaVersion": 2, "deploym'); // a write cut short

  const recovered = new ConfigStore(dir, vault, { packaged: true });
  assert.equal(recovered.load().deployment.cloudUrl, 'https://lab.example.com');
  assert.equal(recovered.recovery, 'backup');
  assert.ok(fs.readdirSync(dir).some((name) => name.startsWith('settings.unreadable-')), 'the damaged file is kept');
  assert.equal(new ConfigStore(dir, vault, { packaged: true }).load().deployment.profile, 'online', 'and the restored copy is the file again');
});

test('with no good copy at all, it starts as a fresh install and says so — it does not pick a profile', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'settings.json'), 'garbage');
  const store = new ConfigStore(dir, vault, { packaged: true });
  assert.equal(store.load().deployment.profile, null);
  assert.equal(store.recovery, 'reset');
  assert.ok(fs.readdirSync(dir).some((name) => name.startsWith('settings.unreadable-')));
});

test('a file written by a newer version is kept aside, never overwritten', () => {
  const dir = tempDir();
  const newer = JSON.stringify({ schemaVersion: 3, deployment: { profile: 'host' } });
  fs.writeFileSync(path.join(dir, 'settings.json'), newer);
  const store = new ConfigStore(dir, vault, { packaged: true });
  store.load();
  assert.equal(store.recovery, 'reset');
  const kept = fs.readdirSync(dir).filter((name) => name.startsWith('settings.unreadable-'));
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), newer);
});

test('an old address that breaks a newer rule is reported, and does not block saving something else', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ mode: 'online', appUrl: 'http://lab.example.com' }));
  const store = new ConfigStore(dir, vault, { packaged: true });
  store.load();
  assert.deepEqual(codes(store.problems()), ['deployment.cloudUrl:https-required']);
  store.savePreferences({ language: 'en' });
  assert.equal(store.config.deployment.cloudUrl, 'http://lab.example.com', 'reported, not rewritten behind the person’s back');
});

// ── an online PC paired with its branch's copy (D37 step 3) ─────────────────

test('an online PC may keep the branch’s copy PC: pinned, over HTTPS, like a client’s server', () => {
  const PAIRED_COPY = { url: 'https://192.168.1.20:8443', fingerprint: 'A'.repeat(43) + '=', deviceId: '0123456789abcdef01234567', token: 'secret', copy: true };
  const online = { profile: 'online', cloudUrl: 'https://lab.spacea.dev' };
  assert.deepEqual(codes(schema.validate(config({ deployment: { ...online, host: PAIRED_COPY } }), { packaged: true })), []);
  assert.deepEqual(codes(schema.validate(config({ deployment: { ...online, host: { ...PAIRED_COPY, url: 'http://192.168.1.20:8443' } } }), { packaged: true })), ['deployment.host.url:https-required']);
  // An online PC that is no copy's ignores whatever a LAN pairing left behind.
  assert.deepEqual(codes(schema.validate(config({ deployment: { ...online, host: { ...PAIRED_COPY, copy: undefined, fingerprint: 'x' } } }), { packaged: true })), []);
});

test('the copy pairing is kept with its token sealed, and left behind when the laboratory’s address changes', () => {
  const dir = tempDir();
  try {
    const store = new ConfigStore(dir, vault, { packaged: true });
    store.load();
    store.changeDeployment({ profile: 'online', cloudUrl: 'https://lab.spacea.dev' });
    store.changeDeployment({ host: { url: 'https://192.168.1.20:8443', fingerprint: 'A'.repeat(43) + '=', deviceId: '0123456789abcdef01234567', token: 'secret', copy: true } });
    const again = new ConfigStore(dir, vault, { packaged: true });
    again.load();
    assert.equal(again.config.deployment.host.copy, true);
    assert.equal(again.hostCredential(), '0123456789abcdef01234567.secret');
    assert.ok(!fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((name) => name.endsWith('.json'))), 'utf8').includes('"secret"'), 'the token is sealed');
    again.changeDeployment({ cloudUrl: 'https://other.spacea.dev' });
    assert.equal(again.config.deployment.host.url, '');
    assert.equal(again.hostCredential(), '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
