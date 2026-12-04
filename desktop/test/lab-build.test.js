'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { labBuildProblem, assertShippableLabBuild } = require('../tools/lab-build');

function build(html) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-build-'));
  if (html !== null) fs.writeFileSync(path.join(dir, 'index.html'), html);
  return dir;
}

test('a production build ships: its entry script is hashed', () => {
  const dir = build('<html><body><app-root></app-root><script src="polyfills-ABCD1234.js" type="module"></script><script src="main-BSU5353D.js" type="module"></script></body></html>');
  assert.strictEqual(labBuildProblem(dir), null);
  assert.doesNotThrow(() => assertShippableLabBuild(dir));
});

test('a development build never ships — server 1.1.15 / app 1.0.18 carried one, and its screens failed', () => {
  const dir = build('<html><body><app-root></app-root><script src="polyfills.js" type="module"></script><script src="main.js" type="module"></script></body></html>');
  assert.match(labBuildProblem(dir), /DEVELOPMENT build/);
  assert.throws(() => assertShippableLabBuild(dir), /ng build lab/);
});

test('no build, or a page that loads no main script, is refused too', () => {
  assert.match(labBuildProblem(build(null)), /No lab app build/);
  assert.match(labBuildProblem(build('<html></html>')), /no main script/);
});

test('the lab build in the workspace, when there is one, is a production build', { skip: !fs.existsSync(path.join(__dirname, '..', '..', 'dist', 'lab', 'browser', 'index.html')) && 'no dist/lab build here' }, () => {
  // Informational: fails while dist/lab holds a development build, which is
  // exactly when an installer must not be built from it.
  assert.strictEqual(labBuildProblem(path.join(__dirname, '..', '..', 'dist', 'lab', 'browser')), null);
});
