'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { decodeSetupKey, findBundle, installedMongods, installProblems } = require('../src/main/server-install');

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
  const good = { setupKey: key(LAB), username: 'owner', ownerPassword: 'OwnerPass!1', ownerPasswordAgain: 'OwnerPass!1', passphrase: 'a long recovery phrase', passphraseAgain: 'a long recovery phrase', mongod };
  assert.deepEqual(installProblems(good), {});
  assert.deepEqual(installProblems({ ...good, ownerPasswordAgain: 'other' }), { ownerPasswordAgain: 'mismatch' });
  assert.deepEqual(installProblems({ ...good, passphrase: 'short', passphraseAgain: 'short' }), { passphrase: 'too-short' });
  assert.deepEqual(installProblems({ ...good, mongod: 'C:\\nowhere\\mongod.exe', username: 'x', setupKey: 'nope' }), { setupKey: 'invalid', username: 'invalid', mongod: 'missing' });
});
