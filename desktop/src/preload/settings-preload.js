// @ts-check
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * What the settings window may do — and nothing more: it never sees the
 * connector's key, only whether one is saved and its last four characters.
 */
contextBridge.exposeInMainWorld('desktop', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (/** @type {object} */ settings) => ipcRenderer.invoke('settings:save', settings),
  status: () => ipcRenderer.invoke('connector:status'),
  test: (/** @type {string} */ serverUrl, /** @type {string} */ key) => ipcRenderer.invoke('connector:test', { serverUrl, key }),
  ports: () => ipcRenderer.invoke('connector:ports'),
  serverStatus: () => ipcRenderer.invoke('server:status'),
  /** Whether the laboratory this PC shows is moving online or has moved, and where. */
  serverMoved: () => ipcRenderer.invoke('server:moved'),
  /** After the move: this PC opens the laboratory online (asks first, in a main-process dialog). */
  followMove: () => ipcRenderer.invoke('deployment:follow-move'),
  /** Installing the laboratory server here: what is installed, the media, MongoDB found. */
  serverInstallInfo: () => ipcRenderer.invoke('server:install-info'),
  /** The folder dialog belongs to the main process, which checks the bundle there. */
  chooseMedia: () => ipcRenderer.invoke('server:choose-media'),
  installServer: (/** @type {object} */ input) => ipcRenderer.invoke('server:install', input),
  installLog: () => ipcRenderer.invoke('server:install-log'),
  /** Removes the server program, keeping the data; asks first, then Windows asks for administrator rights. */
  removeServer: () => ipcRenderer.invoke('server:uninstall'),
  /** The laboratory's administrators on this server PC: list, a temporary password, or another one. Windows asks for administrator rights. */
  serverAccounts: (/** @type {'list' | 'reset' | 'add'} */ action, /** @type {string} */ username = '') => ipcRenderer.invoke('server:accounts', { action, username }),
  /** The laboratory as this PC reaches it: connected, unreachable, read-only… */
  connection: () => ipcRenderer.invoke('lab:connection'),
  onConnection: (/** @type {(connection: unknown) => void} */ listener) => {
    const handler = (/** @type {unknown} */ _event, /** @type {unknown} */ connection) => listener(connection);
    ipcRenderer.on('lab:connection', handler);
    return () => ipcRenderer.removeListener('lab:connection', handler);
  },
  /** Pairs this PC with a laboratory server on the network (see server/pairing.js). */
  pair: (/** @type {string} */ url, /** @type {string} */ code) => ipcRenderer.invoke('host:pair', { url, code }),
  /** On the LAN host: a pairing code for a new PC, or a PC removed. Windows asks for administrator rights. */
  hostAdmin: (/** @type {'pair' | 'revoke'} */ action, /** @type {string} */ deviceId = '') => ipcRenderer.invoke('host:admin', { action, deviceId }),
  openLogs: () => ipcRenderer.invoke('app:open-logs'),
  openLab: () => ipcRenderer.invoke('app:open-lab'),
  onStatus: (/** @type {(status: unknown) => void} */ listener) => {
    const handler = (/** @type {unknown} */ _event, /** @type {unknown} */ status) => listener(status);
    ipcRenderer.on('connector:status', handler);
    return () => ipcRenderer.removeListener('connector:status', handler);
  },
});
