// @ts-check
'use strict';

/**
 * Where a page in this app may go. Pure, so every rule can be tested without
 * a window.
 *
 * Origins are compared exactly, as parsed by the URL standard — never as text
 * prefixes. `https://lab.example.com.evil.net` and `http://127.0.0.1:43100`
 * both START WITH a laboratory's origin, and neither is it.
 */

/** @param {string} url @returns {string | null} the origin of an http(s) address, else null */
function originOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

/**
 * Whether `target` is a page of the origin the window belongs to: the
 * laboratory's (http/https), or — for the settings window — the app's own
 * pages (`space-lab://app`, D22). A window of one is never on the other.
 * @param {string} target
 * @param {string | null} appOrigin
 */
function isAppUrl(target, appOrigin) {
  return !!appOrigin && (originOf(target) ?? appOriginOf(target)) === appOrigin;
}

/**
 * Whether a window the page opens may open inside the app: its own pages, a
 * blob it made (a PDF, an export), or a blank page it writes into. A blob
 * carries the origin of the page that made it, so another site's blob is not
 * the laboratory's either.
 *
 * @param {string} target
 * @param {string | null} appOrigin
 */
function mayOpenInApp(target, appOrigin) {
  if (target === 'about:blank') return true;
  if (target.startsWith('blob:')) return isAppUrl(target.slice('blob:'.length), appOrigin);
  return isAppUrl(target, appOrigin);
}

/** What may be handed to the system — the browser, the mail program, the dialer. */
const EXTERNAL_SCHEMES = new Set(['https:', 'http:', 'mailto:', 'tel:']);

/**
 * Whether `target` may be given to `shell.openExternal`. Anything else —
 * `file:`, `smb:`, `ms-…:` and the other handlers Windows registers — can
 * start a program, so it goes nowhere.
 *
 * @param {string} target
 */
function mayOpenExternally(target) {
  try {
    const parsed = new URL(target);
    return EXTERNAL_SCHEMES.has(parsed.protocol) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** The app's own pages: the lab build bundled with it, on its own scheme (app-protocol.js, D22). */
const APP_ORIGIN = 'space-lab://app';

/**
 * `space-lab://app` for any of the app's own pages, null for anything else.
 * `URL.origin` is "null" for a scheme the URL standard does not know, so the
 * scheme and host are compared themselves — exactly, like every origin here.
 *
 * @param {string} url
 * @returns {string | null}
 */
function appOriginOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'space-lab:' && parsed.host === 'app' ? APP_ORIGIN : null;
  } catch {
    return null;
  }
}

module.exports = { originOf, isAppUrl, mayOpenInApp, mayOpenExternally, appOriginOf, APP_ORIGIN };
