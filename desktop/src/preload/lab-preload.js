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
  /** A server installed for one PC becomes the network's (admin.js lan): the shell asks, then Windows. Added without a version bump. */
  serveNetwork: () => invoke('host:serve-network'),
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
  // Printing straight to a printer chosen on this PC (D31). Added the same way:
  // a page that finds them missing prints through the dialog, as in a browser.
  printers: () => invoke('printers:list'),
  /** The printer each kind of job goes to: `{ report, labels, invoice }`, '' = the print dialog. */
  savePrinters: (/** @type {{ report?: string, labels?: string, invoice?: string }} */ printers) => invoke('printers:save', printers),
  /** Prints this window's job — laid out and showing for print — on its kind's printer, with no dialog. */
  print: (/** @type {{ kind: string, title?: string, page?: { size?: string, orientation?: string } }} */ job) => invoke('print:job', job),
  // The laboratory server this app carries, on a server PC (D29). Added the same way.
  serverUpdateStatus: () => invoke('server-update:status'),
  /** Asks in the shell's own dialog, then Windows asks; the window shows the update and opens the laboratory after it. */
  updateServer: () => invoke('server-update:apply'),
  onServerUpdate: listen('server-update:status'),
  // An analyser's network against this PC (D33). Added the same way: a page
  // that finds them missing shows what to set, and no button.
  /** Is the LIS IP one of this PC's addresses, and is the port let in from the analyser. Read only. */
  analyserNetwork: (/** @type {{ role: string, port: number, deviceIp: string, mask?: string, gateway?: string, lisIp: string }} */ input) => invoke('analyser-network:check', input),
  /** Adds what is missing — the shell lists it in its own dialog, then Windows asks. */
  setUpAnalyserNetwork: (/** @type {{ role: string, port: number, deviceIp: string, mask?: string, gateway?: string, lisIp: string, adapter?: string, name?: string }} */ input) => invoke('analyser-network:apply', input),
  // The laboratory's backups on the server PC (D34). Added the same way: a page
  // that finds them missing shows no Backups tab. No token and no passphrase
  // ever comes back; a folder is one chosen in the shell's dialog, a backup an
  // id from its list.
  backups: () => invoke('backup:status'),
  /** When, how many, and where else; `now` also asks for a backup. Windows asks. */
  saveBackups: (/** @type {{ enabled: boolean, every: string, time: string, weekday: number, keep: number, destinations: unknown[], now?: boolean }} */ input) => invoke('backup:save', input),
  backUpNow: () => invoke('backup:now'),
  chooseBackupFolder: () => invoke('backup:choose-folder'),
  /** The person signs in to Google in their browser; the server keeps the link. */
  linkGoogleDrive: () => invoke('backup:link-drive'),
  unlinkGoogleDrive: () => invoke('backup:unlink-drive'),
  restorableBackups: () => invoke('backup:list'),
  chooseBackupFile: () => invoke('backup:choose-file'),
  /** The shell asks in its own dialog, then Windows; the passphrase goes no further than the server. */
  restoreBackup: (/** @type {{ id: string, passphrase: string }} */ input) => invoke('backup:restore', input),
  // Space Link (D38): the laboratory reached from phones and branches. Added the
  // same way: a page that finds them missing shows no Space Link tab. Its state
  // is in serverStatus() (status.json → link); a link code is shown in the
  // shell's own dialog, never returned.
  /** On or off — the shell asks in its own dialog, then Windows. */
  switchSpaceLink: (/** @type {boolean} */ on) => invoke('space-link:switch', { on }),
  /** `pair`: a one-time code, in the shell's dialog; `revoke`: a device removed. Windows asks. */
  spaceLinkAdmin: (/** @type {'pair' | 'revoke'} */ action, /** @type {string} */ deviceId = '') => invoke('space-link:admin', { action, deviceId }),
  // The branch copy (D37): an online laboratory's PC keeping a copy to work on
  // when the internet is cut. Added the same way: a page that finds them
  // missing shows no "Working without internet" tab and no "Back online".
  /** Whether this PC could hold, or holds, a copy; whether the window shows it; the copy's own `GET /copy`. */
  copyStatus: () => invoke('copy:status'),
  /** Installs the server as a copy of this laboratory — the shell asks in its own dialog, then Windows. */
  installCopy: (/** @type {{ id: string, code: string, name: { ar: string, en: string } }} */ laboratory) => invoke('copy:install', { laboratory }),
  /** The installation's progress lines. */
  copyInstallLog: () => invoke('server:install-log'),
  /** The copy's signed request, for `POST /branch-copies` (waits for the server to start). */
  copyRequest: () => invoke('copy:request'),
  /** A round with the cloud now. */
  syncCopy: () => invoke('copy:sync'),
  /** Back online: the copy sends what is left, and the window shows the cloud again. */
  returnToCloud: () => invoke('copy:return'),
  /** This online PC paired with the PC of its branch holding the copy, with a code from that PC (step 3). */
  pairCopy: (/** @type {string} */ url, /** @type {string} */ code, /** @type {string} */ laboratory) => invoke('copy:pair', { url, code, laboratory }),
  unpairCopy: () => invoke('copy:unpair'),
  // A BRANCH SERVER of an offline laboratory on this PC (D40): how it syncs with its main server, and its
  // first steps — its licence from the branch's key, linked with the main's Space Link (a code from the
  // main's This PC), registered there with the main's owner account, used once and never kept.
  branchStatus: () => invoke('branch:status'),
  activateBranch: (/** @type {string} */ key) => invoke('branch:activate', { key }),
  linkBranch: (/** @type {string} */ code) => invoke('branch:link', { code }),
  mainBranches: (/** @type {{ username: string, password: string }} */ account) => invoke('branch:main-branches', account),
  registerBranch: (/** @type {{ username: string, password: string, branch: string }} */ input) => invoke('branch:register', input),
  syncBranch: () => invoke('branch:sync'),
});
