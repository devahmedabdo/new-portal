// @ts-check
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * The lab page's bridge to this PC (D21): its analyser connector, its
 * laboratory server, the PCs paired with it, and what it is to the laboratory
 * — the lab app's "This PC" screens, which appear only where this exists.
 *
 * The main process answers it for the lab window's main frame at the
 * laboratory's exact origin and nothing else (`isFromLab`): a frame inside the
 * page, a window it opens, another origin, a look-alike — all are refused.
 *
 * Nothing here returns a secret. Not the connector's key (only "a key is
 * saved, ending in …"), and not a temporary password or a pairing code: those
 * the main process shows in its own dialog. Whatever changes what this PC
 * opens or where the analysers' results go asks in a main-process dialog
 * first; whatever needs administrator rights, Windows asks for. Installing the
 * server is not here: it happens before there is a laboratory page to ask.
 */

const invoke = (/** @type {string} */ channel, /** @type {unknown[]} */ ...args) => ipcRenderer.invoke(channel, ...args);

/** Subscribes to a value the main process pushes; returns the unsubscribe. */
const listen = (/** @type {string} */ channel) => (/** @type {(value: unknown) => void} */ listener) => {
  const handler = (/** @type {unknown} */ _event, /** @type {unknown} */ value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('spaceDesktop', {
  /** Bumped when a call changes shape; the lab app reads it before trusting the rest. */
  version: 1,
  settings: () => invoke('settings:get'),
  /** The connector's server ('' = from the laboratory's address) and key ('' keeps the saved one). */
  saveConnector: (/** @type {{ serverUrl: string, key: string }} */ input) => invoke('connector:save', input),
  savePreferences: (/** @type {{ openAtLogin?: boolean, startHidden?: boolean, language?: 'ar' | 'en' }} */ input) => invoke('preferences:save', input),
  /** Online at an address, or this PC the laboratory's server (on its own, or for the network). */
  changeDeployment: (/** @type {{ profile: 'online' | 'standalone' | 'host', cloudUrl?: string }} */ input) => invoke('deployment:change', input),
  status: () => invoke('connector:status'),
  onStatus: listen('connector:status'),
  test: (/** @type {string} */ serverUrl, /** @type {string} */ key) => invoke('connector:test', { serverUrl, key }),
  ports: () => invoke('connector:ports'),
  connection: () => invoke('lab:connection'),
  onConnection: listen('lab:connection'),
  serverStatus: () => invoke('server:status'),
  serverMoved: () => invoke('server:moved'),
  followMove: () => invoke('deployment:follow-move'),
  removeServer: () => invoke('server:uninstall'),
  serverAccounts: (/** @type {'list' | 'reset' | 'add'} */ action, /** @type {string} */ username = '') => invoke('server:accounts', { action, username }),
  pair: (/** @type {string} */ url, /** @type {string} */ code) => invoke('host:pair', { url, code }),
  hostAdmin: (/** @type {'pair' | 'revoke'} */ action, /** @type {string} */ deviceId = '') => invoke('host:admin', { action, deviceId }),
  openLogs: () => invoke('app:open-logs'),
  /** The settings window: installing the laboratory server on this PC lives there. */
  openSettings: () => invoke('app:open-settings'),
  // This app's own updates (D27). Added without a version bump: a page that
  // finds them missing is on a shell from before, which cannot update itself.
  updateStatus: () => invoke('update:status'),
  checkUpdate: () => invoke('update:check'),
  downloadUpdate: () => invoke('update:download'),
  /** Asks in the shell's own dialog, then closes the app for the installer. */
  installUpdate: () => invoke('update:install'),
  onUpdate: listen('update:status'),
});
