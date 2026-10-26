// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { protocol } = require('electron');

const { contentSecurityPolicy } = require('../shared/lab-csp');
const { APP_ORIGIN, appOriginOf } = require('./security/url-policy');

/**
 * The app's own pages are served from `space-lab://app/` rather than from
 * `file://` — and since D22 they are the lab app itself: the build bundled
 * WITH this app, whose `/setup` the settings window shows. One interface for
 * the whole desktop app, in the lab app's own components.
 *
 * The installed app turns off the fuse that gives `file://` pages more than a
 * browser would (`grantFileProtocolExtraPrivileges`), and with it off Chromium
 * cannot read a page out of `app.asar` at all. A scheme of our own is what
 * Electron recommends instead: it reads only from the bundled build, gives the
 * page a real origin of its own — secure, and different from every
 * laboratory's — and, unlike a port on 127.0.0.1, it cannot be taken first by
 * another program: the settings window's bridge installs the server, and the
 * page holding it must be this app's own.
 *
 * Every page carries the lab app's Content-Security-Policy with NO API at all:
 * the page connects to itself only, and to the shell through its bridge.
 */

const SCHEME = 'space-lab';
const HOST = 'app';

/** Must run before the app is ready. */
function registerAppScheme() {
  // `supportFetchAPI`: the lab app reads its translations, icons and version over fetch.
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

/**
 * Answers `space-lab://app/<path>` from the bundled lab build, and nothing
 * outside it: a file that is there; for the app's own routes (no extension),
 * index.html; anything else, 404.
 *
 * @param {() => string | null} rootOf the bundled build's folder, or null when this copy has none
 * @param {Record<string, string>} types content types by extension
 */
function serveAppPages(rootOf, types) {
  /** The policy names the inline handlers' hashes, so it follows index.html. */
  let stamp = '';
  let policy = '';
  const policyFor = (/** @type {string} */ index) => {
    const stat = fs.statSync(index);
    const key = `${index}:${stat.mtimeMs}:${stat.size}`;
    if (key !== stamp) {
      policy = contentSecurityPolicy({ html: fs.readFileSync(index, 'utf8'), apiOrigin: null });
      stamp = key;
    }
    return policy;
  };

  protocol.handle(SCHEME, async (request) => {
    const root = rootOf();
    const url = new URL(request.url);
    if (appOriginOf(request.url) !== APP_ORIGIN || !root) return new Response('', { status: 404 });
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return new Response('', { status: 400 });
    }
    const base = path.normalize(root + path.sep);
    const index = path.join(root, 'index.html');
    const file = path.normalize(path.join(root, pathname));
    let target = null;
    // Nothing outside the build, whatever the path says.
    if (file.startsWith(base)) {
      try {
        if ((await fs.promises.stat(file)).isFile()) target = file;
      } catch {
        // not there
      }
    }
    if (!target && !path.extname(pathname)) target = index; // one of the app's own routes
    if (!target) return new Response('', { status: 404 });
    try {
      const body = await fs.promises.readFile(target);
      return new Response(body, {
        headers: {
          'content-type': types[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
          'content-security-policy': policyFor(index),
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
        },
      });
    } catch {
      return new Response('', { status: 404 });
    }
  });
}

/** @param {string} route a route of the bundled lab app (`setup`) */
const appPageUrl = (route) => `${APP_ORIGIN}/${route}`;

module.exports = { registerAppScheme, serveAppPages, appPageUrl, APP_ORIGIN, SCHEME };
