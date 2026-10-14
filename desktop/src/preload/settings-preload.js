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
  openLogs: () => ipcRenderer.invoke('app:open-logs'),
  openLab: () => ipcRenderer.invoke('app:open-lab'),
  onStatus: (/** @type {(status: unknown) => void} */ listener) => {
    const handler = (/** @type {unknown} */ _event, /** @type {unknown} */ status) => listener(status);
    ipcRenderer.on('connector:status', handler);
    return () => ipcRenderer.removeListener('connector:status', handler);
  },
});
