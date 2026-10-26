// @ts-check
'use strict';

const { appOriginOf, isAppUrl, mayOpenExternally, mayOpenInApp, originOf } = require('./url-policy');

/**
 * The rules every window of this app lives by. The lab window runs a remote
 * page (the cloud) or a local build, with no Node and one narrow bridge that
 * answers only the laboratory's own origin (D21) — these rules are what keeps
 * it from wandering, opening programs, or asking for hardware.
 */

/**
 * The web preferences of every window, the lab's and any it opens. DevTools
 * are a developer's tool; the installed app has none.
 *
 * @param {{ packaged: boolean, preload?: string }} options
 * @returns {Electron.WebPreferences}
 */
function webPreferences({ packaged, preload }) {
  return {
    ...(preload ? { preload } : {}),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    webviewTag: false,
    spellcheck: false,
    devTools: !packaged,
  };
}

/**
 * What a page may ask the browser for. Writing to the clipboard (copying a
 * connector key) and going full screen — nothing else: no camera, microphone,
 * location, notifications, or USB/serial/HID device. Analysers are reached by
 * the connector in the main process, never by a page.
 */
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);

/**
 * @param {Electron.Session} session
 * @param {(origin: string | null) => boolean} isTrustedOrigin whether a page of this origin is the laboratory's
 */
function hardenSession(session, isTrustedOrigin) {
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const origin = originOf(details.requestingUrl || contents.getURL());
    callback(ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(origin));
  });
  session.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(originOf(requestingOrigin));
  });
  session.setDevicePermissionHandler(() => false);
}

/**
 * Keeps a window on the laboratory's own origin.
 *
 *  - A navigation anywhere else is stopped. A link to the web, mail or phone
 *    goes to the system's program for it instead; anything else goes nowhere.
 *  - A redirect off the origin is stopped too, and reported: a laboratory
 *    address that redirects elsewhere is a configuration to fix, not a site to
 *    follow.
 *  - A window the page opens opens in the app only when it is the
 *    laboratory's own (a page, a blob, a blank page) — with these same rules.
 *  - No `<webview>`, ever.
 *
 * @param {Electron.WebContents} contents
 * @param {{
 *   appOrigin: () => string | null,
 *   openExternal: (url: string) => unknown,
 *   packaged: boolean,
 *   onBlockedRedirect?: (url: string) => void,
 * }} options
 */
function guardContents(contents, options) {
  const { appOrigin, openExternal, packaged, onBlockedRedirect } = options;
  const sendOut = (/** @type {string} */ url) => {
    if (mayOpenExternally(url)) void openExternal(url);
  };

  contents.on('will-frame-navigate', (details) => {
    if (isAppUrl(details.url, appOrigin())) return;
    details.preventDefault();
    if (details.isMainFrame) sendOut(details.url);
  });

  contents.on('will-redirect', (details) => {
    if (isAppUrl(details.url, appOrigin())) return;
    details.preventDefault();
    if (details.isMainFrame) onBlockedRedirect?.(details.url);
  });

  contents.setWindowOpenHandler(({ url }) => {
    if (mayOpenInApp(url, appOrigin())) {
      return { action: 'allow', overrideBrowserWindowOptions: { webPreferences: webPreferences({ packaged }) } };
    }
    sendOut(url);
    return { action: 'deny' };
  });

  contents.on('did-create-window', (child) => guardContents(child.webContents, options));
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

/**
 * Whether an IPC message came from the settings page itself: the main frame
 * of the settings window, showing one of the app's OWN pages — the lab build
 * bundled with it, on `space-lab://app` (D22). Its origin, not one address:
 * the page is the lab app, and its router changes the path. The bridge is only
 * ever loaded there — this makes sure that stays true even if something else
 * got a page into that window, or the preload into another one.
 *
 * @param {Pick<Electron.IpcMainInvokeEvent, 'sender' | 'senderFrame'>} event
 * @param {Pick<Electron.BrowserWindow, 'isDestroyed' | 'webContents'> | null} window the settings window
 * @param {string} pageOrigin the app's own pages' origin (`space-lab://app`)
 */
function isFromPage(event, window, pageOrigin) {
  if (!window || window.isDestroyed()) return false;
  const frame = event.senderFrame;
  return !!frame && event.sender === window.webContents && frame === window.webContents.mainFrame && appOriginOf(frame.url) === pageOrigin;
}

/**
 * Whether an IPC message came from the laboratory's own page (D21): the main
 * frame of the lab window, at exactly the laboratory's origin as it is now.
 * A frame inside the page, a window the page opened, the shell's own
 * "cannot reach" page, and any other origin — a look-alike included — get
 * nothing, whatever the preload put into them.
 *
 * @param {Pick<Electron.IpcMainInvokeEvent, 'sender' | 'senderFrame'>} event
 * @param {Pick<Electron.BrowserWindow, 'isDestroyed' | 'webContents'> | null} window the lab window
 * @param {string | null} origin the laboratory's origin (`appOrigin()`)
 */
function isFromLab(event, window, origin) {
  if (!window || window.isDestroyed() || !origin) return false;
  const frame = event.senderFrame;
  return !!frame && event.sender === window.webContents && frame === window.webContents.mainFrame && originOf(frame.url) === origin;
}

module.exports = { ALLOWED_PERMISSIONS, webPreferences, hardenSession, guardContents, isFromPage, isFromLab };
