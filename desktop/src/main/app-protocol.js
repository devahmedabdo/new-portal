// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { protocol } = require('electron');

/**
 * The app's own pages (the settings window) are served from `space-lab://app/`
 * rather than from `file://`.
 *
 * The installed app turns off the fuse that gives `file://` pages more than a
 * browser would (`grantFileProtocolExtraPrivileges`), and with it off Chromium
 * cannot read a page out of `app.asar` at all. A scheme of our own is what
 * Electron recommends instead: it reads only from the renderer folder, gives
 * the page a real origin of its own — secure, and different from every
 * laboratory's — and makes `file://` irrelevant to the app.
 */

const SCHEME = 'space-lab';
const HOST = 'app';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/** Must run before the app is ready. */
function registerAppScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);
}

/**
 * Answers `space-lab://app/<file>` from `root`, and nothing outside it.
 * @param {string} root
 */
function serveAppPages(root) {
  const base = path.normalize(root + path.sep);
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
    if (url.host !== HOST || !file.startsWith(base)) return new Response('', { status: 404 });
    try {
      const body = await fs.promises.readFile(file);
      return new Response(body, {
        headers: { 'content-type': TYPES[/** @type {keyof typeof TYPES} */ (path.extname(file).toLowerCase())] ?? 'application/octet-stream' },
      });
    } catch {
      return new Response('', { status: 404 });
    }
  });
}

/** @param {string} name a file in the renderer folder */
const appPageUrl = (name) => `${SCHEME}://${HOST}/${name}`;

module.exports = { registerAppScheme, serveAppPages, appPageUrl, SCHEME };
