'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const { ensureInstallationKey, ensureKeyFile, ensureSecrets } = require('../server/secrets');

/** Each access rule on a path, by SID: "S-1-5-19=Modify, Synchronize". */
function rules(target) {
  const script = `& { $acl = Get-Acl -LiteralPath $args[0]; ($acl.AreAccessRulesProtected); $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value + '=' + $_.FileSystemRights } } '${target}'`;
  const out = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
  const [isProtected, ...lines] = out.stdout.trim().split(/\r?\n/);
  return { inheritanceCut: isProtected === 'True', rules: lines };
}

// The Windows service runs the server as LocalService (winsw/SpaceLabServer.xml).
// install.js grants it the data folder; the secrets cut inheritance, so they
// must name it themselves — or the service cannot read them, and cannot start.
test('the service account can use the secrets the setup restricts', { skip: process.platform !== 'win32' && 'Windows ACLs' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-acl-test-'));
  ensureSecrets(path.join(dir, 'secrets', 'secrets.json'));
  ensureKeyFile(path.join(dir, 'secrets', 'mongod.key'));
  ensureInstallationKey(path.join(dir, 'secrets', 'installation-key.pem'));
  for (const name of ['secrets', path.join('secrets', 'secrets.json'), path.join('secrets', 'mongod.key'), path.join('secrets', 'installation-key.pem')]) {
    const seen = rules(path.join(dir, name));
    assert.equal(seen.inheritanceCut, true, `${name}: still closed to everyone else`);
    assert.ok(seen.rules.some((rule) => /^S-1-5-19=.*Modify/.test(rule)), `${name}: LocalService may read and write it — ${seen.rules.join(', ')}`);
    assert.ok(!seen.rules.some((rule) => /^S-1-5-32-545=|^S-1-1-0=/.test(rule)), `${name}: not Users, not Everyone`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
