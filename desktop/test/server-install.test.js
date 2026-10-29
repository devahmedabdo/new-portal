'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { decodeSetupKey, findBundle, installedMongods, installProblems, recoveryCredentials } = require('../src/main/server-install');

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'space-install-'));
const key = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const LAB = { v: 1, id: '6a3a23fb5248934a9c821ef8', code: 'alnoor', name: { ar: 'معمل النور', en: 'Al Noor' } };

test('a setup key names a laboratory: its reserved id, code and name — and nothing else passes', () => {
  assert.deepEqual(decodeSetupKey(key(LAB)), { id: LAB.id, code: 'alnoor', name: LAB.name });
  assert.deepEqual(decodeSetupKey(` ${key({ ...LAB, name: { en: 'Al Noor' } })}\n`)?.name, { ar: 'Al Noor', en: 'Al Noor' }, 'one language fills the other');
  for (const bad of [key({ ...LAB, v: 2 }), key({ ...LAB, id: 'xyz' }), key({ ...LAB, code: 'Al Noor' }), key({ ...LAB, name: {} }), 'not a key', '', null]) {
    assert.equal(decodeSetupKey(bad), null, String(bad));
  }
});

test('the bundle is found from the media root or the bundle itself, with the service wrapper beside it', () => {
  const media = scratch();
  const bundle = path.join(media, 'server');
  fs.mkdirSync(path.join(bundle, 'server'), { recursive: true });
  fs.writeFileSync(path.join(bundle, 'manifest.json'), '{}');
  fs.writeFileSync(path.join(bundle, 'server', 'install.js'), '');
  assert.deepEqual(findBundle(media), { bundle, winsw: null });
  fs.writeFileSync(path.join(media, 'SpaceLabServer-WinSW.exe'), '');
  assert.deepEqual(findBundle(media), { bundle, winsw: path.join(media, 'SpaceLabServer-WinSW.exe') });
  assert.equal(findBundle(bundle)?.bundle, bundle);
  assert.equal(findBundle(scratch()), null);
});

