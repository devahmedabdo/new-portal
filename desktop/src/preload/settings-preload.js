// @ts-check
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * What the settings window may do — and nothing more: the first run, what
 * this PC is, installing the laboratory server, pairing with one, and a
 * summary of the connector and the server. Everything else about this PC is
 * the lab page's, through its own bridge (lab-preload.js, D21). It never sees
 * the connector's key, only whether one is saved and its last four characters.
 */
contextBridge.exposeInMainWorld('desktop', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (/** @type {object} */ settings) => ipcRenderer.invoke('settings:save', settings),
  status: () => ipcRenderer.invoke('connector:status'),
  serverStatus: () => ipcRenderer.invoke('server:status'),
  /** Installing the laboratory server here: what is installed, the media, MongoDB found. */
  serverInstallInfo: () => ipcRenderer.invoke('server:install-info'),
  /** The folder dialog belongs to the main process, which checks the bundle there. */
  chooseMedia: () => ipcRenderer.invoke('server:choose-media'),
  installServer: (/** @type {object} */ input) => ipcRenderer.invoke('server:install', input),
  /** The laboratory whose data is already on a drive here (D39): the program installed over it, nothing of it made again. */
  continueServer: (/** @type {object} */ input) => ipcRenderer.invoke('server:continue', input),
  /** Online activation again, when it did not finish at installation: the key, the laboratory's code, the owner's account. */
  activate: (/** @type {object} */ input) => ipcRenderer.invoke('server:activate', input),
  /** Which laboratory a key is for: an activation key asks the platform (online), a setup key names it itself. */
  identify: (/** @type {string} */ key) => ipcRenderer.invoke('server:identify', { key }),
  installLog: () => ipcRenderer.invoke('server:install-log'),
  // A BRANCH SERVER of an offline laboratory on this PC (D40): how it syncs with its main server, and its
  // first steps — its licence from the branch's key, linked with the main's Space Link (a code from the
  // main's This PC), registered there with the main's owner account, used once and never kept.
  branchStatus: () => ipcRenderer.invoke('branch:status'),
  activateBranch: (/** @type {string} */ key) => ipcRenderer.invoke('branch:activate', { key }),
  linkBranch: (/** @type {string} */ code) => ipcRenderer.invoke('branch:link', { code }),
  mainBranches: (/** @type {{ username: string, password: string }} */ account) => ipcRenderer.invoke('branch:main-branches', account),
  registerBranch: (/** @type {{ username: string, password: string, branch: string }} */ input) => ipcRenderer.invoke('branch:register', input),
  syncBranch: () => ipcRenderer.invoke('branch:sync'),

  /** The laboratory as this PC reaches it: connected, unreachable, read-only… */
  connection: () => ipcRenderer.invoke('lab:connection'),
  onConnection: (/** @type {(connection: unknown) => void} */ listener) => {
    const handler = (/** @type {unknown} */ _event, /** @type {unknown} */ connection) => listener(connection);
    ipcRenderer.on('lab:connection', handler);
    return () => ipcRenderer.removeListener('lab:connection', handler);
  },
  /** Pairs this PC with a laboratory server on the network (see server/pairing.js). */
  pair: (/** @type {string} */ url, /** @type {string} */ code) => ipcRenderer.invoke('host:pair', { url, code }),
  openLogs: () => ipcRenderer.invoke('app:open-logs'),
  openLab: () => ipcRenderer.invoke('app:open-lab'),
  onStatus: (/** @type {(status: unknown) => void} */ listener) => {
    const handler = (/** @type {unknown} */ _event, /** @type {unknown} */ status) => listener(status);
    ipcRenderer.on('connector:status', handler);
    return () => ipcRenderer.removeListener('connector:status', handler);
  },
});
