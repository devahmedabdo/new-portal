// The lab page's bridge (PAGE_BRIDGE in LabScreen.kt) in a minimal page: how timers
// behave around a print — held while Android's dialog is open, run once it closes, as
// a browser's blocking print() would. Without the hold, the print service's 60-second
// safety net took the job away while the user was still choosing a printer.
//   node android/tools/page-bridge.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const kt = readFileSync(process.argv[2] || new URL('../app/src/main/java/dev/spacea/lab/LabScreen.kt', import.meta.url), 'utf8');
const script = kt.slice(kt.indexOf('PAGE_BRIDGE = """') + 'PAGE_BRIDGE = """'.length, kt.indexOf('""".trimIndent()'));

const posted = [];
const win = new EventTarget();
win.setTimeout = setTimeout;
win.clearTimeout = clearTimeout;
win.SpaceLabAndroid = { postMessage: (text) => posted.push(JSON.parse(text)) };
class HTMLAnchorElement { click() {} }
const document = { title: 'Report', addEventListener() {} };
// The page's globals are the fake window's; `window.x` and bare `x` are the same.
const run = new Function('window', 'document', 'HTMLAnchorElement', 'URL', 'Blob', 'FileReader', 'Map', 'Array', 'Event', `with (window) { ${script} }`);
run(win, document, HTMLAnchorElement, URL, Blob, class {}, Map, Array, Event);
const page = win;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. Outside a print, timers run as ever, with their arguments, and clear as ever.
let plain = null;
page.setTimeout((a, b) => { plain = a + b; }, 5, 2, 3);
const cleared = page.setTimeout(() => { plain = 'cleared ran'; }, 5);
page.clearTimeout(cleared);
await wait(30);
assert.equal(plain, 5, 'a timer outside a print runs with its arguments');

// 2. The print service: afterprint listener + 60 s safety net (50 ms here), then print().
const log = [];
let done = false;
const onAfter = (why) => () => { if (done) return; done = true; log.push(`cleanup by ${why}`); page.clearTimeout(fallback); };
const afterListener = onAfter('afterprint');
page.addEventListener('afterprint', afterListener);
const fallback = page.setTimeout(onAfter('fallback'), 50);
const other = [];
page.setTimeout(() => other.push('other timer'), 60);
page.print();
assert.deepEqual(posted.at(-1), { type: 'print', title: 'Report' }, 'print() asks Android');

await wait(150);
assert.deepEqual(log, [], 'nothing cleans up while the dialog is open');
assert.deepEqual(other, [], 'a timer due during the dialog is held');

// 3. The dialog closes: the app calls __spaceLabPrinted (as afterPrint() in Kotlin does).
page.__spaceLabPrinted();
assert.deepEqual(log, ['cleanup by afterprint'], 'afterprint cleans up, the held safety net does not run');
assert.deepEqual(other, ['other timer'], 'the held timer runs once the dialog has closed');

// 4. Afterwards timers are plain again.
let later = false;
page.setTimeout(() => { later = true; }, 5);
await wait(30);
assert.equal(later, true, 'timers after the print run normally');

// 5. A held timer that throws does not stop the others.
page.print();
page.setTimeout(() => { throw new Error('boom'); }, 1);
const after = [];
page.setTimeout(() => after.push('second'), 2);
await wait(30);
process.once('uncaughtException', (error) => after.push(`rethrown: ${error.message}`));
page.__spaceLabPrinted();
await wait(20);
assert.deepEqual(after, ['second', 'rethrown: boom'], 'a throwing held timer is rethrown on its own, the next still runs');

console.log('page bridge: all 5 checks pass');
