// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const schema = require('./schema');

/**
 * The configuration on disk: `settings.json` in the app's user-data folder,
 * with the last good copy beside it as `settings.json.bak`.
 *
 * A write goes to a temporary file that is flushed to the disk before it
 * replaces the real one, so a power cut leaves either the old file or the new
 * one, never half of either. The previous file is kept as the backup first.
 *
 * A file that cannot be read (damaged, or written by a newer version) is never
 * overwritten: it is copied aside as `settings.unreadable-<time>.json`, the
 * backup is tried, and failing that the app starts as a fresh install and asks
 * to be set up. The person is told which of those happened (`recovery`).
 */

/**
 * @typedef {import('./schema').Config} Config
 * @typedef {import('./schema').Deployment} Deployment
 * @typedef {import('./schema').Preferences} Preferences
 * @typedef {import('./schema').Problem} Problem
 * @typedef {{ isEncryptionAvailable(): boolean, encryptString(text: string): Buffer, decryptString(bytes: Buffer): string }} Vault
 * @typedef {null | 'backup' | 'reset'} Recovery
 */

class ConfigStore {
  /**
   * @param {string} dir the app's user-data folder
   * @param {Vault | null} vault the OS keychain (Electron's `safeStorage`)
   * @param {{ packaged: boolean }} options
   */
  constructor(dir, vault, { packaged }) {
    this.file = path.join(dir, 'settings.json');
    this.backup = `${this.file}.bak`;
    this.vault = vault;
    this.packaged = packaged;
    /** @type {Config} */
    this.config = schema.defaults();
    /** @type {Recovery} */
    this.recovery = null;
    /** @type {Problem[]} */
    this.unreadable = [];
  }

  /** Reads the file, falling back to the backup, then to a fresh install. */
  load() {
    this.recovery = null;
    this.unreadable = [];
    if (!fs.existsSync(this.file) && !fs.existsSync(this.backup)) {
      this.config = schema.defaults();
      return this.config;
    }
    try {
      this.config = this.read(this.file);
      return this.config;
    } catch (error) {
      this.unreadable = error instanceof schema.ConfigError ? error.problems : [{ path: '', code: 'unreadable' }];
      this.setAside(this.file);
    }
    try {
      this.config = this.read(this.backup);
      this.recovery = 'backup';
      // The restored copy becomes the file again, so the next start reads it directly.
      this.persist();
    } catch {
      this.config = schema.defaults();
      this.recovery = 'reset';
    }
    return this.config;
  }

  /** What is wrong with the configuration in use, `[]` when nothing is. */
  problems() {
    return schema.validate(this.config, { packaged: this.packaged });
  }

  /**
   * What a window may see: everything but the connector's key, which it gets
   * only as "a key is saved, ending in …".
   */
  public() {
    const { deployment, connector, preferences } = schema.redact(this.config);
    return { ...deployment, ...connector, ...preferences, problems: this.problems(), recovery: this.recovery };
  }

  /** The device credential the gateway expects (`<deviceId>.<token>`), or '' when not paired. */
  hostCredential() {
    const { deviceId, token } = this.config.deployment.host;
    return deviceId && token ? `${deviceId}.${token}` : '';
  }

  /** @param {Partial<Preferences>} changes */
  savePreferences(changes) {
    return this.apply({ ...this.config, preferences: { ...this.config.preferences, ...changes } }, 'preferences');
  }

  /**
   * The connector's server and key. A blank or missing key keeps the saved one:
   * windows never see the key, so they cannot send it back.
   *
   * @param {{ serverUrl?: string, key?: string }} changes
   */
  saveConnector(changes) {
    const key = typeof changes.key === 'string' && changes.key.trim() ? changes.key.trim() : this.config.connector.key;
    const serverUrl = changes.serverUrl === undefined ? this.config.connector.serverUrl : schema.normalizeUrl(changes.serverUrl);
    return this.apply({ ...this.config, connector: { serverUrl, key } }, 'connector');
  }

