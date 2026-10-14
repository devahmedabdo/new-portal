// @ts-check
'use strict';

const { createHash } = require('node:crypto');

/**
 * The Content-Security-Policy the lab app is served with — by the desktop app
 * on 127.0.0.1 (standalone) and by the laboratory server's gateway (LAN
 * clients). One builder, so the two can never drift apart.
 */

/**
 * The hashes CSP needs for what the build writes INLINE into index.html: event
 * handler attributes (`onload="this.media='all'"`, from critical-CSS
 * inlining) and any `<script>` without a `src`. Worked out from the file being
 * served, so a rebuild that changes them cannot break the policy unnoticed.
 *
 * @param {string} html
 */
function inlineHashes(html) {
  const sha = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
  const handlers = [...html.matchAll(/\son[a-z]+="([^"]*)"/gi)].map((m) => sha(m[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')));
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => sha(m[1]));
  return { handlers: [...new Set(handlers)], scripts: [...new Set(scripts)] };
}

/**
 * The policy for the lab app. `apiOrigin` is where its API is when that is
 * another origin (standalone: http://127.0.0.1:5000); null when the API is
 * served from the same origin (the gateway's /api), which 'self' covers —
 * WebSocket included.
 *
 * @param {{ html: string, apiOrigin: string | null }} options
 */
function contentSecurityPolicy({ html, apiOrigin }) {
  const { handlers, scripts } = inlineHashes(html);
  const api = apiOrigin ? new URL(apiOrigin) : null;
  const elsewhere = api ? ` ${api.origin} ${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}` : '';
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scripts, ...(handlers.length ? ["'unsafe-hashes'", ...handlers] : [])].join(' '),
    // Angular puts each component's styles in a <style>, and the print service
    // writes the page size into one; a nonce would need the server to rewrite
    // every response. Styles cannot run code.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self'${elsewhere}`,
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

module.exports = { contentSecurityPolicy, inlineHashes };
