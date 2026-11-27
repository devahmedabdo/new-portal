'use strict';

/**
 * The installed app packs `src/**` and only the `server/` files `build.files`
 * names (package.json). A `require` of a server file left off that list works
 * in every test and in `npm start`, and fails only in the installed app — at
 * start, `Cannot find module`, before a window opens. It happened on
 * 2026-11-23: main.js took `canApply` from server/versions.js, and 1.0.10 was
 * built without it. This follows every server file the app's code loads, and
 * what those load in turn, and holds each to the list.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const packed = new Set(require('../package.json').build.files);

/** Every `.js` under a folder. */
function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

/** The server files a file requires, as `server/<name>.js`. */
function serverRequires(file) {
  const text = fs.readFileSync(file, 'utf8');
  const out = [];
  for (const m of text.matchAll(/require\(\s*['"]((?:\.\.?\/)+[^'"]+)['"]\s*\)/g)) {
    const target = path.resolve(path.dirname(file), m[1]);
    const relative = path.relative(ROOT, target).split(path.sep).join('/');
    if (relative.startsWith('server/')) out.push(relative.endsWith('.js') ? relative : `${relative}.js`);
  }
  return out;
}

test('every server file the installed app loads is packed with it', () => {
  const needed = new Set();
  const queue = sources(path.join(ROOT, 'src')).flatMap(serverRequires);
  while (queue.length) {
    const name = queue.shift();
    if (needed.has(name)) continue;
    needed.add(name);
    queue.push(...serverRequires(path.join(ROOT, name)));
  }
  assert.ok(needed.size > 0, 'the app loads some server files');
  const missing = [...needed].filter((name) => !packed.has(name)).sort();
  assert.deepEqual(missing, [], `add to build.files in package.json: ${missing.join(', ')}`);
});
