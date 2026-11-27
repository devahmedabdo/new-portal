// @ts-check
'use strict';

const path = require('node:path');

/**
 * How long a browser may keep a file of the lab build, as this PC serves it:
 * the app on 127.0.0.1 (src/main/offline-server.js) and a LAN host's gateway
 * (server/gateway.js) alike.
 *
 * Only a file whose NAME changes with its content may be kept for ever —
 * Angular's own output: `main-HASH.js`, `chunk-HASH.js`, `styles-HASH.css`,
 * `media/…-HASH.woff2`. Every other file keeps its name from one build to the
 * next — the translations (`i18n/ar.json`), the icon sprite, the pictures — so
 * it is asked for again each time (`no-cache`) and answered "not modified"
 * while it is the same file.
 *
 * It was all `immutable` once, for a year. A laboratory whose server had been
 * updated twice still showed 1.0.0's translations, and every key added since as
 * its raw name (`lis.thisPc.tabs.updates`): the browser never asked again.
 */

/** Angular's content hash: eight capitals and digits before the extension. */
const HASHED = /-[A-Z0-9]{8}\.[a-z0-9]+$/;

/** @param {string} file */
const isHashed = (file) => HASHED.test(path.basename(file));

/**
 * Changes whenever the file does — a rollback to an OLDER file included, which a
 * date compared with "modified since" would miss.
 *
 * @param {{ size: number, mtimeMs: number }} stat
 */
const etagOf = (stat) => `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

/**
 * The caching headers for one file, and whether the browser's copy is still it
 * (then answer 304 with these headers and no body). `index.html` is never
 * answered from a copy: its policy header is worked out per answer.
 *
 * @param {string} file
 * @param {{ size: number, mtimeMs: number }} stat
 * @param {{ index?: boolean, ifNoneMatch?: string | string[] }} [request]
 * @returns {{ headers: Record<string, string>, notModified: boolean }}
 */
function cacheFor(file, stat, { index = false, ifNoneMatch } = {}) {
  if (index) return { headers: { 'Cache-Control': 'no-cache' }, notModified: false };
  if (isHashed(file)) return { headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, notModified: false };
  const etag = etagOf(stat);
  const asked = String(Array.isArray(ifNoneMatch) ? ifNoneMatch.join(',') : (ifNoneMatch ?? ''))
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''));
  return { headers: { 'Cache-Control': 'no-cache', ETag: etag }, notModified: asked.includes(etag) };
}

module.exports = { cacheFor, isHashed, etagOf };