  /**
   * Switches what this PC is — the only way the deployment changes. The caller
   * has already had the person confirm; this refuses anything invalid, so a
   * confirmed but broken change leaves the old deployment in place.
   *
   * @param {Partial<Deployment>} next
   */
  changeDeployment(next) {
    const cloudUrl = next.cloudUrl === undefined ? this.config.deployment.cloudUrl : schema.normalizeUrl(next.cloudUrl);
    // A branch copy (D37) is the copy of ONE online laboratory: another address leaves its pairing behind.
    const host =
      this.config.deployment.host.copy === true && cloudUrl !== this.config.deployment.cloudUrl
        ? { url: '', fingerprint: '', deviceId: '', token: '' }
        : this.config.deployment.host;
    const deployment = {
      profile: next.profile === undefined ? this.config.deployment.profile : next.profile,
      cloudUrl,
      host: next.host === undefined ? host : { ...host, ...next.host },
    };
    return this.apply({ ...this.config, deployment }, 'deployment');
  }

  /**
   * Validates the part being changed and writes the whole. Problems elsewhere
   * (an old address that predates a stricter rule) do not block saving an
   * unrelated part — they are reported, not fixed behind the person's back.
   *
   * @param {Config} candidate
   * @param {'deployment' | 'connector' | 'preferences'} part
   */
  apply(candidate, part) {
    const problems = schema.validate(candidate, { packaged: this.packaged }).filter((p) => p.path.startsWith(`${part}.`));
    if (problems.length) throw new schema.ConfigError(problems);
    this.config = candidate;
    this.recovery = null;
    this.persist();
    return this.config;
  }

  // ── disk ──────────────────────────────────────────────────────────────────

  /** @param {string} file @returns {Config} */
  read(file) {
    const stored = schema.migrate(JSON.parse(fs.readFileSync(file, 'utf8')));
    const host = stored.deployment?.host ?? {};
    return schema.fromStored(stored, this.reveal(stored.connector ?? {}), this.reveal({ keyEncrypted: host.tokenEncrypted, keyPlain: host.tokenPlain }));
  }

  persist() {
    const { key, ...connector } = this.config.connector;
    /** @type {Record<string, unknown>} */
    const storedConnector = { ...connector };
    if (key) {
      if (this.vault?.isEncryptionAvailable()) storedConnector.keyEncrypted = this.vault.encryptString(key).toString('base64');
      else storedConnector.keyPlain = key;
    }
    const { token, ...host } = this.config.deployment.host;
    /** @type {Record<string, unknown>} */
    const storedHost = { ...host };
    if (token) {
      if (this.vault?.isEncryptionAvailable()) storedHost.tokenEncrypted = this.vault.encryptString(token).toString('base64');
      else storedHost.tokenPlain = token;
    }
    const stored = { ...this.config, deployment: { ...this.config.deployment, host: storedHost }, connector: storedConnector };

    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    const fd = fs.openSync(temporary, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(stored, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (fs.existsSync(this.file)) {
      try {
        // Only a file that reads back is worth keeping as the last good copy.
        this.read(this.file);
        fs.copyFileSync(this.file, this.backup);
      } catch {
        // The current file is damaged: the existing backup stays the better one.
      }
    }
    fs.renameSync(temporary, this.file);
  }

  /** @param {string} file */
  setAside(file) {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.copyFileSync(file, path.join(path.dirname(file), `settings.unreadable-${stamp}.json`));
    } catch {
      // Nothing to keep, or nowhere to keep it; the backup is still tried.
    }
  }

  /** @param {{ keyEncrypted?: string, keyPlain?: string }} stored */
  reveal({ keyEncrypted, keyPlain }) {
    if (keyEncrypted && this.vault?.isEncryptionAvailable()) {
      try {
        return this.vault.decryptString(Buffer.from(keyEncrypted, 'base64'));
      } catch {
        return '';
      }
    }
    return typeof keyPlain === 'string' ? keyPlain : '';
  }
}

module.exports = { ConfigStore };
