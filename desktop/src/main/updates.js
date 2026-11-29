// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

/**
 * Updating the desktop app itself (D27): look for a newer release on the
 * platform, download its installer, and run it.
 *
 * What makes this safe without Authenticode (Q7) is that NOTHING the platform
 * says is believed until it verifies. The platform serves `latest.json` — the
 * release's version, installer name, size and SHA-256 — with an Ed25519
 * signature made by a release key whose public half is built into this app
 * (`server/update-keys.js`, the keys that already sign server bundles). The
 * private half never sits on the platform, so whoever controls the platform
 * can stop updates, but cannot hand a laboratory PC a program of their own:
 *
 *   - a manifest that does not verify is "no update", with the reason;
 *   - an installer is run only when its size and SHA-256 are the signed ones,
 *     measured again right before it runs;
 *   - only a NEWER version is offered: an old, genuinely signed release
 *     replayed by the platform is not an update.
 *
 * `product` keeps the two signed kinds apart: a server bundle's manifest
 * (`space-lab-server`) is never a desktop release, nor the other way round.
 *
 * Pure apart from what is passed in (`fetchImpl`, the folder), so every path
 * is tested (test/updates.test.js).
 */

const PRODUCT = 'space-lab-desktop';

/**
 * `light` is set on the UPDATE channel only: the installer carries a light
 * laboratory server — the files changed since `serverBase` — so it updates a PC
 * whose server is that base, and installs none (see `chooseRelease`).
 *
 * @typedef {{ product: string, version: string, publishedAt: string, kid: string, file: string, size: number, sha256: string, notes: { ar: string, en: string }, light?: { serverVersion: string, serverBase: string } }} Release
 */
/** @typedef {'latest' | 'update'} Channel */
/** @typedef {(url: string, init?: RequestInit) => Promise<Response>} Fetch */

const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]{1,40})?$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.exe$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** No installer of ours comes near this; a manifest that says otherwise is not believed. */
const MAX_SIZE = 2 * 1024 ** 3;

/**
 * Orders two versions (1.2.3, 1.2.3-beta.1): negative when `a` is older. A
 * pre-release comes before its release; pre-release parts compare as numbers
 * when both are numbers, else as text — enough of semver for our releases.
 *
 * @param {string} a
 * @param {string} b
 */
function compareVersions(a, b) {
  const split = (/** @type {string} */ v) => {
    const [core, pre = ''] = v.split(/-(.*)/s);
    return { core: core.split('.').map(Number), pre: pre ? pre.split('.') : [] };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < 3; i++) if ((x.core[i] ?? 0) !== (y.core[i] ?? 0)) return (x.core[i] ?? 0) - (y.core[i] ?? 0);
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) - (y.pre.length ? -1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const bothNumbers = /^\d+$/.test(p) && /^\d+$/.test(q);
    return bothNumbers ? Number(p) - Number(q) : p < q ? -1 : 1;
  }
  return 0;
}

/**
 * The release a manifest describes — only if it is signed by a key this app
 * trusts, exactly as it is, and says what a release must say.
 *
 * reasons: no-release · malformed · wrong-product · bad-version · bad-file ·
 * bad-size · bad-hash · unsigned · unknown-key · bad-signature
 *
 * @param {string | null} text the manifest's exact text
 * @param {string | null} signature base64
 * @param {Record<string, string>} keys kid → SPKI DER, base64
 * @returns {{ ok: true, release: Release } | { ok: false, reason: string, detail?: string }}
 */
