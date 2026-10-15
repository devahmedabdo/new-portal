'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { accounts, checkUsername, temporaryPassword } = require('../server/accounts');
const { DEFAULTS } = require('../server/config');

test('a temporary password: three groups of four, nothing that reads as another character, never twice the same', () => {
  const made = Array.from({ length: 200 }, temporaryPassword);
  for (const password of made) assert.match(password, /^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
  assert.equal(new Set(made).size, made.length);
  assert.ok(made.every((password) => password.length >= 8), 'long enough for the server’s rule');
});

test('a username reaches the elevated command line only when it cannot break it', () => {
  assert.equal(checkUsername(' owner '), 'owner');
  assert.equal(checkUsername('د. أحمد'), 'د. أحمد', 'the laboratory allows any name of 3 or more');
  for (const bad of [undefined, '', 'ab', 'a"b c', 'line\nbreak', 'x'.repeat(101)]) assert.throws(() => checkUsername(bad), /username/);
});

test('it says what it does, and refuses before touching anything', async () => {
  await assert.rejects(accounts([]), /Usage/);
  await assert.rejects(accounts(['drop-everything']), /Usage/);
  await assert.rejects(accounts(['reset-password']), /--username/);
});

test('a server that is not running is named as the problem, not a connection error', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-accounts-'));
  const node = process.execPath;
  // A configuration that passes validation, its MongoDB on a port nothing listens on.
  fs.writeFileSync(
    path.join(dataDir, 'server.json'),
    JSON.stringify({ ...DEFAULTS, serverRoot: dataDir, node, mongod: { ...DEFAULTS.mongod, binary: node, port: 1 } }),
  );
  await assert.rejects(accounts(['list-admins', `--data-dir=${dataDir}`]), /not running/);
  fs.rmSync(dataDir, { recursive: true, force: true });
});
