/**
 * A static server for a built app, so a service worker can actually run.
 *
 *   node tools/preview-server.mjs dist/convoys/browser 4302
 *
 * `ng serve` cannot host a PWA: the dev-server configuration does not emit
 * `ngsw-worker.js` at all, and `provideServiceWorker` is registered with
 * `enabled: !isDevMode()` — deliberately, because a service worker in front of
 * a dev server serves yesterday's bundle back at you. Testing the offline
 * behaviour therefore needs a real build served over http, which is what this
 * is: no dependencies, correct content types, and the two cache rules a
 * service worker needs to be able to update itself.
 */
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist/convoys/browser');
const port = Number(process.argv[3] ?? 4302);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * The worker script and its manifest must never be served from the HTTP cache:
 * the browser compares them byte-for-byte to decide whether an update exists,
 * and a cached copy is how an app gets stuck on an old build forever.
 */
const NEVER_CACHE = new Set(['/ngsw-worker.js', '/ngsw.json', '/safety-worker.js', '/index.html']);

function fileFor(pathname) {
  // Contain the path inside the root: `..` in a URL must not escape it.
  const wanted = normalize(join(root, decodeURIComponent(pathname)));
  if (wanted !== root && !wanted.startsWith(root + sep)) return null;

  try {
    const stat = statSync(wanted);
    if (stat.isFile()) return wanted;
    if (stat.isDirectory()) {
      const index = join(wanted, 'index.html');
      return statSync(index).isFile() ? index : null;
    }
  } catch {
    return null;
  }
  return null;
}

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', `http://localhost:${port}`);

  // Anything that is not a real file is the SPA falling through to a route.
  const file = fileFor(pathname) ?? fileFor('/index.html');
  if (!file) {
    response.writeHead(404, { 'Content-Type': 'text/plain' });
    response.end('not found');
    return;
  }

  const headers = {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': NEVER_CACHE.has(pathname) ? 'no-cache' : 'public, max-age=0',
  };

  response.writeHead(200, headers);
  createReadStream(file).pipe(response);
});

/**
 * A port clash is the one failure that actually happens here, and the default
 * is an unhandled 'error' event with a stack trace pointing into node:net.
 *
 * The port is NOT retried on a different one: a service worker, its caches and
 * `localStorage` all belong to an origin, and quietly moving to :4303 would
 * hand back an app with none of the data or caching state the previous port
 * had — which is worse than not starting.
 */
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use.`);
    console.error('');
    console.error('Something else is serving there — most likely `ng serve convoys`,');
    console.error('or an earlier preview that is still running. Stop it:');
    console.error('');
    console.error(`  powershell -c "Stop-Process -Id (Get-NetTCPConnection -LocalPort ${port} -State Listen).OwningProcess -Force"`);
    console.error('');
    console.error('Serving on another port would change the origin, and with it the');
    console.error("worker's caches and everything stored on the device, so it is not");
    console.error('done automatically. To choose one deliberately:');
    console.error('');
    console.error(`  node tools/preview-server.mjs ${process.argv[2] ?? 'dist/convoys/browser'} 4303`);
    process.exit(1);
  }
  throw error;
});

server.listen(port, () => {
  console.log(`serving ${root}`);
  console.log(`  http://localhost:${port}`);
  console.log('');
  console.log('A service worker only runs in a secure context, which localhost is.');
  console.log('Opening this over the LAN (http://192.168.x.x) will NOT register one.');
});
