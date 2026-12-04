// @ts-check
'use strict';

/**
 * The desktop app's configuration: what this PC is in the laboratory, and how
 * the person at it likes the app.
 *
 * Three parts, kept apart on purpose:
 *
 *  - DEPLOYMENT — which edition this PC runs (the profile) and where the
 *    laboratory lives. It decides whose data the window shows, so it changes
 *    only through `ConfigStore.changeDeployment()`, which the main process
 *    calls after the person has confirmed in a native dialog. Nothing changes
 *    it on its own: a server that stops answering is shown as unreachable,
 *    never swapped for another one.
 *  - CONNECTOR — where the analysers' results go, and the connector's key. The
 *    key is a secret: the store keeps it encrypted on disk and never hands it
 *    to a window.
 *  - PREFERENCES — language, start with Windows, start hidden, and the printer
 *    each kind of job goes to (D31; '' = the print dialog). Saved freely.
 *
 * Everything here is pure: no file system, no Electron. `store.js` does the IO.
 */

const { noPrinters, printerProblems, PRINT_KINDS } = require('../printing');

// Not bumped for `preferences.printers`: a file without it reads as "no printer
// chosen", and an older version drops the field it does not know.
const SCHEMA_VERSION = 2;

/**
 * @typedef {'online' | 'standalone' | 'host' | 'client'} Profile
 *
 *   online      the laboratory's cloud address, over HTTPS
 *   standalone  this PC is the laboratory's server: the bundled build, talking
 *               to a server on 127.0.0.1
 *   host        this PC serves the laboratory to other PCs on the LAN
 *   client      this PC uses another PC's server over the LAN
 *
 * @typedef {{ url: string, fingerprint: string, deviceId: string, token: string, copy?: boolean }} HostPairing
 *   The laboratory server a CLIENT uses: its address, the SPKI fingerprint
 *   pinned at pairing, and this PC's device id and token. The token is a
 *   secret: stored encrypted, never shown to a window. With `copy` on an
 *   ONLINE PC: the PC of its branch holding the laboratory's copy (D37), shown
 *   instead of the cloud while the cloud cannot be reached.
 * @typedef {{ profile: Profile | null, cloudUrl: string, host: HostPairing }} Deployment
 * @typedef {{ serverUrl: string, key: string }} ConnectorSettings
 * @typedef {{ language: 'ar' | 'en', openAtLogin: boolean, startHidden: boolean, printers: import('../printing').Printers }} Preferences
 * @typedef {{ schemaVersion: number, deployment: Deployment, connector: ConnectorSettings, preferences: Preferences }} Config
 * @typedef {{ path: string, code: string }} Problem
 */

/** @type {readonly Profile[]} */
const PROFILES = ['online', 'standalone', 'host', 'client'];

/**
 * The profiles this version can run. The others are KNOWN, so a file written
 * by a later version is refused by name instead of being misread as something
 * this version does understand.
 */
const AVAILABLE_PROFILES = new Set(['online', 'standalone', 'host', 'client']);

/** @returns {Config} */
function defaults() {
  return {
    schemaVersion: SCHEMA_VERSION,
    deployment: { profile: null, cloudUrl: '', host: { url: '', fingerprint: '', deviceId: '', token: '' } },
    connector: { serverUrl: '', key: '' },
    preferences: { language: 'ar', openAtLogin: false, startHidden: false, printers: noPrinters() },
  };
}

/**
 * The file as it was written, brought to the current shape. The key stays in
 * whatever form it was stored in (`keyEncrypted` / `keyPlain`); revealing it
 * is the store's job.
 *
 * Version 1 was flat: `{ mode, appUrl, serverUrl, keyEncrypted | keyPlain,
 * language, openAtLogin, startHidden }`. Its `offline` mode is this version's
 * `standalone`, and an `online` mode with no address was a fresh install that
 * was never set up — not a choice to keep.
 *
 * @param {any} stored
 * @returns {{ schemaVersion: number, deployment: any, connector: any, preferences: any }}
 */