test('MongoDB servers are found where their installer puts them, newest first', () => {
  const programFiles = scratch();
  for (const version of ['5.0', '8.0', '7.0']) {
    fs.mkdirSync(path.join(programFiles, 'MongoDB', 'Server', version, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(programFiles, 'MongoDB', 'Server', version, 'bin', 'mongod.exe'), '');
  }
  fs.mkdirSync(path.join(programFiles, 'MongoDB', 'Server', '6.0', 'bin'), { recursive: true });
  assert.deepEqual(installedMongods(programFiles).map((m) => m.version), ['8.0', '7.0', '5.0']);
  assert.deepEqual(installedMongods(scratch()), []);
});

test('the installation is checked field by field before Windows is asked anything', () => {
  const mongod = path.join(scratch(), 'mongod.exe');
  fs.writeFileSync(mongod, '');
  const good = {
    setupKey: key(LAB), username: 'owner', ownerPassword: 'OwnerPass!1', ownerPasswordAgain: 'OwnerPass!1',
    backupUsername: 'backup', backupPassword: 'BackupPass!1', backupPasswordAgain: 'BackupPass!1',
    passphrase: 'a long recovery phrase', passphraseAgain: 'a long recovery phrase', mongod,
  };
  assert.deepEqual(installProblems(good), {});
  assert.deepEqual(installProblems({ ...good, ownerPasswordAgain: 'other' }), { ownerPasswordAgain: 'mismatch' });
  // The backup administrator: required, another account than the owner, its own password.
  assert.deepEqual(installProblems({ ...good, backupUsername: undefined, backupPassword: undefined }), { backupUsername: 'invalid', backupPassword: 'too-short' });
  assert.deepEqual(installProblems({ ...good, backupUsername: ' OWNER ' }), { backupUsername: 'same-as-owner' });
  assert.deepEqual(installProblems({ ...good, backupPasswordAgain: 'other' }), { backupPasswordAgain: 'mismatch' });
  // Media carrying its own MongoDB asks for none.
  assert.deepEqual(installProblems({ ...good, mongod: '' }), { mongod: 'missing' });
  assert.deepEqual(installProblems({ ...good, mongod: '' }, { bundledMongo: true }), {});
  assert.deepEqual(installProblems({ ...good, passphrase: 'short', passphraseAgain: 'short' }), { passphrase: 'too-short' });
  assert.deepEqual(installProblems({ ...good, mongod: 'C:\\nowhere\\mongod.exe', username: 'x', setupKey: 'nope' }), { setupKey: 'invalid', username: 'invalid', mongod: 'missing' });
});

test('the recovery secrets are made here (D24): readable on paper, fresh every time, and accepted by the installer', () => {
  const made = recoveryCredentials('owner');
  assert.equal(made.backupUsername, 'backup');
  assert.match(made.backupPassword, /^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/, 'four groups, no I, L, O or U');
  assert.match(made.passphrase, /^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/, 'six groups');
  const again = recoveryCredentials('owner');
  assert.notEqual(again.backupPassword, made.backupPassword);
  assert.notEqual(again.passphrase, made.passphrase);
  // An owner called "backup" does not collide with the backup administrator.
  assert.equal(recoveryCredentials('backup').backupUsername, 'recovery');

  const mongod = path.join(scratch(), 'mongod.exe');
  fs.writeFileSync(mongod, '');
  for (const owner of ['owner', 'backup']) {
    const r = recoveryCredentials(owner);
    const input = {
      setupKey: key(LAB), username: owner, ownerPassword: 'OwnerPass!1', ownerPasswordAgain: 'OwnerPass!1', mongod,
      backupUsername: r.backupUsername, backupPassword: r.backupPassword, backupPasswordAgain: r.backupPassword,
      passphrase: r.passphrase, passphraseAgain: r.passphrase,
    };
    assert.deepEqual(installProblems(input), {}, owner);
  }
  // Every character of the alphabet turns up: nothing is skewed out of it.
  const seen = new Set(Array.from({ length: 200 }, () => recoveryCredentials('owner').passphrase.replace(/-/g, '')).join(''));
  assert.equal(seen.size, 32);
});

test("the server PC's window shows its own server's lab build, beside the API it talks to", () => {
  const { serverLabBuild } = require('../src/main/server-install');
  const root = path.join(scratch(), 'Server', 'current');
  const dataDir = scratch();
  fs.mkdirSync(path.join(root, 'api'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'server.json'), JSON.stringify({ serverRoot: path.join(root, 'api'), gateway: { labRoot: '' } }));
  assert.equal(serverLabBuild(dataDir), null, 'no lab build in the bundle: the app falls back to its own');
  fs.mkdirSync(path.join(root, 'lab'));
  fs.writeFileSync(path.join(root, 'lab', 'index.html'), '<!doctype html>');
  assert.equal(serverLabBuild(dataDir), path.join(root, 'lab'));
  assert.equal(serverLabBuild(scratch()), null, 'no server here');
});

test('the lab server on this PC follows its build: a changed index.html gets a CSP with its own hashes', async () => {
  const { serveBuild } = require('../src/main/offline-server');
  const dir = scratch();
  const page = (handler) => `<!doctype html><html><head><link rel="stylesheet" href="a.css" media="print" onload="${handler}"></head><body><app-root></app-root></body></html>`;
  fs.writeFileSync(path.join(dir, 'index.html'), page("this.media='all'"));
  const port = 5420 + Math.floor(Math.random() * 40);
  const served = await serveBuild(dir, { port, apiOrigin: 'http://127.0.0.1:5000' });
  try {
    const first = (await fetch(`http://127.0.0.1:${port}/`)).headers.get('content-security-policy');
    await new Promise((resolve) => setTimeout(resolve, 20));
    fs.writeFileSync(path.join(dir, 'index.html'), page("this.media='all';this.dataset.v='2'"));
    const second = (await fetch(`http://127.0.0.1:${port}/`)).headers.get('content-security-policy');
    assert.ok(first && second, 'a policy each time');
    assert.notEqual(second, first, 'the new page brings its own handler hash');
  } finally {
    served.close();
  }
});