function verifyRelease(text, signature, keys) {
  if (text === null || text === undefined) return { ok: false, reason: 'no-release' };
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!manifest || typeof manifest !== 'object') return { ok: false, reason: 'malformed' };
  if (manifest.product !== PRODUCT) return { ok: false, reason: 'wrong-product', detail: String(manifest.product) };
  if (typeof manifest.version !== 'string' || !VERSION.test(manifest.version)) return { ok: false, reason: 'bad-version' };
  if (typeof manifest.file !== 'string' || !FILE.test(manifest.file) || manifest.file.includes('..')) return { ok: false, reason: 'bad-file' };
  if (!Number.isSafeInteger(manifest.size) || manifest.size <= 0 || manifest.size > MAX_SIZE) return { ok: false, reason: 'bad-size' };
  if (typeof manifest.sha256 !== 'string' || !SHA256.test(manifest.sha256)) return { ok: false, reason: 'bad-hash' };
  if (!signature) return { ok: false, reason: 'unsigned' };
  const spki = typeof manifest.kid === 'string' && Object.prototype.hasOwnProperty.call(keys, manifest.kid) ? keys[manifest.kid] : undefined;
  if (!spki) return { ok: false, reason: 'unknown-key', detail: String(manifest.kid) };
  let good = false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(spki, 'base64'), format: 'der', type: 'spki' });
    good = crypto.verify(null, Buffer.from(text), key, Buffer.from(String(signature).trim(), 'base64'));
  } catch {
    good = false;
  }
  if (!good) return { ok: false, reason: 'bad-signature' };
  const notes = manifest.notes && typeof manifest.notes === 'object' ? manifest.notes : {};
  const light = manifest.light && typeof manifest.light === 'object' ? manifest.light : null;
  if (light && !(typeof light.serverVersion === 'string' && VERSION.test(light.serverVersion) && typeof light.serverBase === 'string' && VERSION.test(light.serverBase))) {
    return { ok: false, reason: 'bad-light' };
  }
  return {
    ok: true,
    release: {
      product: PRODUCT,
      version: manifest.version,
      publishedAt: typeof manifest.publishedAt === 'string' ? manifest.publishedAt : '',
      kid: manifest.kid,
      file: manifest.file,
      size: manifest.size,
      sha256: manifest.sha256,
      notes: { ar: typeof notes.ar === 'string' ? notes.ar : '', en: typeof notes.en === 'string' ? notes.en : '' },
      ...(light ? { light: { serverVersion: light.serverVersion, serverBase: light.serverBase } } : {}),
    },
  };
}

/** Some answers of the platform come wrapped as `{ success, data }`. */
const unwrap = (/** @type {any} */ json) => (json && typeof json === 'object' && 'data' in json && 'success' in json ? json.data : json);

/**
 * What the platform publishes now on a channel, verified: `latest` (the full
 * installer — what every app since 1.0.1 reads) or `update` (the light one).
 *
 * @param {{ fetchImpl: Fetch, platform: string, keys: Record<string, string>, timeoutMs?: number, channel?: Channel }} input
 * @returns {Promise<{ ok: true, release: Release } | { ok: false, reason: string, detail?: string }>}
 */
