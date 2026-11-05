// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const v8 = require('node:v8');
const vm = require('node:vm');

/**
 * Runs the server's compiled code — and stays plain JavaScript itself, since it
 * is what runs it. Nothing here is compiled (tools/bytecode.js leaves it out).
 *
 * In a bundle, every module of ours is `x.jsc` — V8 bytecode, made by the
 * bundle's own node.exe — beside a two-line `x.js`:
 *
 *   'use strict';
 *   require('../../server/bytecode-runtime.js').run(module, require, __filename, __dirname);
 *
 * `run` executes the bytecode AS that module: its `module`, `require`,
 * `__filename` and `__dirname`. So `require.main === module`, a path built from
 * `__dirname` and every `require('./x')` behave exactly as they did in plain
 * JavaScript, and nothing that starts the server needs to know.
 *
 * The first module a process (or a worker thread) runs installs the load guard
 * of integrity.js before anything else of ours runs: from then on, no file is
 * loaded that the bundle's signed manifest does not list with that content.
 *
 * The header of a V8 code cache, as bytenode reads it (MIT, github.com/bytenode/bytenode):
 * bytes 8–12 hold the length of the source it was made from — V8 accepts the
 * cache only beside a source of that length, so a placeholder of blanks stands
 * in — and bytes 12–16 a hash of V8's flags, copied from this process so the
 * flags set below do not make V8 refuse every file.
 */

// The same as when the files were compiled. Every function compiled up front —
// one left to compile later would be compiled from the placeholder — and none
// of it ever thrown away: V8 drops the bytecode of a function unused for a while
// and recompiles it when called again, which here would mean from the
// placeholder too. Without the second flag a server would fail after hours.
v8.setFlagsFromString('--no-lazy');
v8.setFlagsFromString('--no-flush-bytecode');

const FLAGS_HASH = new vm.Script('"flags"').createCachedData().subarray(12, 16);
const ROOT = path.join(__dirname, '..');
const GUARD = path.join(__dirname, 'integrity.js');

/** @type {{ check(file: string, content?: Buffer): void } | null} */
let guard = null;
let guarding = false;
/** The compiled files run before the guard was there: it checks them once it is. */
const early = /** @type {string[]} */ ([]);

const BLANK = '​';

/**
 * The stand-in for a module's source: a string literal of the source's length,
 * blank but for `class ` where the build found it (tools/bytecode.js
 * classOffsets) — so that a class's text, which V8 cuts out of this, still
 * starts with `class` for the libraries that look.
 * @param {number} length @param {number[]} classes ascending
 */
function placeholder(length, classes) {
  if (length < 2) return '';
  let text = '"';
  for (const at of classes) {
    if (at < text.length || at + 6 > length - 1) continue;
    text += BLANK.repeat(at - text.length) + 'class ';
  }
  return `${text}${BLANK.repeat(length - 1 - text.length)}"`;
}

/** @param {Buffer} buffer @param {string} file @param {number[]} [classes] */
function script(buffer, file, classes = []) {
  if (buffer.length < 16) throw new Error(`${file} is not compiled code.`);
  FLAGS_HASH.copy(buffer, 12);
  const made = new vm.Script(placeholder(buffer.readUInt32LE(8), classes), { cachedData: buffer, filename: file });
  if (made.cachedDataRejected) throw new Error(`${file} was compiled for another Node.js; ${process.version} cannot run it.`);
  return made;
}

/** @param {string} file @param {number[]} classes */
function compiled(file, classes) {
  const buffer = fs.readFileSync(file);
  if (guard) guard.check(file, buffer);
  else early.push(file);
  return script(buffer, file, classes);
}

/** Whether this Node accepts a compiled file: makes the script, does not run it. The build proves every file with it. */
const load = (/** @type {string} */ file) => void script(fs.readFileSync(file), file);

/** @param {any} integrity */
function startGuard(integrity) {
  guard = integrity.installLoadGuard(ROOT);
  if (guard) for (const file of early.splice(0)) guard.check(file);
}

/**
 * @param {NodeJS.Module} module
 * @param {NodeJS.Require} require
 * @param {string} filename
 * @param {string} dirname
 * @param {number[]} [classes] where `class ` stands in its source (the stub carries them)
 */
function run(module, require, filename, dirname, classes = []) {
  const isGuard = path.resolve(filename) === GUARD;
  if (!guarding && !isGuard) {
    guarding = true;
    // Through its own stub, like any module of ours; it runs before the guard
    // exists and is checked by the guard itself as soon as it does.
    startGuard(require(GUARD));
  }
  const wrapper = compiled(`${filename.slice(0, -'.js'.length)}.jsc`, classes).runInThisContext({ displayErrors: true });
  wrapper.call(module.exports, module.exports, require, module, filename, dirname);
  if (isGuard && !guarding) {
    guarding = true;
    startGuard(module.exports);
  }
}

module.exports = { run, load };
