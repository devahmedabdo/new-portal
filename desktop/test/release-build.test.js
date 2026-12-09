'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { nextPatch, compareVersions, builtReleases, isNgServe, isTestRun, isLibsWatch, readFlags, planRelease } = require('../tools/release-build');

/** A release root with the given folders; a full server gets its manifest, an installer its .exe. */
function releaseRoot(/** @type {Record<string, string[]>} */ days) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-build-'));
  for (const [day, folders] of Object.entries(days)) {
    for (const folder of folders) {
      const dir = path.join(root, day, folder.replace(/\?$/, ''));
      fs.mkdirSync(dir, { recursive: true });
      if (folder.endsWith('?')) continue; // what a failed run leaves: the folder, not the result
      const server = /^server-(\d+\.\d+\.\d+)$/.exec(folder);
      if (server) fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
      const installer = /^installer-(\d+\.\d+\.\d+)$/.exec(folder);
      if (installer) fs.writeFileSync(path.join(dir, `Space Lab Setup ${installer[1]}.exe`), '');
    }
  }
  return root;
}

const plan = (/** @type {string[]} */ argv, /** @type {string} */ root, packageVersion = '1.0.22') =>
  planRelease(readFlags([...argv, `--root=${root}`]), { packageVersion, today: '2026-12-03' });

test('versions compare as numbers, and the next is the next patch', () => {
  assert.equal(nextPatch('1.1.19'), '1.1.20');
  assert.equal(compareVersions('1.1.10', '1.1.9'), 1);
  assert.equal(compareVersions('1.0.22', '1.0.22'), 0);
  assert.throws(() => nextPatch('1.1'));
});

test('only finished releases count — not light copies, not a failed run', () => {
  const root = releaseRoot({
    '2026-11-30': ['server-1.1.12', 'server-1.1.12-light', 'installer-1.0.15'],
    '2026-12-02': ['server-1.1.19', 'server-1.1.19-symbols', 'installer-1.0.22'],
    '2026-12-03': ['server-1.1.20?', 'installer-1.0.23?'],
  });
  const { servers, installers } = builtReleases(root);
  assert.deepEqual([...servers.keys()].sort(), ['1.1.12', '1.1.19']);
  assert.deepEqual([...installers.keys()].sort(), ['1.0.15', '1.0.22']);
});

test('with no versions named, the next of each', () => {
  const root = releaseRoot({ '2026-12-02': ['server-1.1.19', 'installer-1.0.22'] });
  const p = plan([], root);
  assert.equal(p.server, '1.1.20');
  assert.equal(p.app, '1.0.23');
  assert.equal(p.serverDir, path.join(root, '2026-12-03', 'server-1.1.20'));
  assert.equal(p.installerExe, path.join(root, '2026-12-03', 'installer-1.0.23', 'Space Lab Setup 1.0.23.exe'));
  assert.equal(p.from, 'libs');
});

test('a version is built once, and never older than the newest', () => {
  const root = releaseRoot({ '2026-12-02': ['server-1.1.19', 'installer-1.0.22'] });
  assert.throws(() => plan(['--server=1.1.19', '--app=1.0.23'], root), /already built/);
  assert.throws(() => plan(['--server=1.1.18', '--app=1.0.23'], root), /not newer/);
  assert.throws(() => plan(['--server=1.1.20', '--app=1.0.22'], root), /already built/);
  assert.throws(() => plan(['--server=1.1.20', '--app=1.0.21'], root), /older than/);
});

test('resuming names its release, and past the server needs that bundle', () => {
  const root = releaseRoot({ '2026-12-02': ['server-1.1.19'], '2026-12-03': ['server-1.1.20', 'installer-1.0.23?'] });
  assert.throws(() => plan(['--from=installer'], root), /name its --server and --app/);
  const p = plan(['--from=installer', '--server=1.1.20', '--app=1.0.23'], root, '1.0.23');
  assert.equal(p.runs('installer'), true);
  assert.equal(p.runs('server'), false);
  assert.throws(() => plan(['--from=media', '--server=1.1.21', '--app=1.0.23'], root), /needs the server bundle/);
  assert.throws(() => plan(['--from=nowhere', '--server=1.1.20', '--app=1.0.23'], root), /--from must be/);
  assert.throws(() => plan(['--srever=1.1.20'], root), /Unknown option/);
});

test('ng serve and the libraries\' watch are told from other node processes', () => {
  assert.equal(isNgServe('"C:\\Program Files\\nodejs\\node.exe" "D:\\Front-End\\Front Apps\\node_modules\\@angular\\cli\\bin\\ng.js" serve lab --configuration local'), true);
  assert.equal(isNgServe('node  D:\\x\\node_modules\\.bin\\..\\@angular\\cli\\bin\\ng.js serve portal'), true);
  assert.equal(isNgServe('node node_modules/@angular/cli/bin/ng.js build lab'), false);
  assert.equal(isNgServe('node tools/release-build.js'), false);
  assert.equal(isLibsWatch('node tools/build.mjs --watch'), true);
  assert.equal(isLibsWatch('node tools/build.mjs'), false);
});

test('a test run is told from a build', () => {
  // What ran beside the 1.0.31 release on 2026-12-09, holding 3.7 GB.
  assert.equal(isTestRun('"C:\\Program Files\\nodejs\\node.exe" D:\\Back-End\\space-sass\\node_modules\\jest-worker\\build\\processChild.js'), true);
  assert.equal(isTestRun('"node" "D:\\Back-End\\space-sass\\node_modules\\.bin\\\\..\\jest\\bin\\jest.js" libs/common apps/lab'), true);
  assert.equal(isTestRun('node node_modules/vitest/vitest.mjs run'), true);
  assert.equal(isTestRun('node node_modules/@angular/cli/bin/ng.js test lab --watch=false'), true);
  assert.equal(isTestRun('node node_modules/@angular/cli/bin/ng.js build lab'), false);
  assert.equal(isTestRun('node node_modules/@angular/cli/bin/ng.js serve lab'), false);
  assert.equal(isTestRun('node tools/release-build.js --from=installer'), false);
});