function migrate(stored) {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) throw new ConfigError([{ path: '', code: 'not-an-object' }]);
  const version = stored.schemaVersion ?? 1;
  if (version === SCHEMA_VERSION) return stored;
  if (version > SCHEMA_VERSION) throw new ConfigError([{ path: 'schemaVersion', code: 'newer-version' }]);
  if (version !== 1) throw new ConfigError([{ path: 'schemaVersion', code: 'unknown-version' }]);

  const appUrl = typeof stored.appUrl === 'string' ? stored.appUrl : '';
  const profile = stored.mode === 'offline' ? 'standalone' : appUrl ? 'online' : null;
  return {
    schemaVersion: SCHEMA_VERSION,
    deployment: { profile, cloudUrl: appUrl },
    connector: { serverUrl: stored.serverUrl ?? '', keyEncrypted: stored.keyEncrypted, keyPlain: stored.keyPlain },
    preferences: { language: stored.language, openAtLogin: stored.openAtLogin, startHidden: stored.startHidden },
  };
}

/**
 * The stored shape (already migrated) as a Config, with the key supplied by
 * the caller. Unknown fields are dropped and missing ones take their defaults;
 * WRONG ones are kept as they are, so `validate` can name them.
 *
 * @param {{ deployment?: any, connector?: any, preferences?: any }} stored
 * @param {string} key
 * @param {string} [hostToken] the device token, revealed by the store
 * @returns {Config}
 */
function fromStored(stored, key, hostToken = '') {
  const base = defaults();
  const deployment = stored.deployment ?? {};
  const connector = stored.connector ?? {};
  const preferences = stored.preferences ?? {};
  return {
    schemaVersion: SCHEMA_VERSION,
    deployment: {
      profile: deployment.profile ?? base.deployment.profile,
      cloudUrl: deployment.cloudUrl ?? base.deployment.cloudUrl,
      host: {
        url: deployment.host?.url ?? '',
        fingerprint: deployment.host?.fingerprint ?? '',
        deviceId: deployment.host?.deviceId ?? '',
        token: hostToken,
        ...(deployment.host?.copy === true ? { copy: true } : {}),
      },
    },
    connector: { serverUrl: connector.serverUrl ?? base.connector.serverUrl, key },
    preferences: {
      language: preferences.language ?? base.preferences.language,
      openAtLogin: preferences.openAtLogin ?? base.preferences.openAtLogin,
      startHidden: preferences.startHidden ?? base.preferences.startHidden,
      printers: storedPrinters(preferences.printers),
    },
  };
}

/**
 * The known kinds only, a missing one as '' — but a WRONG value kept, so
 * `validate` names it instead of it quietly becoming "ask".
 *
 * @param {unknown} stored
 * @returns {import('../printing').Printers}
 */
function storedPrinters(stored) {
  const printers = noPrinters();
  if (!stored || typeof stored !== 'object') return printers;
  for (const kind of PRINT_KINDS) {
    const value = /** @type {Record<string, unknown>} */ (stored)[kind];
    if (value !== undefined) printers[kind] = /** @type {string} */ (value);
  }
  return printers;
}

/**
 * Everything wrong with a configuration, as `{ path, code }` pairs; empty when
 * it is sound.
 *
 * `packaged` is the installed app. It must reach the cloud over HTTPS; a
 * developer's copy may use plain HTTP to reach a dev server. Loopback is
 * always allowed: it never leaves the PC.
 *
 * @param {Config} config
 * @param {{ packaged: boolean }} options
 * @returns {Problem[]}
 */
