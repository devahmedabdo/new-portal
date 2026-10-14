// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * The desktop app's own settings, in its user-data folder.
 *
 *   mode        `online` — the window opens the laboratory's address;
 *               `offline` — it opens the build bundled with the app, which
 *               talks to a server on this PC
 *   appUrl      the laboratory's dashboard address (online)
 *   serverUrl   the lab API the connector sends results to
 *   connectorKey the connector's key — encrypted with the OS keychain when the
 *               OS offers one, and never sent back to a window
 */

/**
 * @typedef {{ mode: 'online' | 'offline', appUrl: string, serverUrl: string, connectorKey: string,
 *   language: 'ar' | 'en', openAtLogin: boolean, startHidden: boolean }} Settings
 */

/** @type {Settings} */
const DEFAULTS = {
  mode: 'online',
  appUrl: '',
  serverUrl: '',
  connectorKey: '',
  language: 'ar',
  openAtLogin: false,
  startHidden: false,
};

class SettingsStore {
  /**
   * @param {string} dir
   * @param {{ isEncryptionAvailable(): boolean, encryptString(text: string): Buffer, decryptString(bytes: Buffer): string } | null} vault
   */
  constructor(dir, vault) {
    this.file = path.join(dir, 'settings.json');
    this.vault = vault;
    /** @type {Settings} */
    this.settings = { ...DEFAULTS };
  }

  load() {
    try {
      const stored = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const { keyEncrypted, keyPlain, ...rest } = stored;
      this.settings = { ...DEFAULTS, ...rest, connectorKey: this.reveal(keyEncrypted, keyPlain) };
    } catch {
      this.settings = { ...DEFAULTS };
    }
    return this.settings;
  }

  /** @param {Partial<Settings>} changes */
  save(changes) {
    this.settings = { ...this.settings, ...changes };
    const { connectorKey, ...rest } = this.settings;
    /** @type {Record<string, unknown>} */
    const stored = { ...rest };
    if (connectorKey) {
      if (this.vault?.isEncryptionAvailable()) stored.keyEncrypted = this.vault.encryptString(connectorKey).toString('base64');
      else stored.keyPlain = connectorKey;
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(stored, null, 2));
    fs.renameSync(`${this.file}.tmp`, this.file);
    return this.settings;
  }

  /** What a window may see: everything but the key itself. */
  public() {
    const { connectorKey, ...rest } = this.settings;
    return { ...rest, hasKey: !!connectorKey, keyHint: connectorKey ? connectorKey.slice(-4) : '' };
  }

  /** @param {string | undefined} encrypted @param {string | undefined} plain */
  reveal(encrypted, plain) {
    if (encrypted && this.vault?.isEncryptionAvailable()) {
      try {
        return this.vault.decryptString(Buffer.from(encrypted, 'base64'));
      } catch {
        return '';
      }
    }
    return plain ?? '';
  }
}

/**
 * The API a dashboard address talks to — the same rule the lab app itself
 * follows: over HTTPS the API is the `/api` path of the same host; over plain
 * HTTP it is port 5000 of the same host.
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

module.exports = { SettingsStore, apiFromAppUrl, DEFAULTS };