async function fetchRelease({ fetchImpl, platform, keys, timeoutMs = 20_000, channel = 'latest' }) {
  let response;
  try {
    response = await fetchImpl(`${platform}/desktop/${channel === 'update' ? 'update' : 'latest'}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    return { ok: false, reason: 'unreachable', detail: /** @type {Error} */ (error).message };
  }
  if (!response.ok) return { ok: false, reason: `http-${response.status}` };
  let body;
  try {
    body = unwrap(await response.json());
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const found = verifyRelease(typeof body?.manifest === 'string' ? body.manifest : null, typeof body?.signature === 'string' ? body.signature : null, keys);
  // Each channel holds its own kind, signed so: a light installer is never taken for the full one, nor the other way round.
  if (found.ok && channel === 'latest' && found.release.light) return { ok: false, reason: 'light-on-latest' };
  if (found.ok && channel === 'update' && !found.release.light) return { ok: false, reason: 'not-light' };
  return found;
}

/**
 * Which release this PC takes. The LIGHT one only when it is newer and its
 * server can be assembled here: the PC's laboratory server is exactly the
 * light one's base — or the PC has no server at all (online, or a client of a
 * laboratory's server), where the server it carries is never used. Anything
 * else takes the full one, which updates from any version. Neither newer: null.
 *
 * @param {{ current: string, full: Release | null, light: Release | null, serverVersion: string | null }} input
 *   `serverVersion`: the server installed on this PC; '' when it has one that cannot be read; null when it has none
 * @returns {Release | null}
 */
function chooseRelease({ current, full, light, serverVersion }) {
  const newer = (/** @type {Release | null} */ r) => !!r && compareVersions(r.version, current) > 0;
  const fits = !!light?.light && (serverVersion === null || serverVersion === light.light.serverBase);
  const fullIsLater = !!full && !!light && compareVersions(full.version, light.version) > 0;
  if (newer(light) && fits && !fullIsLater) return light;
  return newer(full) ? full : null;
}

/**
 * SHA-256 and size of a file, or null when it is not there.
 *
 * @param {string} file
 * @returns {Promise<{ size: number, sha256: string } | null>}
 */
function measure(file) {
  return new Promise((resolve) => {
    const hash = crypto.createHash('sha256');
    let size = 0;
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => {
      size += chunk.length;
      hash.update(chunk);
    });
    stream.on('error', () => resolve(null));
    stream.on('end', () => resolve({ size, sha256: hash.digest('hex') }));
  });
}

/** Whether `file` is exactly the installer the release signed. @param {string} file @param {Release} release */
async function isTheInstaller(file, release) {
  const found = await measure(file);
  return !!found && found.size === release.size && found.sha256 === release.sha256;
}

/**
 * Downloads the release's installer into `dir`, as `<file>.part` until it is
 * whole and measured, then under its own name. A `.part` left by a broken
 * download is RESUMED (a Range request) when the server allows it — a
 * laboratory's connection may not carry 250 MB in one go — and started over
 * when it does not. Never trusts the bytes: the whole file is measured
 * against the signed size and SHA-256 before it is kept.
 *
 * reasons: unreachable · http-<status> · too-big · mismatch · aborted · write
 *
 * @param {{ fetchImpl: Fetch, platform: string, release: Release, dir: string, onProgress?: (received: number, total: number) => void, signal?: AbortSignal }} input
 * @returns {Promise<{ ok: true, file: string } | { ok: false, reason: string, detail?: string }>}
 */
async function downloadInstaller({ fetchImpl, platform, release, dir, onProgress, signal }) {
  const final = path.join(dir, release.file);
  const part = `${final}.part`;
  await fs.promises.mkdir(dir, { recursive: true });
  if (await isTheInstaller(final, release)) return { ok: true, file: final };
  await fs.promises.rm(final, { force: true });

  let have = await fs.promises.stat(part).then((s) => s.size, () => 0);
  if (have >= release.size) {
    await fs.promises.rm(part, { force: true });
    have = 0;
  }
  const url = `${platform}/desktop/download/${encodeURIComponent(release.file)}`;
  let response;
  try {
    response = await fetchImpl(url, { headers: have ? { range: `bytes=${have}-` } : {}, signal });
  } catch (error) {
    return { ok: false, reason: signal?.aborted ? 'aborted' : 'unreachable', detail: /** @type {Error} */ (error).message };
  }
  if (response.status === 200 && have) have = 0; // no resume: start over
  else if (!response.ok) return { ok: false, reason: `http-${response.status}` };
  if (!response.body) return { ok: false, reason: 'unreachable', detail: 'no body' };

  const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
  const wrote = new Promise((resolve, reject) => {
    out.on('finish', () => resolve(undefined));
    out.on('error', reject);
  });
  let received = have;
  try {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      if (received > release.size) {
        await reader.cancel().catch(() => undefined);
        // Closed before removed: a stream still opening would make the file again afterwards.
        out.end();
        await wrote.catch(() => undefined);
        await fs.promises.rm(part, { force: true });
        return { ok: false, reason: 'too-big' };
      }
      if (!out.write(value)) await new Promise((resolve) => out.once('drain', () => resolve(undefined)));
      onProgress?.(received, release.size);
    }
    out.end();
    await wrote;
  } catch (error) {
    // What arrived stays as .part — flushed, not dropped: the next try resumes from it.
    out.end();
    await wrote.catch(() => undefined);
    return { ok: false, reason: signal?.aborted ? 'aborted' : 'unreachable', detail: /** @type {Error} */ (error).message };
  }
  if (!(await isTheInstaller(part, release))) {
    await fs.promises.rm(part, { force: true });
    return { ok: false, reason: 'mismatch' };
  }
  try {
    await fs.promises.rename(part, final);
  } catch (error) {
    return { ok: false, reason: 'write', detail: /** @type {Error} */ (error).message };
  }
  return { ok: true, file: final };
}

/**
 * Removes what earlier releases left in the updates folder: every file but
 * this release's installer (and its .part, while it downloads).
 *
 * @param {string} dir
 * @param {Release | null} keep
 */
async function pruneDownloads(dir, keep) {
  const names = await fs.promises.readdir(dir).catch(() => /** @type {string[]} */ ([]));
  const kept = keep ? new Set([keep.file, `${keep.file}.part`]) : new Set();
  await Promise.all(names.filter((name) => !kept.has(name)).map((name) => fs.promises.rm(path.join(dir, name), { force: true, recursive: true })));
}

/**
 * @typedef {{
 *   state: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error',
 *   current: string,
 *   release: Release | null,
 *   checkedAt: string | null,
 *   progress: { received: number, total: number } | null,
 *   error: { during: 'check' | 'download', reason: string, detail?: string } | null,
 * }} UpdateStatus
 */

/**
 * The update as one state, for the tray, the lab page's *Updates* tab and the
 * main process's own dialogs alike. Emits `status` on every change.
 *
 *   idle → checking → up-to-date | available | error
 *   available → downloading → ready | error (the release kept: try again)
 *   ready → (the installer runs, the app quits)
 */
class Updater extends EventEmitter {
  /**
   * @param {{ fetchImpl: Fetch, platform: string, current: string, keys: Record<string, string>, dir: string, now?: () => Date, serverVersion?: () => string | null }} options
   *   `serverVersion`: the laboratory server on this PC (see `chooseRelease`); absent, only the full channel is read
   */
  constructor(options) {
    super();
    this.options = options;
    /** @type {UpdateStatus} */
    this.state = { state: 'idle', current: options.current, release: null, checkedAt: null, progress: null, error: null };
    /** @type {Promise<UpdateStatus> | null} */
    this.checking = null;
    /** @type {Promise<UpdateStatus> | null} */
    this.downloading = null;
    /** @type {string | null} */
    this.installer = null;
  }

  /** @returns {UpdateStatus} */
  status() {
    return { ...this.state };
  }

  /** @param {Partial<UpdateStatus>} patch */
  set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('status', this.status());
  }

  /** Looks for a newer release. Never throws; one look at a time. */
  check() {
    if (this.state.state === 'downloading' || this.state.state === 'ready') return Promise.resolve(this.status());
    this.checking ??= this.look().finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  async look() {
    const { fetchImpl, platform, keys, current, now = () => new Date(), serverVersion } = this.options;
    this.set({ state: 'checking', error: null });
    // The light channel is a saving, never a requirement: failing to read it is no error — the full one decides.
    const [found, light] = await Promise.all([
      fetchRelease({ fetchImpl, platform, keys }),
      serverVersion ? fetchRelease({ fetchImpl, platform, keys, channel: 'update' }) : Promise.resolve(null),
    ]);
    const checkedAt = now().toISOString();
    const lightRelease = light && light.ok ? light.release : null;
    if (!found.ok && !lightRelease) {
      // Nothing published is an answer, not a failure.
      if (found.reason === 'no-release') this.set({ state: 'up-to-date', release: null, checkedAt });
      else this.set({ state: 'error', checkedAt, error: { during: 'check', reason: found.reason, ...(found.detail ? { detail: found.detail } : {}) } });
      return this.status();
    }
    const chosen = chooseRelease({
      current,
      full: found.ok ? found.release : null,
      light: lightRelease,
      serverVersion: serverVersion ? serverVersion() : null,
    });
    if (!chosen) {
      this.set({ state: 'up-to-date', release: null, checkedAt });
      void pruneDownloads(this.options.dir, null);
      return this.status();
    }
    this.set({ state: 'available', release: chosen, checkedAt });
    void pruneDownloads(this.options.dir, chosen);
    return this.status();
  }

  /** Downloads the release found. Never throws; one download at a time. */
  download() {
    const release = this.state.release;
    if (!release || !['available', 'error'].includes(this.state.state)) return Promise.resolve(this.status());
    this.downloading ??= this.fetchInstaller(release).finally(() => {
      this.downloading = null;
    });
    return this.downloading;
  }

  /** @param {Release} release */
  async fetchInstaller(release) {
    const { fetchImpl, platform, dir } = this.options;
    this.set({ state: 'downloading', error: null, progress: { received: 0, total: release.size } });
    let last = 0;
    const result = await downloadInstaller({
      fetchImpl,
      platform,
      release,
      dir,
      onProgress: (received, total) => {
        // A few updates a second, not one per chunk.
        if (received !== total && Date.now() - last < 250) return;
        last = Date.now();
        this.set({ progress: { received, total } });
      },
    });
    if (!result.ok) {
      this.set({ state: 'error', progress: null, error: { during: 'download', reason: result.reason, ...(result.detail ? { detail: result.detail } : {}) } });
      return this.status();
    }
    this.installer = result.file;
    this.set({ state: 'ready', progress: null });
    return this.status();
  }

  /**
   * The installer to run: only once downloaded, and measured AGAIN now — the
   * file sat in a folder this user can write to since it was checked.
   *
   * @returns {Promise<string | null>}
   */
  async installerToRun() {
    const release = this.state.release;
    if (this.state.state !== 'ready' || !release || !this.installer) return null;
    if (await isTheInstaller(this.installer, release)) return this.installer;
    this.installer = null;
    this.set({ state: 'error', error: { during: 'download', reason: 'mismatch' } });
    return null;
  }
}

/**
 * The installer's arguments for an update (electron-builder's NSIS, one-click):
 * `--updated` marks it as one. Not silent: its own small progress window shows
 * the update happening, and it opens the app again when it is done
 * (`runAfterFinish`).
 */
const INSTALLER_ARGS = Object.freeze(['--updated']);

module.exports = { PRODUCT, INSTALLER_ARGS, compareVersions, verifyRelease, fetchRelease, chooseRelease, downloadInstaller, isTheInstaller, pruneDownloads, Updater };