function validate(config, { packaged }) {
  /** @type {Problem[]} */
  const problems = [];
  const add = (/** @type {string} */ path, /** @type {string} */ code) => problems.push({ path, code });

  const { profile, cloudUrl } = config.deployment;
  if (profile !== null && !PROFILES.includes(profile)) add('deployment.profile', 'unknown-profile');
  else if (profile !== null && !AVAILABLE_PROFILES.has(profile)) add('deployment.profile', 'profile-unavailable');

  if (profile === 'online') {
    const problem = cloudUrl ? urlProblem(cloudUrl, { packaged, requireHttps: true }) : 'required';
    if (problem) add('deployment.cloudUrl', problem);
  } else if (cloudUrl) {
    // Kept for when the person switches back, but it must still be an address.
    const problem = urlProblem(cloudUrl, { packaged, requireHttps: false });
    if (problem) add('deployment.cloudUrl', problem);
  }

  if (profile === 'client' || (profile === 'online' && config.deployment.host.copy === true)) {
    // A laboratory server on the LAN — or, online, the branch's copy (D37): HTTPS always, its certificate pinned.
    const { url, fingerprint, deviceId, token } = config.deployment.host;
    const problem = url ? urlProblem(url, { packaged: true, requireHttps: true }) : 'required';
    if (problem) add('deployment.host.url', problem);
    else if (new URL(url).protocol !== 'https:') add('deployment.host.url', 'https-required');
    if (!/^[A-Za-z0-9+/]{43}=$/.test(fingerprint)) add('deployment.host.fingerprint', 'not-paired');
    if (!/^[0-9a-f]{24}$/.test(deviceId) || !token) add('deployment.host.deviceId', 'not-paired');
  }

  const { serverUrl, key } = config.connector;
  if (serverUrl) {
    const problem = urlProblem(serverUrl, { packaged, requireHttps: true });
    if (problem) add('connector.serverUrl', problem);
  }
  if (typeof key !== 'string') add('connector.key', 'invalid');

  const { language, openAtLogin, startHidden } = config.preferences;
  if (language !== 'ar' && language !== 'en') add('preferences.language', 'invalid');
  if (typeof openAtLogin !== 'boolean') add('preferences.openAtLogin', 'invalid');
  if (typeof startHidden !== 'boolean') add('preferences.startHidden', 'invalid');
  for (const problem of printerProblems(config.preferences.printers)) add(problem.path, problem.code);

  return problems;
}

/**
 * Why an address cannot be used, or '' when it can.
 *
 * Only http and https; never with a user name or password in it (they would be
 * sent to the server in the clear and land in its logs). HTTPS is required for
 * anything that leaves the PC once the app is installed.
 *
 * @param {string} text
 * @param {{ packaged: boolean, requireHttps: boolean }} options
 */
function urlProblem(text, { packaged, requireHttps }) {
  /** @type {URL} */
  let url;
  try {
    url = new URL(text);
  } catch {
    return 'invalid-url';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'unsupported-scheme';
  if (url.username || url.password) return 'credentials-in-url';
  if (url.protocol === 'http:' && requireHttps && packaged && !isLoopback(url.hostname)) return 'https-required';
  return '';
}

/** @param {string} hostname */
function isLoopback(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

/**
 * What a person typed, as an address: trimmed, no trailing slash, and HTTPS
 * when no scheme was typed (`lab.example.com` means the secure site, not the
 * plain one). Returns the text unchanged when it cannot be read as an address,
 * so `validate` can say so rather than the field silently going blank.
 *
 * @param {unknown} value
 */
function normalizeUrl(value) {
  const text = String(value ?? '').trim().replace(/\/+$/, '');
  if (!text) return '';
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`).toString().replace(/\/+$/, '');
  } catch {
    return text;
  }
}

/**
 * The API a lab address talks to — the same rule the lab app itself follows:
 * over HTTPS the API is the `/api` path of the same host; over plain HTTP it
 * is port 5000 of the same host.
 *
 * @param {string} appUrl
 */
function apiFromAppUrl(appUrl) {
  try {
    const url = new URL(appUrl);
    return url.protocol === 'https:' ? `https://${url.hostname}/api` : `http://${url.hostname}:5000`;
  } catch {
    return '';
  }
}

/** The API of the server installed on this PC (standalone). */
const LOCAL_API = 'http://127.0.0.1:5000';

/**
 * The configuration as it may be logged or shown: the key reduced to its last
 * four characters. Addresses are not secret and stay.
 *
 * @param {Config} config
 */
function redact(config) {
  const { key, ...connector } = config.connector;
  const { token, ...host } = config.deployment.host;
  return {
    ...config,
    deployment: { ...config.deployment, host: { ...host, paired: !!token } },
    connector: { ...connector, hasKey: !!key, keyHint: key ? key.slice(-4) : '' },
  };
}

class ConfigError extends Error {
  /** @param {Problem[]} problems */
  constructor(problems) {
    super(problems.map((p) => `${p.path || '(root)'}: ${p.code}`).join('; '));
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

module.exports = {
  SCHEMA_VERSION,
  PROFILES,
  AVAILABLE_PROFILES,
  LOCAL_API,
  ConfigError,
  defaults,
  migrate,
  fromStored,
  validate,
  urlProblem,
  isLoopback,
  normalizeUrl,
  apiFromAppUrl,
  redact,
};
