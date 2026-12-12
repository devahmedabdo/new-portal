// @ts-check
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Menu, Notification: SystemNotification, Tray, clipboard, dialog, ipcMain, nativeImage, net, safeStorage, session, shell } = require('electron');

const { ConnectorService } = require('../connector/service');
const { GatewayClient } = require('../connector/gateway-client');
const { listSerialPorts } = require('../connector/link');
const { CONTENT_TYPES, STANDALONE_PORT, serveBuild } = require('./offline-server');
const { COPY_PROBE_EVERY_MS, copyCall, copyDecision, copyLaboratory, readCopySettings } = require('./branch-copy');
const { ConfigStore } = require('./config/store');
const { ConfigError, LOCAL_API, PROFILES, apiFromAppUrl, normalizeUrl } = require('./config/schema');
const { guardContents, hardenSession, isFromLab, isFromPage, webPreferences } = require('./security/harden');
const { linkCodePage } = require('./link-code-window');
const { APP_ORIGIN, originOf } = require('./security/url-policy');
const { dataUrl, startingPage, unreachablePage, updatingServerPage } = require('./pages');
const { grantAndStartScript, serviceSddl, serviceState, startService } = require('../../server/service-control');
// Shared with the laboratory server: the client's half of pairing, and the pin.
const { pairWithHost } = require('../../server/pairing-client');
const { trustedKeys, verifyBundle } = require('../../server/bundle');
const { canApply } = require('../../server/versions');
const { decodeSetupKey, findBundle, installedMongods, installProblems, isLightBundle, recoveryCredentials, recoveryPassphrase, serverLabBuild } = require('./server-install');
const { branchCall, branchChoice, branchHoldsLaboratory, branchInstallProblems, isBranchEdition, linkCode, mainAccount, readBranchSettings } = require('./branch-server');
const { branchMainApi } = require('../shared/platform');
const { connectionState, describe: describeConnection, notices: connectionNotices, say } = require('./lab-connection');
const { spkiFingerprint } = require('../../server/cert');
const { pinDecision } = require('./security/pinning');
const { appPageUrl, registerAppScheme, serveAppPages } = require('./app-protocol');
const { activateBranch, activateInstalled, identify: identifyActivation, isActivationKey, platformApi } = require('./activation');
const { INSTALLER_ARGS, Updater, compareVersions } = require('./updates');
const { cleanPrinters, describePrinters, printOptions, route } = require('./printing');
const { installedServer, lastLogLine, serverUpdateAvailable, serverUpdateCommand, serverUpdateOutcome } = require('./server-update');
const { ErrorReporter, watchProcess } = require('./error-reporter');
const analyserNetwork = require('./analyser-network');
const { backupsIn, locateFolder } = require('../../server/backup-targets');
const { LinkError, driveClient, linkGoogleDrive } = require('./google-drive-link');
const { defaultDataDir } = require('../../server/data-location');
const { dataPlaces, readDrives, suggestedDrive } = require('./data-drives');

/**
 * The laboratory's desktop app.
 *
 * Two things in one program, because a laboratory PC runs both all day:
 *
 *  - the DASHBOARD — the lab app in a window: the laboratory's address when
 *    online, or the build bundled with this app when the laboratory runs its
 *    own server on site (offline);
 *  - the CONNECTOR — the analysers' lines, in this process, independent of
 *    the window: closing the window leaves it running in the tray, and only
 *    "Quit" stops it.
 */

const ICON = path.join(__dirname, 'icon.png');
// The settings window shows the lab app's own `/setup`, from the build bundled with this app, on
// the app's own scheme — see app-protocol.js (D22).
const SETTINGS_URL = appPageUrl('setup');
registerAppScheme();

/**
 * The lab build bundled WITH this app: the installer's `resources\lab`; in a
 * developer's copy `app-bundle\lab` (npm run bundle:lab), else the workspace's
 * last `ng build lab`. Null when this copy carries none.
 */
function bundledLabBuild() {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'lab')]
    : [path.join(__dirname, '..', '..', 'app-bundle', 'lab'), path.join(__dirname, '..', '..', '..', 'dist', 'lab', 'browser')];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? null;
}
const SETTINGS_PRELOAD = path.join(__dirname, '..', 'preload', 'settings-preload.js');
// The lab page's bridge (D21): answered only for the laboratory's own origin — see isFromLab().
const LAB_PRELOAD = path.join(__dirname, '..', 'preload', 'lab-preload.js');

/** `electron . --self-test`: checks the shell with hidden windows and throwaway settings, then exits. */
const SELF_TEST = process.argv.includes('--self-test');
if (SELF_TEST) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-self-test-')));

if (!SELF_TEST && !app.requestSingleInstanceLock()) {
  // A second copy would fight the first over the analysers' ports.
  app.quit();
}

const store = new ConfigStore(app.getPath('userData'), safeStorage, { packaged: app.isPackaged });
/** @type {ConnectorService | null} */
let connector = null;
/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {BrowserWindow | null} */
let settingsWindow = null;
/** @type {Tray | null} */
let tray = null;
/** @type {{ url: string, close(): void } | null} */
let offline = null;
/**
 * Whether the lab window shows this PC's BRANCH COPY (D37) rather than the
 * cloud — an online laboratory's PC while its internet is cut. Not saved: an
 * app started again opens the cloud, and comes back here if it does not answer.
 */
let onCopy = false;
/** Set when the copy refused the connector's results as no longer taking any, while the window still shows it. */
let connectorOffCopy = false;
let quitting = false;
let toldAboutTray = false;
/**
 * The laboratory server on this PC against the one this app carries (D29) —
 * see server-update.js. `updating` while the installed server's updater runs:
 * then nothing else may start the service or open the laboratory.
 *
 * @typedef {{
 *   state: 'none' | 'available' | 'updating',
 *   installed: string | null,
 *   bundled: string | null,
 *   error: { reason: string, message?: string } | null,
 *   done: { from: string | null, to: string } | null,
 * }} ServerUpdateStatus
 */
/** @type {ServerUpdateStatus} */
let serverUpdate = { state: 'none', installed: null, bundled: null, error: null, done: null, needsFull: null };
/** While admin.js restarts the server to serve the network: the same quiet as during an update. */
let restartingServer = false;
/** The service is being stopped and started on purpose: nothing else may start it, and it is no "problem". */
const serverBusy = () => serverUpdate.state === 'updating' || restartingServer;

const PACKAGED = app.isPackaged;

// Windows shows a notification only for an app with an identity — the installer's shortcuts carry this one.
if (process.platform === 'win32') app.setAppUserModelId('sa.retm.space.lab');

/**
 * This app's own updates (D27): a newer release on the platform, verified with
 * the release keys built in (the ones that sign server bundles) — see updates.js.
 * Looked for a little after start and every six hours; downloaded and installed
 * only when someone says so.
 */
const updater = new Updater({
  fetchImpl: (url, init) => net.fetch(url, init),
  platform: platformApi({ packaged: PACKAGED }),
  current: app.getVersion(),
  keys: trustedKeys(),
  dir: path.join(app.getPath('userData'), 'updates'),
  // Which laboratory server this PC runs, for the LIGHT channel (updates.js chooseRelease): none on a
  // PC online or a client; '' on a server PC whose version cannot be read — then only the full installer.
  serverVersion: () => (isServerPc() ? installedServer(serverDataDir())?.version ?? '' : null),
});
/**
 * This app's own failures — its main process, a window that crashed, a helper
 * process that died — kept on disk and sent to the platform's error reports
 * (see error-reporter.js). Watching starts now, so a failure while starting
 * is kept too; sending starts once the app is ready, and never in the self-test.
 */
const errorReporter = new ErrorReporter({
  dir: path.join(app.getPath('userData'), 'errors'),
  fetchImpl: (url, init) => net.fetch(url, init),
  platform: platformApi({ packaged: PACKAGED }),
  context: () => ({ version: app.getVersion(), profile: store.config?.deployment?.profile ?? 'none' }),
});
watchProcess(errorReporter, { app });

const FIRST_UPDATE_CHECK_MS = 30_000;
const UPDATE_CHECK_EVERY_MS = 6 * 60 * 60_000;

/**
 * Hands an address to the system's program for it. Only ever called with an
 * address `mayOpenExternally` allowed. Replaced in the self-test, which must
 * not open a browser.
 */
let openExternal = (/** @type {string} */ url) => shell.openExternal(url);

const t = (/** @type {string} */ ar, /** @type {string} */ en) => (store.config.preferences.language === 'en' ? en : ar);

/** Whether the configuration in use has a problem at this path (see `ConfigStore.problems`). */
const broken = (/** @type {string} */ path) => store.problems().some((problem) => problem.path === path);

// ── the connector ───────────────────────────────────────────────────────────

/**
 * Where results go: the address typed for the connector, or else the API of
 * the lab this PC opens. An address the configuration rejects (plain HTTP to
 * another machine, in the installed app) is not used at all — the connector
 * shows "not set up" and the settings say why, rather than sending results
 * where they should not go.
 */
function connectorServer() {
  const { deployment, connector: settings } = store.config;
  if (broken('connector.serverUrl')) return '';
  if (settings.serverUrl) return settings.serverUrl;
  if (deployment.profile === 'standalone' || deployment.profile === 'host') return LOCAL_API;
  if (deployment.profile === 'online' && !broken('deployment.cloudUrl')) return apiFromAppUrl(deployment.cloudUrl);
  if (deployment.profile === 'client' && !deploymentBroken()) return `${deployment.host.url}/api`;
  return '';
}

/** Whether the deployment part of the configuration has any problem. */
const deploymentBroken = () => store.problems().some((problem) => problem.path.startsWith('deployment.'));

function startConnector() {
  connector?.stop();
  connector = null;
  const client = store.config.deployment.profile === 'client';
  connector = new ConnectorService({
    serverUrl: connectorServer(),
    key: store.config.connector.key,
    dataDir: path.join(app.getPath('userData'), 'connector'),
    version: app.getVersion(),
    // On a LAN client: through the gateway, with this PC's device credential,
    // over Chromium's network stack so the server's pinned certificate holds.
    ...(client ? { headers: { 'x-space-device': store.hostCredential() }, fetchImpl: /** @type {typeof fetch} */ ((url, init) => net.fetch(String(url), init)) } : {}),
  });
  connector.on('status', pushStatus);
  connector.on('log', pushStatus);
  // The copy takes nothing now (it follows the cloud again, or another PC keeps the branch's): results go online.
  connector.on('copy-following', () => {
    connectorOffCopy = true;
    retargetConnector();
  });
  const target = connectorTarget();
  if (target.via) connector.retarget(target);
  connector.start();
}


/**
 * Where the connector sends right now (D37): to the branch's copy while the
 * window shows it — this PC's own server, or the copy PC's gateway — so the
 * analysers' results and host queries keep working without the internet, and
 * to the laboratory's own API otherwise. Only a connector that sends to this
 * PC's online laboratory moves: an address typed for it is left alone.
 *
 * @returns {{ serverUrl: string, headers?: Record<string, string>, fetchImpl?: typeof fetch, via: string | null }}
 */
function connectorTarget() {
  const { deployment } = store.config;
  const primary = connectorServer();
  const home = {
    serverUrl: primary,
    via: null,
    ...(deployment.profile === 'client'
      ? { headers: { 'x-space-device': store.hostCredential() }, fetchImpl: /** @type {typeof fetch} */ ((url, init) => net.fetch(String(url), init)) }
      : {}),
  };
  if (!onCopy || connectorOffCopy || deployment.profile !== 'online' || broken('deployment.cloudUrl')) return home;
  if (!primary || primary !== apiFromAppUrl(deployment.cloudUrl)) return home;
  const target = copyTarget();
  if (!target) return home;
  return { serverUrl: target.api.localApi, headers: target.api.headers, fetchImpl: target.api.fetchImpl, via: 'copy' };
}

/** Points the running connector where `connectorTarget` says — its queue and its open lines stay as they are. */
function retargetConnector() {
  connector?.retarget(connectorTarget());
}

/** The settings window and the lab page follow the connector live — a few times a second at most. */
let statusTimer = /** @type {NodeJS.Timeout | null} */ (null);
function pushStatus() {
  if (statusTimer) return;
  statusTimer = setTimeout(() => {
    statusTimer = null;
    const status = connector?.status();
    if (status) tell('connector:status', status);
    updateTray();
  }, 250);
}

/**
 * The lab window's contents while it shows the laboratory's own page (D21) —
 * the one page besides the settings window that is told anything. Not while
 * it shows the shell's "cannot reach" page, or anything else.
 */
function labContents() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const origin = appOrigin();
  return origin && originOf(mainWindow.webContents.getURL()) === origin ? mainWindow.webContents : null;
}

/**
 * Sends to the settings page and the laboratory's page, whichever are open.
 *
 * @param {string} channel
 * @param {unknown} value
 */
function tell(channel, value) {
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send(channel, value);
  labContents()?.send(channel, value);
}

// ── the laboratory, as this PC sees it ──────────────────────────────────────

/** @type {import('./lab-connection').Connection | null} */
let labConnection = null;
let probeMisses = 0;
/** What was probed last: after a change of deployment the next look is a first look, with no notice. */
let probedTarget = '';
const PROBE_EVERY_MS = 30_000;

/**
 * Looks at the laboratory the way this PC reaches it — the cloud's address,
 * the host through its pinned connection with this PC's credential, or this
 * PC's own server's status file — and tells the person when that changes.
 * One missed probe is not an outage: unreachable needs two in a row.
 */
async function probeLab() {
  // A server being updated (or restarted to serve the network) stops on purpose; a "server problem" balloon would say otherwise.
  if (serverBusy()) return;
  const { profile, cloudUrl, host } = store.config.deployment;
  /** @type {{ ok: boolean, status?: number } | null} */
  let probe = null;
  let status = null;
  const reach = async (/** @type {() => Promise<Response>} */ call) => {
    try {
      const response = await call();
      return { ok: true, status: response.status };
    } catch {
      return { ok: false };
    }
  };
  if (profile === 'online' && cloudUrl) {
    probe = await reach(() => net.fetch(cloudUrl, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(10_000) }));
  } else if (profile === 'client' && host?.url) {
    probe = await reach(() => net.fetch(`${host.url}/api/health`, { headers: { 'x-space-device': store.hostCredential() }, signal: AbortSignal.timeout(10_000) }));
  } else if (profile === 'standalone' || profile === 'host') {
    try {
      status = JSON.parse(fs.readFileSync(path.join(serverDataDir(), 'status.json'), 'utf8'));
    } catch {
      status = null;
    }
  }
  const target = `${profile}|${cloudUrl}|${host?.url ?? ''}`;
  if (target !== probedTarget) {
    probedTarget = target;
    labConnection = null;
    probeMisses = 0;
  }
  const next = connectionState({ profile, probe, status });
  if (next.state === 'unreachable' && ++probeMisses < 2 && labConnection) return;
  if (next.state !== 'unreachable') probeMisses = 0;
  const language = store.config.preferences.language === 'en' ? 'en' : 'ar';
  for (const notice of connectionNotices(labConnection, next)) {
    tray?.displayBalloon?.({ title: 'Space Lab', content: say(notice.kind, language), iconType: notice.level === 'error' ? 'error' : notice.level === 'warning' ? 'warning' : 'info' });
  }
  labConnection = next;
  tell('lab:connection', connectionView());
  updateTray();
  if (profile === 'online' && copyTarget()) await followCloud(next.state === 'unreachable' ? 'unreachable' : 'reachable');
}

/** The connection as the settings window and the lab page show it, in both languages. */
function connectionView() {
  return labConnection ? { ...labConnection, onCopy, label: { ar: describeConnection(labConnection, 'ar'), en: describeConnection(labConnection, 'en') } } : null;
}

// ── the branch copy (D37) ───────────────────────────────────────────────────

/** Whether this PC holds a branch copy of the online laboratory it shows. */
const copyHere = () => store.config.deployment.profile === 'online' && serverInstalled() && readCopySettings(serverDataDir()) !== null;

/** Whether this online PC is paired with the PC of its branch that holds the copy (D37 step 3). */
const copyPaired = () => {
  const { profile, host } = store.config.deployment;
  return profile === 'online' && host.copy === true && !!host.url && !!store.hostCredential();
};

/**
 * Where this PC reaches its branch's copy: on this PC, or on the branch's
 * copy PC through that PC's gateway — its certificate pinned at pairing, with
 * this PC's device credential, which the gateway turns into the paired PC's
 * id the copy accepts (`fromBranch` in the lab API). Null when it has neither.
 *
 * @returns {{ where: 'here' | 'paired', api: { localApi: string, fetchImpl?: typeof fetch, headers?: Record<string, string> } } | null}
 */
function copyTarget() {
  if (copyHere()) return { where: 'here', api: { localApi: LOCAL_API } };
  if (!copyPaired()) return null;
  const { host } = store.config.deployment;
  return {
    where: 'paired',
    api: {
      localApi: `${host.url}/api`,
      fetchImpl: /** @type {typeof fetch} */ ((url, init) => net.fetch(String(url), init)),
      headers: { 'x-space-device': store.hostCredential() },
    },
  };
}

/** The copy's page while the window shows it: this PC's served build, or the copy PC's gateway. */
let copyPage = '';
/** Said once per return of the cloud while the window shows the copy. */
let toldCloudBack = false;

/**
 * After a look at the cloud: the window moves to the copy when the cloud is
 * gone, and a copy left working on its own is brought back once the window
 * shows the cloud again (branch-copy.js) — the same on the copy's PC and on
 * the branch's other PCs.
 *
 * @param {'reachable' | 'unreachable'} cloud
 */
async function followCloud(cloud) {
  const target = copyTarget();
  if (!target) return;
  const view = await copyCall(target.api, 'GET');
  const decision = copyDecision({ cloud, onCopy, view });
  if (cloud === 'unreachable') toldCloudBack = false;
  if (decision === 'move') await moveToCopy();
  else if (decision === 'finish') await copyCall(target.api, 'POST', '/finish', 150_000);
  else if (decision === 'tell' && !toldCloudBack) {
    toldCloudBack = true;
    tray?.displayBalloon?.({
      title: 'Space Lab',
      content: t('رجع الإنترنت. شغل الفرع بيتبعت للمعمل أونلاين — اضغط «الرجوع للأونلاين» لما تخلص اللي بتعمله.', 'The internet is back. The branch’s work is being sent online — press “Back online” when you are done with what you are doing.'),
      iconType: 'info',
    });
  }
}

/** @type {Promise<boolean> | null} */
let movingToCopy = null;

/**
 * Shows the copy: it is told the cloud is gone (it checks for itself, and
 * refuses when the cloud answers IT — then this PC's own line is the problem,
 * and the window says the laboratory cannot be reached), and the window loads
 * it — on the copy's PC the server's own lab build served on 127.0.0.1, on the
 * branch's other PCs the copy PC's gateway — a sign-in with the same
 * passwords as online.
 *
 * @returns {Promise<boolean>} whether the window shows the copy now
 */
function moveToCopy() {
  movingToCopy ??= (async () => {
    if (onCopy) return true;
    const target = copyTarget();
    if (!target) return false;
    const went = await copyCall(target.api, 'POST', '/offline', 20_000);
    if (!went?.ok) return false;
    let page;
    if (target.where === 'here') {
      const root = [serverLabBuild(serverDataDir()), bundledLabBuild()].find((dir) => typeof dir === 'string' && fs.existsSync(path.join(dir, 'index.html')));
      if (!root) return false;
      try {
        offline ??= await serveBuild(root, { apiOrigin: LOCAL_API });
      } catch {
        return false;
      }
      page = offline.url;
    } else {
      await syncDeviceCookie();
      page = `${store.config.deployment.host.url}/`;
    }
    copyPage = page;
    onCopy = true;
    toldCloudBack = false;
    connectorOffCopy = false;
    retargetConnector();
    tray?.displayBalloon?.({
      title: 'Space Lab',
      content: t('الإنترنت مفصول: كمّل شغلك على نسخة الفرع. كل اللي هيتعمل هيتبعت للمعمل أونلاين أول ما النت يرجع.', 'No internet: carry on on the branch’s copy. Everything done here goes online as soon as the internet is back.'),
      iconType: 'warning',
    });
    if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(page).catch(() => undefined);
    tell('lab:connection', connectionView());
    updateTray();
    return true;
  })().finally(() => {
    movingToCopy = null;
  });
  return movingToCopy;
}

/**
 * Back online: the copy sends what is left and follows the cloud again (it
 * refuses while the cloud does not answer it, or something is still waiting —
 * then the window stays, and nothing is lost), and the window shows the cloud.
 * From any PC of the branch: the copy stops being written to, so the others'
 * banners offer the way back too.
 *
 * @returns {Promise<{ ok: boolean, reason?: string, pending?: number }>}
 */
async function returnToCloud() {
  if (!onCopy) return { ok: true };
  const target = copyTarget();
  const finished = target ? await copyCall(target.api, 'POST', '/finish', 150_000) : null;
  if (!finished?.ok) return { ok: false, reason: finished?.reason ?? 'no-answer', ...(finished?.pending ? { pending: finished.pending } : {}) };
  onCopy = false;
  copyPage = '';
  retargetConnector();
  const { cloudUrl } = store.config.deployment;
  if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(cloudUrl).catch(() => undefined);
  tell('lab:connection', connectionView());
  updateTray();
  return { ok: true };
}

// ── the dashboard window ────────────────────────────────────────────────────

/**
 * What the window opens, or null when the configuration does not say — a
 * fresh install, or a deployment with a problem. Null opens the settings; it
 * never falls back to some other laboratory.
 */
async function dashboardUrl() {
  const { profile, cloudUrl, host } = store.config.deployment;
  if (deploymentBroken()) return null;
  // A LAN host is the server too: its own window opens the lab on this PC — the
  // server's own build first, so its screens are always its API's version (M1);
  // the one bundled in this app only when the server carries none.
  if (profile === 'standalone' || profile === 'host') {
    if (!offline) {
      const candidates = [serverLabBuild(serverDataDir()), bundledLabBuild()].filter((dir) => typeof dir === 'string');
      const root = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
      if (!root) return null;
      // Throws PORT_IN_USE rather than moving: see offline-server.js.
      offline = await serveBuild(root, { apiOrigin: LOCAL_API });
    }
    return offline.url;
  }
  if (profile === 'online') return cloudUrl;
  // The laboratory server's gateway serves the lab; its certificate is pinned.
  if (profile === 'client') return `${host.url}/`;
  return null;
}

/**
 * The one origin the lab window may show: the cloud address's, the bundled
 * build's on this PC, or the paired laboratory server's. Null when the
 * configuration names none — then the window may go nowhere at all.
 */
function appOrigin() {
  const { profile, cloudUrl, host } = store.config.deployment;
  if (deploymentBroken()) return null;
  if (profile === 'standalone' || profile === 'host') return offline ? originOf(offline.url) : null;
  // While the branch works on its copy (D37), the copy's page is the laboratory's — and the cloud is not shown.
  if (profile === 'online') return onCopy && copyPage ? originOf(copyPage) : originOf(cloudUrl);
  if (profile === 'client') return originOf(host.url);
  return null;
}

/** The paired server's host name — a client's laboratory server, or an online PC's branch copy — as Chromium names it to the certificate check. */
const pinnedHostname = () => {
  const { profile, host } = store.config.deployment;
  if (!host.url || !(profile === 'client' || (profile === 'online' && host.copy === true))) return null;
  try {
    return new URL(host.url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
};

/**
 * Certificates: Chromium's own judgement everywhere, except the paired
 * laboratory server's name, where only the key pinned at pairing is accepted —
 * no certificate authority vouches for it, and a different key there means
 * another machine, whatever its certificate says.
 *
 * @param {Electron.Session} target
 */
function pinLaboratoryServer(target) {
  target.setCertificateVerifyProc((request, callback) => {
    let fingerprint = null;
    try {
      fingerprint = spkiFingerprint(request.certificate.data);
    } catch {
      // unreadable: refused if it is the paired server's name
    }
    callback(pinDecision({ hostname: request.hostname, fingerprint, pinnedHostname: pinnedHostname(), pinnedFingerprint: store.config.deployment.host.fingerprint }));
  });
}

/**
 * The device credential, as a cookie only the paired server's origin gets —
 * HttpOnly, so no page can read it. Removed when this PC stops being a client
 * (or, online, stops being paired with its branch's copy).
 */
async function syncDeviceCookie() {
  const { profile, host } = store.config.deployment;
  const cookies = session.defaultSession.cookies;
  const credential = store.hostCredential();
  const paired = profile === 'client' || (profile === 'online' && host.copy === true);
  if (paired && host.url && credential) {
    await cookies.set({
      url: host.url,
      name: 'space_device',
      value: encodeURIComponent(credential),
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
      expirationDate: Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600,
    });
  } else if (host.url) {
    await cookies.remove(host.url, 'space_device').catch(() => undefined);
  }
}

/** Whether the laboratory server on this PC answers at all (a 503 still counts: it is running). */
async function localServerAnswers() {
  try {
    await fetch(`${LOCAL_API}/health`, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}

/** How long a server PC waits for its laboratory server to answer once it is starting. */
const SERVER_START_WAIT_MS = 180_000;
/** @type {Promise<boolean> | null} One bring-up at a time: the start-up, the tray and a second launch may all ask. */
let bringingUp = null;

/**
 * A server PC opens its laboratory only once its server answers (D25). A
 * stopped service is started — as the person at the PC, which the installer
 * allows; an install from before that asks Windows once, and is granted it
 * then — and one Windows is still starting after the PC came up is waited
 * for, while the window says so. False when there is no server to start, or
 * it did not answer in time. Never in the self-test, which touches no service.
 *
 * @param {BrowserWindow} window
 * @returns {Promise<boolean>}
 */
function bringUpLocalServer(window) {
  // An update stops and starts the service itself: starting it in between would run the old version on the new files.
  if (SELF_TEST || serverBusy()) return Promise.resolve(false);
  bringingUp ??= (async () => {
    const state = serviceState();
    if (state === 'missing' || state === 'unknown') return false;
    const ar = store.config.preferences.language !== 'en';
    window.show();
    await window.loadURL(dataUrl(startingPage({ ar }))).catch(() => undefined);
    if (state === 'stopped' && startService() === 'denied') {
      const sddl = serviceSddl();
      if (sddl) await runElevated('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', grantAndStartScript(sddl)]);
    }
    for (const deadline = Date.now() + SERVER_START_WAIT_MS; Date.now() < deadline; ) {
      if (await localServerAnswers()) return true;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    return false;
  })().finally(() => {
    bringingUp = null;
  });
  return bringingUp;
}

/** @param {'port-busy' | 'server-down'} reason @param {string} url */
function explain(reason, url) {
  const ar = store.config.preferences.language !== 'en';
  return mainWindow?.loadURL(dataUrl(unreachablePage({ url, why: '', ar, reason })));
}

async function openDashboard() {
  /** @type {string | null} */
  let url = null;
  /** @type {'port-busy' | null} */
  let failure = null;
  try {
    url = await dashboardUrl();
  } catch (error) {
    if (/** @type {any} */ (error).code === 'PORT_IN_USE') failure = 'port-busy';
  }
  if (!url && !failure) {
    // Nothing to open yet: the first run starts at the settings.
    openSettings();
    return;
  }
  // A branch server (D40) that holds nothing yet: nobody can sign in there until its first snapshot
  // brings the main's users — the setup window, where it is linked and registered, is where to go.
  if (!failure && (await branchWaitingForMain())) {
    openSettings();
    return;
  }
  createMainWindow();
  const window = /** @type {BrowserWindow} */ (mainWindow);
  if (serverUpdate.state === 'updating') {
    // The laboratory opens again by itself when the update ends.
    await showUpdatingServer(window);
  } else if (failure) {
    await explain(failure, `http://127.0.0.1:${STANDALONE_PORT}/`)?.catch(() => undefined);
  } else if (
    ['standalone', 'host'].includes(String(store.config.deployment.profile)) &&
    !(await localServerAnswers()) &&
    !(await bringUpLocalServer(window))
  ) {
    // Not there, or it would not start: the page would load (it is served by
    // this app) and then fail at every request — say what is wrong instead.
    await explain('server-down', /** @type {string} */ (url))?.catch(() => undefined);
  } else {
    try {
      await window.loadURL(/** @type {string} */ (url));
    } catch {
      // `did-fail-load` has already put up the page that says so.
    }
  }
  window.show();
}

function createMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 900,
      minHeight: 600,
      icon: ICON,
      title: 'Space Lab',
      show: false,
      autoHideMenuBar: true,
      // The lab page's bridge to this PC (D21). The main process answers it for
      // the laboratory's own origin only; windows the page opens get none.
      webPreferences: webPreferences({ packaged: PACKAGED, preload: LAB_PRELOAD }),
    });
    // The origin is read at each navigation, not now: switching profiles
    // reloads this same window.
    guardContents(mainWindow.webContents, {
      appOrigin,
      openExternal: (target) => openExternal(target),
      packaged: PACKAGED,
      onBlockedRedirect: (target) => {
        const ar = store.config.preferences.language !== 'en';
        void mainWindow?.loadURL(dataUrl(unreachablePage({ url: target, why: '', ar, reason: 'redirected' })));
      },
    });
    mainWindow.once('ready-to-show', () => mainWindow?.show());
    mainWindow.on('close', (event) => {
      if (quitting) return;
      // The connector keeps running: the window only hides.
      event.preventDefault();
      mainWindow?.hide();
      if (!toldAboutTray && tray) {
        toldAboutTray = true;
        tray.displayBalloon?.({
          title: 'Space Lab',
          content: t('البرنامج ما زال يعمل ويستقبل نتائج الأجهزة. للخروج: من الأيقونة بجوار الساعة.', 'Still running and receiving analyser results. Quit from the icon by the clock.'),
          iconType: 'info',
        });
      }
    });
    mainWindow.webContents.on('did-fail-load', (_event, code, description, failedUrl, isMainFrame) => {
      // -3 is a load aborted by another navigation; a frame inside the page
      // failing is the page's business, not a reason to replace it.
      if (code === -3 || !isMainFrame) return;
      const ar = store.config.preferences.language !== 'en';
      const unreachable = () => void mainWindow?.loadURL(dataUrl(unreachablePage({ url: failedUrl, why: description, ar })));
      // The cloud did not load, and this PC holds the branch's copy (D37): the branch works on it.
      if (!onCopy && copyTarget() && originOf(failedUrl) === originOf(store.config.deployment.cloudUrl)) {
        void moveToCopy().then((moved) => moved || unreachable());
        return;
      }
      unreachable();
    });
  }
}

// ── the settings window ─────────────────────────────────────────────────────

/**
 * This PC: the lab page's screen while the laboratory's own page is showing
 * (D21) — signed out, the lab app shows its sign-in, which leads there too.
 * Otherwise (a fresh install, a laboratory that cannot be reached) the
 * settings window, which is what can still be done then.
 */
function openThisPc() {
  const origin = appOrigin();
  if (!mainWindow || mainWindow.isDestroyed() || !origin || !labContents()) {
    openSettings();
    return;
  }
  void mainWindow.loadURL(`${origin}/this-pc`).catch(() => undefined);
  // The self-test's windows stay hidden.
  if (SELF_TEST) return;
  mainWindow.show();
  mainWindow.focus();
}

/**
 * The shell's own window: the first run, installing the server, and reaching
 * a laboratory at all — the lab app's `/setup`, from the build bundled with
 * this app (D22). A copy with no bundled build says so rather than opening a
 * blank window.
 */
function openSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  if (!bundledLabBuild()) {
    void dialog.showMessageBox({
      type: 'error',
      title: 'Space Lab',
      message: t('شاشات البرنامج غير موجودة في هذه النسخة.', 'This copy of the app is missing its screens.'),
      detail: PACKAGED
        ? t('أعد تثبيت Space Lab.', 'Install Space Lab again.')
        : 'npx ng build lab, then npm run bundle:lab in desktop/.',
    });
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 720,
    minHeight: 560,
    icon: ICON,
    title: t('إعداد هذا الكمبيوتر', 'Set up this PC'),
    autoHideMenuBar: true,
    webPreferences: webPreferences({ packaged: PACKAGED, preload: SETTINGS_PRELOAD }),
  });
  // The page's own <title> is the lab app's; the window keeps saying what it is.
  settingsWindow.on('page-title-updated', (event) => event.preventDefault());
  // The app's own pages and nowhere else — they may reload themselves (the lab
  // app changes language by reloading); no laboratory's origin is this window's.
  guardContents(settingsWindow.webContents, { appOrigin: () => APP_ORIGIN, openExternal: (target) => openExternal(target), packaged: PACKAGED });
  void settingsWindow.loadURL(SETTINGS_URL);
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

// ── the tray ────────────────────────────────────────────────────────────────

const STATE_WORDS = {
  online: ['متصل بالسيرفر', 'Connected'],
  offline: ['لا يصل للسيرفر', 'Server unreachable'],
  unauthorized: ['المفتاح مرفوض', 'Key refused'],
  unpaid: ['الخدمة غير مفعّلة', 'Not in the plan'],
  'not-configured': ['لم يُضبط بعد', 'Not set up'],
  starting: ['يبدأ…', 'Starting…'],
  stopped: ['متوقف', 'Stopped'],
};

function updateTray() {
  if (!tray) return;
  const status = connector?.status();
  const words = STATE_WORDS[status?.state ?? 'stopped'] ?? [status?.state, status?.state];
  const waiting = status?.queue ? ` · ${status.queue} ${t('في الانتظار', 'waiting')}` : '';
  const lab = labConnection ? describeConnection(labConnection, store.config.preferences.language === 'en' ? 'en' : 'ar') : '';
  // Windows cuts a tray tooltip at 127 characters.
  tray.setToolTip(`Space Lab — ${lab ? `${lab} · ` : ''}${t('الأجهزة', 'Analysers')}: ${t(words[0], words[1])}${waiting}`.slice(0, 127));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('فتح المعمل', 'Open the lab'), click: () => void openDashboard() },
      { label: t('هذا الجهاز', 'This PC'), click: openThisPc },
      { type: 'separator' },
      ...(lab ? [{ label: `${t('المعمل', 'Laboratory')}: ${lab}`, enabled: false }] : []),
      ...(onCopy
        ? [
            { label: t('شغال على نسخة الفرع (بدون إنترنت)', 'Working on the branch’s copy (no internet)'), enabled: false },
            { label: t('الرجوع للأونلاين', 'Back online'), click: () => void backOnlineFromTray() },
          ]
        : []),
      { label: `${t('الأجهزة', 'Analysers')}: ${t(words[0], words[1])}${waiting}`, enabled: false },
      ...(status?.instruments ?? []).map((i) => ({ label: `${i.name} — ${i.state}`, enabled: false })),
      { type: 'separator' },
      updateMenuItem(),
      ...serverUpdateMenuItems(),
      { type: 'separator' },
      {
        label: t('خروج (يوقف استقبال النتائج)', 'Quit (stops receiving results)'),
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

/** The tray's update line: what the update is doing, or a way to look for one. @returns {Electron.MenuItemConstructorOptions} */
function updateMenuItem() {
  const { state, release, progress } = updater.status();
  const version = release?.version ?? '';
  switch (state) {
    case 'available':
      return { label: t(`تحديث إلى الإصدار ${version}…`, `Update to version ${version}…`), click: () => void promptUpdate() };
    case 'downloading': {
      const percent = progress ? Math.floor((progress.received * 100) / progress.total) : 0;
      return { label: t(`يُنزَّل التحديث ${version}… ${percent}%`, `Downloading update ${version}… ${percent}%`), enabled: false };
    }
    case 'ready':
      return { label: t(`تثبيت التحديث ${version}…`, `Install update ${version}…`), click: () => void installUpdate(null) };
    case 'checking':
      return { label: t('يبحث عن تحديثات…', 'Looking for updates…'), enabled: false };
    default:
      return { label: t('البحث عن تحديثات', 'Check for updates'), click: () => void promptUpdate({ told: true }) };
  }
}

/** The tray's server line (D29), on a server PC whose app carries a newer server. @returns {Electron.MenuItemConstructorOptions[]} */
function serverUpdateMenuItems() {
  switch (serverUpdate.state) {
    case 'available':
      return [{ label: t(`تحديث سيرفر المعمل إلى الإصدار ${serverUpdate.bundled}…`, `Update the laboratory server to ${serverUpdate.bundled}…`), click: () => void applyServerUpdate(null) }];
    case 'updating':
      return [{ label: t('يجري تحديث سيرفر المعمل…', 'Updating the laboratory server…'), enabled: false }];
    default:
      return [];
  }
}

/** "Back online" from the tray: said in a balloon when the copy cannot go back yet. */
async function backOnlineFromTray() {
  const result = await returnToCloud();
  if (result.ok) return;
  const why =
    result.reason === 'unreachable'
      ? t('لسه مفيش إنترنت.', 'There is no internet yet.')
      : result.reason === 'pending'
        ? t(`لسه ${result.pending ?? ''} تغيير بيتبعت.`, `${result.pending ?? ''} changes are still being sent.`)
        : t('النسخة ما ردتش.', 'The copy did not answer.');
  tray?.displayBalloon?.({ title: 'Space Lab', content: `${t('لسه مش ممكن نرجع للأونلاين:', 'Cannot go back online yet:')} ${why}`, iconType: 'warning' });
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.on('click', () => void openDashboard());
  updateTray();
}

function createMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Space Lab',
        submenu: [
          { label: t('هذا الجهاز', 'This PC'), accelerator: 'CmdOrCtrl+,', click: openThisPc },
          { label: t('إعداد هذا الكمبيوتر', 'Set up this PC'), click: openSettings },
          { role: 'reload' },
          { role: 'forceReload' },
          { type: 'separator' },
          {
            label: t('خروج', 'Quit'),
            accelerator: 'CmdOrCtrl+Q',
            click: () => {
              quitting = true;
              app.quit();
            },
          },
        ],
      },
      { role: 'editMenu' },
      {
        label: t('عرض', 'View'),
        submenu: /** @type {Electron.MenuItemConstructorOptions[]} */ ([
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'resetZoom' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          // A developer's tool: the installed app has none (see webPreferences()).
          ...(PACKAGED ? [] : [{ role: 'toggleDevTools' }]),
        ]),
      },
    ]),
  );
}

// ── what the settings window and the lab page may ask ───────────────────────

/**
 * Registers an answer for the settings page — and, with `lab`, for the
 * laboratory's own page in the lab window too (D21). A message from any other
 * frame, window or page is refused before it is read.
 *
 * Installing the server is never answered to the lab page: it happens before
 * there is a laboratory page to ask.
 *
 * @param {string} channel
 * @param {(event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown} listener
 * @param {{ lab?: boolean }} [options]
 */
function answer(channel, listener, { lab = false } = {}) {
  ipcMain.handle(channel, (event, ...args) => {
    const allowed = isFromPage(event, settingsWindow, APP_ORIGIN) || (lab && isFromLab(event, mainWindow, appOrigin()));
    if (!allowed) throw new Error(`${channel} is not available to this page`);
    return listener(event, ...args);
  });
}

/** Whether an answered message came from the lab page rather than the settings page. */
const fromLab = (/** @type {Electron.IpcMainInvokeEvent} */ event) => !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents;

/** The window that asked: a dialog belongs to it. */
const ownerOf = (/** @type {Electron.IpcMainInvokeEvent} */ event) => BrowserWindow.fromWebContents(event.sender) ?? null;

/**
 * Shows a secret the lab page asked for — a temporary password, a pairing
 * code — in this process's own dialog instead of handing it to the page: a
 * script in the page, the laboratory's or anybody's, never holds it. "Copy"
 * puts it on the clipboard for the person to paste where it belongs.
 * Replaced in the self-test, which cannot click.
 */
let showSecret = async (/** @type {BrowserWindow | null} */ owner, /** @type {{ message: string, secret: string, detail: string }} */ { message, secret, detail }) => {
  /** @type {Electron.MessageBoxOptions} */
  const options = {
    type: 'info',
    title: 'Space Lab',
    buttons: [t('نسخ وإغلاق', 'Copy and close'), t('إغلاق', 'Close')],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
    message,
    detail: `${secret}\n\n${detail}`,
  };
  const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
  if (response === 0) clipboard.writeText(secret);
};

/**
 * A Space Link code with its QR (D38), in a small window of this process's own:
 * the page is built by link-code-window.js (no script, CSP `default-src 'none'`),
 * shown from a `data:` URL with no bridge, no navigation and no popups. Resolves
 * when it is closed. Replaceable like `showSecret`.
 */
let showLinkCode = async (
  /** @type {BrowserWindow | null} */ owner,
  /** @type {{ address: string, code: string, qr: { size: number, path: string } }} */ { address, code, qr },
) => {
  const win = new BrowserWindow({
    ...(owner ? { parent: owner, modal: true } : {}),
    width: 440,
    height: 620,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    title: 'Space Lab',
    show: false,
    webPreferences: webPreferences({ packaged: PACKAGED }),
  });
  win.setMenuBarVisibility(false);
  win.webContents.on('will-frame-navigate', (details) => details.preventDefault());
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.once('ready-to-show', () => win.show());
  const closed = new Promise((resolve) => win.once('closed', resolve));
  const html = linkCodePage({ language: store.config.preferences.language === 'en' ? 'en' : 'ar', address, code, qr });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await closed;
};

const publicSettings = () => ({ ...store.public(), suggestedServer: apiFromAppUrl(store.config.deployment.cloudUrl) });

answer('settings:get', () => publicSettings(), { lab: true });

/**
 * Saves the settings window's form: what this PC is, and the language. Only
 * what the form sends is saved — the connector and how the app starts are set
 * from the lab page now (D21), and a form that does not send them must not
 * blank them. The deployment (what this PC is, and which laboratory it opens)
 * changes only once the person has confirmed it in a dialog this process
 * shows — a window cannot answer that dialog for them.
 *
 * Returns the settings as saved, the problems that stopped any part from
 * saving, and what became of a deployment change: `unchanged`, `changed` or
 * `cancelled`.
 */
answer('settings:save', async (_event, input) => {
  const before = structuredClone(store.config);
  /** @type {import('./config/schema').Problem[]} */
  const problems = [];
  const attempt = (/** @type {() => unknown} */ save) => collect(problems, save);

  attempt(() =>
    store.savePreferences({
      language: input?.language === 'en' ? 'en' : 'ar',
      ...(typeof input?.openAtLogin === 'boolean' ? { openAtLogin: input.openAtLogin } : {}),
      ...(typeof input?.startHidden === 'boolean' ? { startHidden: input.startHidden } : {}),
    }),
  );
  // A blank key field keeps the saved key: it is never sent to the window.
  if (input?.serverUrl !== undefined || input?.connectorKey !== undefined) {
    attempt(() => store.saveConnector({ serverUrl: String(input?.serverUrl ?? ''), key: typeof input?.connectorKey === 'string' ? input.connectorKey : '' }));
  }

  const next = {
    profile: PROFILES.includes(input?.profile) ? input.profile : before.deployment.profile,
    cloudUrl: input?.cloudUrl === undefined ? before.deployment.cloudUrl : normalizeUrl(input.cloudUrl),
  };
  /** @type {'unchanged' | 'changed' | 'cancelled'} */
  let deployment = 'unchanged';
  if (next.profile !== before.deployment.profile || next.cloudUrl !== before.deployment.cloudUrl) {
    // Setting up a fresh install, or editing an address the window does not
    // use, replaces nothing — only a change to what the window opens asks.
    const replaces = before.deployment.profile !== null && (next.profile !== before.deployment.profile || next.profile === 'online');
    if (!replaces || (await confirmDeploymentChange(before.deployment, next))) {
      const count = problems.length;
      attempt(() => store.changeDeployment(next));
      deployment = problems.length === count ? 'changed' : 'unchanged';
    } else {
      deployment = 'cancelled';
    }
  }

  await afterSave(before, deployment);
  return { ...publicSettings(), saveProblems: problems, deployment };
});

/**
 * What follows a save, from either page: the login item; the connector
 * restarted when its server or key — or the deployment it follows — changed;
 * after a change of deployment, the device cookie, the local build and the
 * window; the menus in a new language.
 *
 * @param {import('./config/schema').Config} before the configuration before the save
 * @param {'unchanged' | 'changed' | 'cancelled'} deployment
 */
async function afterSave(before, deployment) {
  const after = store.config;
  app.setLoginItemSettings({ openAtLogin: after.preferences.openAtLogin, args: after.preferences.startHidden ? ['--hidden'] : [] });
  if (
    after.connector.serverUrl !== before.connector.serverUrl ||
    after.connector.key !== before.connector.key ||
    after.deployment.profile !== before.deployment.profile ||
    after.deployment.cloudUrl !== before.deployment.cloudUrl
  ) {
    startConnector();
  }
  if (deployment === 'changed') {
    await syncDeviceCookie();
    if (after.deployment.profile !== 'standalone' && after.deployment.profile !== 'host') {
      offline?.close();
      offline = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      const url = await dashboardUrl().catch(() => null);
      if (url) await mainWindow.loadURL(url).catch(() => undefined);
    }
  }
  if (after.preferences.language !== before.preferences.language) {
    createMenu();
    updateTray();
  }
}

/**
 * Runs a store write and collects what the configuration refused, rather
 * than throwing it at the page.
 *
 * @param {import('./config/schema').Problem[]} problems
 * @param {() => unknown} save
 */
function collect(problems, save) {
  try {
    save();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    problems.push(...error.problems);
  }
}

/**
 * The connector's server and key, from the lab page's connector screen. A
 * blank key keeps the saved one (no page ever sees it). A different server is
 * where the analysers' results will go from now on, so — like a change of
 * what the window opens — the person confirms it in this process's own dialog
 * first: a script in a page cannot send the results elsewhere on its own.
 */
answer(
  'connector:save',
  async (event, input) => {
    const before = structuredClone(store.config);
    const serverUrl = normalizeUrl(input?.serverUrl);
    if (serverUrl !== before.connector.serverUrl && !(await confirmResultsServer(before.connector.serverUrl, serverUrl, ownerOf(event)))) {
      return { ...publicSettings(), saveProblems: [], saved: 'cancelled' };
    }
    /** @type {import('./config/schema').Problem[]} */
    const problems = [];
    collect(problems, () => store.saveConnector({ serverUrl, key: typeof input?.key === 'string' ? input.key : '' }));
    await afterSave(before, 'unchanged');
    return { ...publicSettings(), saveProblems: problems, saved: problems.length ? 'refused' : 'saved' };
  },
  { lab: true },
);

/** Starting with Windows, starting hidden, and the language of the tray and menus — from the lab page. */
answer(
  'preferences:save',
  async (_event, input) => {
    const before = structuredClone(store.config);
    /** @type {Record<string, unknown>} */
    const changes = {};
    if (typeof input?.openAtLogin === 'boolean') changes.openAtLogin = input.openAtLogin;
    if (typeof input?.startHidden === 'boolean') changes.startHidden = input.startHidden;
    if (input?.language === 'ar' || input?.language === 'en') changes.language = input.language;
    /** @type {import('./config/schema').Problem[]} */
    const problems = [];
    collect(problems, () => store.savePreferences(changes));
    await afterSave(before, 'unchanged');
    return { ...publicSettings(), saveProblems: problems };
  },
  { lab: true },
);

// ── Printing straight to a printer (D31) ──────────────────────────────────────
// The printers on this PC, the one chosen for each kind of job, and a job sent
// to it with no dialog. A printer's name is no secret, and what prints is the
// page the lab window laid out itself: nothing is fetched or opened for it.

/** This PC's printers, by the name the spooler knows and the name people know. */
answer('printers:list', async (event) => describePrinters(await event.sender.getPrintersAsync()), { lab: true });

/** The printer each kind of job goes to ('' = the print dialog), from the lab page. */
answer(
  'printers:save',
  async (_event, input) => {
    const before = structuredClone(store.config);
    /** @type {import('./config/schema').Problem[]} */
    const problems = [];
    collect(problems, () => store.savePreferences({ printers: cleanPrinters(input) }));
    await afterSave(before, 'unchanged');
    return { ...publicSettings(), saveProblems: problems };
  },
  { lab: true },
);

/**
 * Prints the lab window — the job `@space/core-print` has laid out and is
 * showing for print — on the printer chosen for its kind, with no dialog.
 * `{ printed: false, reason }` sends the page to its dialog instead: `ask`
 * (none chosen), `missing` (the printer chosen is not installed any more),
 * `failed` (the printer refused it), `unknown-kind`.
 */
answer(
  'print:job',
  async (event, job) => {
    // Only the lab window has jobs; the settings page prints through its dialog.
    if (!fromLab(event)) return { printed: false, reason: 'not-lab' };
    const target = route(store.config.preferences.printers, job?.kind, await event.sender.getPrintersAsync());
    if ('reason' in target) return { printed: false, ...target };
    const printer = target.printer;
    return new Promise((resolve) => {
      event.sender.print(printOptions(printer, job?.page), (success, failureReason) => {
        if (success) resolve({ printed: true, printer });
        else resolve({ printed: false, reason: 'failed', printer, error: String(failureReason || '') });
      });
    });
  },
  { lab: true },
);

/**
 * What this PC is, from the lab page: the laboratory online at an address, or
 * this PC its server (on its own, or for the laboratory's network). Asks first
 * in this process's own dialog, as every change of what the window opens does
 * (D3). Becoming a client is `host:pair`, which proves the server first. Becoming
 * a server where none is installed opens the settings window's installation
 * instead: until it is installed there is nothing for the window to open.
 */
answer(
  'deployment:change',
  async (event, input) => {
    const before = structuredClone(store.config);
    const profile = /** @type {'online' | 'standalone' | 'host' | null} */ (['online', 'standalone', 'host'].includes(input?.profile) ? input.profile : null);
    if (!profile) return { ok: false, reason: 'bad-profile' };
    if (profile !== 'online' && !serverInstalled()) {
      openSettings();
      return { ok: false, reason: 'not-installed' };
    }
    const next = { ...before.deployment, profile, cloudUrl: profile === 'online' ? normalizeUrl(input?.cloudUrl) : before.deployment.cloudUrl };
    if (next.profile === before.deployment.profile && next.cloudUrl === before.deployment.cloudUrl) return { ok: true, deployment: 'unchanged', settings: publicSettings() };
    if (!(await confirmDeploymentChange(before.deployment, next, ownerOf(event)))) return { ok: false, reason: 'cancelled' };
    /** @type {import('./config/schema').Problem[]} */
    const problems = [];
    collect(problems, () => store.changeDeployment({ profile: next.profile, cloudUrl: next.cloudUrl }));
    if (problems.length) return { ok: false, reason: 'invalid', problems };
    await afterSave(before, 'changed');
    return { ok: true, deployment: 'changed', settings: publicSettings() };
  },
  { lab: true },
);

/**
 * Asks before the analysers' results go to another server. Replaced in the
 * self-test, which cannot click.
 *
 * @param {string} from the connector's server as saved ('' = worked out from the laboratory)
 * @param {string} to the one asked for
 * @param {BrowserWindow | null} owner
 */
let confirmResultsServer = async (from, to, owner) => {
  const name = (/** @type {string} */ url) => url || `${t('من عنوان المعمل', 'From the laboratory’s address')} (${connectorServer() || '—'})`;
  /** @type {Electron.MessageBoxOptions} */
  const options = {
    type: 'warning',
    title: 'Space Lab',
    buttons: [t('تغيير', 'Change'), t('إلغاء', 'Cancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message: t('إرسال نتائج الأجهزة إلى سيرفر آخر؟', 'Send the analysers’ results to another server?'),
    detail: [
      `${t('من', 'From')}: ${name(from)}`,
      `${t('إلى', 'To')}: ${to || t('من عنوان المعمل', 'From the laboratory’s address')}`,
      '',
      t('كل نتيجة تصل من الأجهزة بعد الآن تُرسل إلى هذا العنوان.', 'Every result the analysers send from now on goes to this address.'),
    ].join('\n'),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
  return response === 0;
};

/**
 * Asks before this PC starts showing a different laboratory's data. The
 * dialog belongs to this process, so nothing in a window can answer it.
 * Replaced in the self-test, which cannot click.
 *
 * @param {import('./config/schema').Deployment} from
 * @param {import('./config/schema').Deployment} to
 * @param {BrowserWindow | null} [asker] the window that asked; the settings window when not said
 */
let confirmDeploymentChange = async (from, to, asker) => {
  const describe = (/** @type {import('./config/schema').Deployment} */ d) =>
    d.profile === 'online'
      ? `${t('أونلاين', 'Online')} — ${d.cloudUrl}`
      : d.profile === 'standalone'
        ? t('أوفلاين — سيرفر على هذا الكمبيوتر', 'Offline — a server on this PC')
        : d.profile === 'host'
          ? t('أوفلاين — هذا الكمبيوتر سيرفر شبكة المعمل', 'Offline — this PC serves the laboratory’s network')
          : d.profile === 'client'
            ? `${t('أوفلاين — سيرفر المعمل', 'Offline — the laboratory’s server')} ${d.host?.url ?? ''}`
            : t('لم يُضبط بعد', 'Not set up');
  /** @type {Electron.MessageBoxOptions} */
  const options = {
    type: 'warning',
    title: 'Space Lab',
    buttons: [t('تغيير', 'Change'), t('إلغاء', 'Cancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message: t('تغيير ما يفتحه البرنامج؟', 'Change what this app opens?'),
    detail: [
      `${t('من', 'From')}: ${describe(from)}`,
      `${t('إلى', 'To')}: ${describe(to)}`,
      '',
      t(
        'كل مكان يحفظ بياناته على حدة. هذا التغيير لا ينقل أي بيانات بينهما؛ النافذة ستفتح بيانات المكان الجديد فقط.',
        'Each place keeps its own records. This change moves no data between them; the window will show the new place’s data only.',
      ),
    ].join('\n'),
  };
  const owner = asker ?? (settingsWindow && !settingsWindow.isDestroyed() ? settingsWindow : null);
  const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
  return response === 0;
};

answer('connector:status', () => connector?.status() ?? null, { lab: true });

/**
 * An analyser's network against THIS PC (D33): is the LIS IP one of its
 * addresses, and is the port let in from the analyser. Read only, no rights.
 */
answer(
  'analyser-network:check',
  async (_event, raw) => {
    const input = analyserNetwork.validateInput(raw);
    if (!input.ok) return { ok: false, reason: 'invalid', problems: input.problems };
    const adapter = typeof raw?.adapter === 'string' ? raw.adapter : null;
    try {
      return { ok: true, ...analyserNetwork.check(input.value, await analyserNetwork.readState(), { program: process.execPath, adapter }) };
    } catch (error) {
      return { ok: false, reason: 'failed', message: error instanceof Error ? error.message : String(error) };
    }
  },
  { lab: true },
);

/**
 * Adds what `check` found missing (D33): the firewall rule for the analyser's
 * port from its address only, and the LIS IP on the adapter the person picked.
 * The PC is read again here — never the page's word for what it has — and the
 * work listed in this process's dialog, then Windows asks. Nothing already so
 * is done again; a DHCP adapter is refused with the reason.
 */
answer(
  'analyser-network:apply',
  async (event, raw) => {
    const input = analyserNetwork.validateInput(raw);
    if (!input.ok) return { ok: false, reason: 'invalid', problems: input.problems };
    const adapter = typeof raw?.adapter === 'string' ? raw.adapter : null;
    const analyser = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    /** @type {import('./analyser-network').NetworkState} */
    let state;
    try {
      state = await analyserNetwork.readState();
    } catch (error) {
      return { ok: false, reason: 'failed', message: error instanceof Error ? error.message : String(error) };
    }
    const context = { program: process.execPath, adapter };
    const plan = analyserNetwork.actionsFor(input.value, state, context);
    if (!plan.ok) return plan;

    const steps = plan.actions.map((action) =>
      action.type === 'unblock'
        ? t('• يوقف قواعد الحظر التي وضعها ويندوز لبرنامج Space Lab (توقَف ولا تُحذف).', '• Switches off the block rules Windows made for Space Lab (switched off, not deleted).')
        : action.type === 'firewall'
          ? t(`• يسمح جدار ويندوز الناري للجهاز ${action.deviceIp} بالاتصال على المنفذ ${action.port} (TCP)، على أي نوع شبكة.`, `• Windows Firewall lets ${action.deviceIp} in on port ${action.port} (TCP), on any kind of network.`)
          : t(`• يضيف العنوان ${action.ip}/${action.prefix} إلى «${action.adapter}» مع الإبقاء على عناوينه الحالية.`, `• Adds ${action.ip}/${action.prefix} to “${action.adapter}”, keeping the addresses it has.`),
    );
    const owner = ownerOf(event);
    /** @type {Electron.MessageBoxOptions} */
    const question = {
      type: 'question',
      title: 'Space Lab',
      noLink: true,
      buttons: [t('نعم، اضبطه', 'Yes, set it up'), t('إلغاء', 'Cancel')],
      defaultId: 0,
      cancelId: 1,
      message: analyser ? t(`ضبط هذا الكمبيوتر لجهاز «${analyser}»؟`, `Set this PC up for “${analyser}”?`) : t('ضبط هذا الكمبيوتر للجهاز؟', 'Set this PC up for the analyser?'),
      detail: `${steps.join('\n')}\n\n${t('يطلب ويندوز موافقتك. لا يُحذف أي عنوان ولا يتغير الـ gateway.', 'Windows asks for your permission. No address is removed and no gateway changes.')}`,
    };
    const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
    if (response !== 0) return { ok: false, reason: 'cancelled' };

    const out = path.join(app.getPath('temp'), `space-lab-network-${randomUUID()}.json`);
    const code = await runElevated('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', analyserNetwork.applyScript(plan.actions, out)]);
    const result = readOut(out, code);
    if (!result.ok) return result;
    let after = null;
    try {
      after = analyserNetwork.check(input.value, await analyserNetwork.readState(), context);
    } catch {
      // What it did is still known: the page reads the PC again.
    }
    const failed = ['unblock', 'firewall', 'address'].some((key) => result[key] === 'failed');
    return {
      ok: !failed,
      ...(failed ? { reason: 'failed' } : {}),
      unblock: result['unblock'] ?? null,
      firewall: result['firewall'] ?? null,
      address: result['address'] ?? null,
      message: result['unblockError'] || result['firewallError'] || result['addressError'] || undefined,
      check: after,
    };
  },
  { lab: true },
);

/** Tries a server address and key without saving them. */
answer('connector:test', async (_event, input) => {
  const serverUrl = normalizeUrl(input?.serverUrl) || connector?.client.serverUrl || '';
  const key = (typeof input?.key === 'string' && input.key.trim()) || store.config.connector.key;
  if (!serverUrl || !key) return { ok: false, status: 0, message: 'missing' };
  try {
    const reply = await new GatewayClient({ serverUrl, key, timeoutMs: 10_000 }).config();
    if (reply.status === 200) {
      return { ok: true, status: 200, connector: reply.body?.connector?.name ?? '', instruments: (reply.body?.instruments ?? []).length };
    }
    return { ok: false, status: reply.status, message: reply.message ?? '' };
  } catch (error) {
    return { ok: false, status: 0, message: /** @type {Error} */ (error).message };
  }
}, { lab: true });

answer('connector:ports', () => listSerialPorts(), { lab: true });

/**
 * The laboratory server's own report on itself (server/supervisor.js writes
 * it): state, restarts, last backup, free disk. No secrets and no patient data
 * are in it; null when no server is installed on this PC.
 */
answer('server:status', () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(serverDataDir(), 'status.json'), 'utf8'));
  } catch {
    return null;
  }
}, { lab: true });

/**
 * Whether the laboratory this PC shows is moving online or has moved, and
 * where: from the server's status file on the server PC, from the host itself
 * on a client (through the pinned connection and this PC's device credential).
 * Null when it is not moving, or this PC is online already.
 */
async function movedSummary() {
  const { profile, host } = store.config.deployment;
  if (profile === 'standalone' || profile === 'host') {
    try {
      return JSON.parse(fs.readFileSync(path.join(serverDataDir(), 'status.json'), 'utf8')).migration ?? null;
    } catch {
      return null;
    }
  }
  if (profile === 'client' && host?.url) {
    try {
      const response = await net.fetch(`${host.url}/api/offline-migration/summary`, { headers: { 'x-space-device': store.hostCredential() } });
      const summary = response.ok ? await response.json() : null;
      return summary?.stage ? summary : null;
    } catch {
      return null;
    }
  }
  return null;
}

answer('server:moved', () => movedSummary(), { lab: true });

/** The laboratory as this PC sees it (lab-connection.js), for the settings window and the lab page. */
answer('lab:connection', () => connectionView(), { lab: true });

// ── setting this PC up as the laboratory's server ───────────────────────────

/** The media chosen in the dialog, or the one the installer carries — kept here: the page never names a path to run. */
/** @type {{ bundle: string, winsw: string | null, version: string, mongodb?: string | null, bundled?: boolean, light?: boolean } | null} */
let chosenMedia = null;
/** @type {string | null} */
let installLog = null;
/**
 * Update keys the self-test signs its own bundles with — set by selfTest() and
 * nothing else. The installed app trusts only the keys built into it.
 * @type {Record<string, string> | undefined}
 */
let selfTestKeys;
/** Unsigned media: only in a developer's copy, never in the installed app. */
const allowUnsignedMedia = () => !PACKAGED && process.env.SPACE_LAB_ALLOW_UNSIGNED === '1';

/**
 * Whether this PC has the laboratory server: a configuration in its data folder
 * AND the program it names. After server/uninstall.js the data stays and the
 * program is gone — then it can be installed again, over the same data.
 */
const serverInstalled = () => {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(serverDataDir(), 'server.json'), 'utf8'));
    return typeof config.serverRoot === 'string' && fs.existsSync(config.serverRoot);
  } catch {
    return false;
  }
};

/**
 * The server media the installer carries (`resources\server-media`; in a
 * developer's copy `app-bundle\server-media`, from `npm run bundle:server`):
 * the signed server bundle and its service program, so a laboratory that
 * downloaded the app has nothing else to fetch. Null when this copy has none.
 */
function bundledServerMedia() {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'server-media') : path.join(__dirname, '..', '..', 'app-bundle', 'server-media');
  return fs.existsSync(dir) ? findBundle(dir) : null;
}

/**
 * Uses the server the installer carries, when nothing else was chosen — its
 * signature checked now, every file again when installing, exactly as for
 * media from a USB stick. One this copy does not trust is left unused: the
 * person may still choose media.
 */
async function useBundledMedia() {
  if (chosenMedia) return;
  const found = bundledServerMedia();
  if (!found) return;
  const checked = await verifyBundle(found.bundle, { contents: false, allowUnsigned: allowUnsignedMedia(), keys: selfTestKeys });
  if (!checked.ok) return;
  chosenMedia = {
    ...found,
    version: checked.manifest.version,
    mongodb: typeof checked.manifest.mongodb === 'string' ? checked.manifest.mongodb : null,
    bundled: true,
    // An UPDATE installer (the light channel) carries only what changed: it updates a server, never installs one.
    light: isLightBundle(found.bundle, checked.manifest),
  };
}

/** Where the full installer is downloaded — what a light one tells a PC with no server to get. */
const fullDownloadUrl = () => `${platformApi({ packaged: PACKAGED })}/desktop/download/latest`;

answer('server:install-info', async () => {
  await useBundledMedia();
  const installed = serverInstalled();
  return {
    installed,
    // Where the data would go (D39) — only while there is something to install, with a server that can.
    data: installed || !mediaKnowsPlaces() ? null : await serverDataPlaces(),
    media: chosenMedia
      ? {
          version: chosenMedia.version,
          folder: chosenMedia.bundle,
          winsw: !!chosenMedia.winsw,
          mongodb: chosenMedia.mongodb ?? null,
          bundled: !!chosenMedia.bundled,
          ...(chosenMedia.light ? { light: true, fullDownload: fullDownloadUrl() } : {}),
        }
      : null,
    mongods: installedMongods(),
  };
});

/**
 * Which laboratory the key typed is for: an ACTIVATION key (`SLK-…`) asks the
 * platform, online; a setup key names it itself. What the setup screen shows
 * before anything is installed.
 */
answer('server:identify', async (_event, input) => {
  const text = String(input?.key ?? '').trim();
  if (isActivationKey(text)) {
    return identifyActivation({ key: text, fetchImpl: (url, init) => net.fetch(url, init), platform: platformApi({ packaged: PACKAGED }) });
  }
  const lab = decodeSetupKey(text);
  return lab ? { ok: true, laboratory: { id: lab.id, code: lab.code, name: lab.name }, setupKey: text, offline: true } : { ok: false, reason: 'invalid' };
});

/** Asks for the installation media's folder and checks the bundle on it before anything else. */
answer('server:choose-media', async () => {
  const owner = settingsWindow && !settingsWindow.isDestroyed() ? settingsWindow : null;
  const options = /** @type {Electron.OpenDialogOptions} */ ({ properties: ['openDirectory'], title: t('اختر مجلد وسيط التثبيت', 'Choose the installation media folder') });
  const picked = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
  if (picked.canceled || !picked.filePaths[0]) return { ok: false, reason: 'cancelled' };
  const found = findBundle(picked.filePaths[0]);
  if (!found) return { ok: false, reason: 'no-bundle' };
  const checked = await verifyBundle(found.bundle, { contents: false, allowUnsigned: allowUnsignedMedia(), keys: selfTestKeys });
  if (!checked.ok) return { ok: false, reason: 'refused', detail: checked.reason };
  // The MongoDB the media carries, from the signed manifest (server/mongodb.js): then nothing is asked about MongoDB.
  chosenMedia = { ...found, version: checked.manifest.version, mongodb: typeof checked.manifest.mongodb === 'string' ? checked.manifest.mongodb : null };
  return { ok: true, version: chosenMedia.version, signed: checked.signed, winsw: !!found.winsw, mongodb: chosenMedia.mongodb };
});

/** The installation's progress, as install.js writes it. */
answer('server:install-log', () => {
  if (!installLog) return [];
  try {
    return fs.readFileSync(installLog, 'utf8').split(/\r?\n/).filter(Boolean).slice(-8);
  } catch {
    return [];
  }
  // The lab page too: it installs a branch copy (D37). Passwords never reach this log (install.js masks them).
}, { lab: true });

/**
 * Installs the laboratory server from the chosen media, elevated (Windows
 * asks), then makes this PC the server: standalone, or the host of the
 * laboratory's network. The secrets reach the elevated installer in a file
 * only this user can read, which it deletes as it reads it.
 *
 * Given an ACTIVATION key instead of a setup key, the laboratory is learnt
 * from the platform first, and once the server is up it is licensed online
 * (activation.js) — the owner's password, still in hand, signs in to THIS
 * PC's server only. No internet then is not a failed installation: the
 * answer says so, `server:activate` tries again, and the licence can still be
 * installed by hand.
 *
 * The backup administrator and the recovery passphrase are made HERE (D24):
 * the page sends the key and the owner's account, and gets the two back once,
 * as the recovery sheet. The laboratory window is not opened: the sheet comes
 * first, and the page opens the laboratory after it.
 */
answer('server:install', async (_event, given) => {
  if (serverInstalled()) return { ok: false, reason: 'installed' };
  await useBundledMedia();
  if (!chosenMedia) return { ok: false, reason: 'no-media' };
  // Said plainly before anything is asked of the platform or Windows: install.js would refuse it anyway (a file missing).
  if (chosenMedia.light) return { ok: false, reason: 'light-media', fullDownload: fullDownloadUrl() };
  if (!chosenMedia.winsw) return { ok: false, reason: 'no-winsw' };
  const input = { ...(given ?? {}) };
  const platform = platformApi({ packaged: PACKAGED });
  const fetchImpl = /** @type {import('./activation').Fetch} */ ((url, init) => net.fetch(url, init));
  /** @type {string | null} */
  let activationKey = null;
  if (isActivationKey(String(input.setupKey ?? ''))) {
    const known = await identifyActivation({ key: String(input.setupKey).trim(), fetchImpl, platform });
    if (!known.ok) {
      const refused = /** @type {{ reason: string, message?: string }} */ (known);
      return { ok: false, reason: 'key', keyReason: refused.reason, message: refused.message };
    }
    activationKey = String(input.setupKey).trim();
    input.setupKey = /** @type {{ setupKey: string }} */ (known).setupKey;
    // The licence says which edition: a server for the laboratory's network, or for this PC alone.
    const edition = /** @type {{ edition?: string }} */ (known).edition;
    // A branch server of an offline laboratory (D40): no owner of its own — its own path.
    if (isBranchEdition(edition)) return installBranchServer(input, /** @type {any} */ (known), activationKey, { platform, fetchImpl });
    if (edition) input.lan = edition === 'offline-host';
  }
  const recovery = recoveryCredentials(String(input.username ?? '').trim().toLowerCase());
  Object.assign(input, {
    backupUsername: recovery.backupUsername,
    backupPassword: recovery.backupPassword,
    backupPasswordAgain: recovery.backupPassword,
    passphrase: recovery.passphrase,
    passphraseAgain: recovery.passphrase,
  });
  const problems = installProblems(input, { bundledMongo: !!chosenMedia.mongodb });
  if (Object.keys(problems).length) return { ok: false, reason: 'invalid', problems };
  // The drive the page chose (D39); none from a page before it: the classic folder, as then.
  const place = input.drive === undefined ? null : await chosenDataPlace(input.drive);
  if (input.drive !== undefined && !place) return { ok: false, reason: 'drive' };
  // A laboratory is there already: it is CONTINUED (`server:continue`), never set up over.
  if (place?.found) return { ok: false, reason: 'data-found' };
  const lab = /** @type {NonNullable<ReturnType<typeof decodeSetupKey>>} */ (decodeSetupKey(input.setupKey));
  const lan = !!input.lan;
  const before = structuredClone(store.config.deployment);
  const target = { ...before, profile: /** @type {'host' | 'standalone'} */ (lan ? 'host' : 'standalone') };
  if (before.profile !== null && !(await confirmDeploymentChange(before, target))) return { ok: false, reason: 'cancelled' };

  // Every file, not only the signature: the bundle's node.exe and install.js are
  // about to run with administrator rights, and media can be altered after it
  // was chosen. (The choice checked the signature alone, to answer at once.)
  const checked = await verifyBundle(chosenMedia.bundle, { allowUnsigned: allowUnsignedMedia(), keys: selfTestKeys });
  if (!checked.ok) return { ok: false, reason: 'refused', message: checked.detail ? `${checked.reason}: ${checked.detail}` : checked.reason };

  const temp = app.getPath('temp');
  const id = randomUUID();
  const secretsFile = path.join(temp, `space-lab-install-${id}.json`);
  const out = path.join(temp, `space-lab-install-${id}.out.json`);
  installLog = path.join(temp, `space-lab-install-${id}.log`);
  fs.writeFileSync(secretsFile, JSON.stringify({ ownerPassword: input.ownerPassword, backupAdminPassword: input.backupPassword, backupPassphrase: input.passphrase }), { mode: 0o600 });
  const args = [
    path.join(chosenMedia.bundle, 'server', 'install.js'),
    `--bundle=${chosenMedia.bundle}`,
    `--winsw=${chosenMedia.winsw}`,
    `--secrets-file=${secretsFile}`,
    `--out=${out}`,
    `--log=${installLog}`,
    ...(place ? [`--data-dir=${place.folder}`] : []),
    ...(chosenMedia.mongodb ? [] : [`--mongod=${input.mongod}`]),
    `--tenant-id=${lab.id}`,
    `--code=${lab.code}`,
    `--name-ar=${lab.name.ar}`,
    `--name-en=${lab.name.en}`,
    `--username=${String(input.username).trim().toLowerCase()}`,
    `--backup-username=${String(input.backupUsername).trim().toLowerCase()}`,
    ...(lan ? ['--lan'] : []),
    ...(input.catalogue === false ? ['--no-catalogue'] : []),
  ];
  const code = await runElevated(path.join(chosenMedia.bundle, 'node', 'node.exe'), args);
  fs.rmSync(secretsFile, { force: true });
  let result;
  try {
    result = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    return { ok: false, reason: code === 1223 ? 'cancelled' : 'failed' };
  } finally {
    fs.rmSync(out, { force: true });
  }
  if (result.error) return { ok: false, reason: 'failed', message: result.error };
  try {
    store.changeDeployment({ profile: target.profile });
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, reason: 'invalid', problems: error.problems };
    throw error;
  }
  await syncDeviceCookie();
  startConnector();
  /** @type {Awaited<ReturnType<typeof activateInstalled>> | null} */
  let activation = null;
  if (activationKey) {
    activation = await activateInstalled({
      key: activationKey,
      laboratory: lab,
      username: String(input.username).trim().toLowerCase(),
      password: String(input.ownerPassword),
      localApi: LOCAL_API,
      platform,
      fetchImpl,
    });
  }
  return {
    ok: true,
    version: result.version,
    settings: publicSettings(),
    ...(activation ? { activation } : {}),
    recovery: {
      laboratory: lab,
      username: String(input.username).trim().toLowerCase(),
      backupUsername: recovery.backupUsername,
      backupPassword: recovery.backupPassword,
      passphrase: recovery.passphrase,
    },
  };
});

/**
 * CONTINUES with a laboratory whose data is already on this PC (D39): a
 * Windows reinstalled while its data sat on another drive, or the server
 * removed and installed again. The program is installed (elevated) and set up
 * over the folder as it is — `install.js --existing` — with nothing of the
 * laboratory made again: no owner, no recovery sheet (the one printed at its
 * first installation still opens its backups), its paired PCs, licence file and
 * WhatsApp all as they were. Whether it serves the network is the folder's.
 *
 * The licence is bound to the PC (D36): on a reinstalled Windows it reads
 * `other-machine` until the supplier resets the key and it is activated again
 * — the setup's next step (`server:activate`), shown with the server's state.
 */
answer('server:continue', async (_event, given) => {
  if (serverInstalled()) return { ok: false, reason: 'installed' };
  await useBundledMedia();
  if (!chosenMedia) return { ok: false, reason: 'no-media' };
  if (chosenMedia.light) return { ok: false, reason: 'light-media', fullDownload: fullDownloadUrl() };
  if (!chosenMedia.winsw) return { ok: false, reason: 'no-winsw' };
  const mongod = String(given?.mongod ?? '');
  if (!chosenMedia.mongodb && !(/mongod\.exe$/i.test(mongod) && fs.existsSync(mongod))) return { ok: false, reason: 'invalid', problems: { mongod: 'missing' } };
  const place = await chosenDataPlace(given?.drive);
  if (!place) return { ok: false, reason: 'drive' };
  if (!place.found) return { ok: false, reason: 'no-data' };
  /** @type {boolean} */
  let lan = false;
  try {
    lan = JSON.parse(fs.readFileSync(path.join(place.folder, 'server.json'), 'utf8')).gateway?.enabled === true;
  } catch {
    return { ok: false, reason: 'no-data' };
  }
  const before = structuredClone(store.config.deployment);
  const target = { ...before, profile: /** @type {'host' | 'standalone'} */ (lan ? 'host' : 'standalone') };
  if (before.profile !== null && !(await confirmDeploymentChange(before, target))) return { ok: false, reason: 'cancelled' };

  // Every file: the bundle's node.exe and install.js are about to run with administrator rights.
  const checked = await verifyBundle(chosenMedia.bundle, { allowUnsigned: allowUnsignedMedia(), keys: selfTestKeys });
  if (!checked.ok) return { ok: false, reason: 'refused', message: checked.detail ? `${checked.reason}: ${checked.detail}` : checked.reason };

  const temp = app.getPath('temp');
  const id = randomUUID();
  const out = path.join(temp, `space-lab-install-${id}.out.json`);
  installLog = path.join(temp, `space-lab-install-${id}.log`);
  // What the server writes after this is its state on THIS Windows; what is in the folder is the old one's.
  const startedAt = new Date().toISOString();
  const code = await runElevated(path.join(chosenMedia.bundle, 'node', 'node.exe'), [
    path.join(chosenMedia.bundle, 'server', 'install.js'),
    '--existing',
    `--bundle=${chosenMedia.bundle}`,
    `--winsw=${chosenMedia.winsw}`,
    `--data-dir=${place.folder}`,
    `--out=${out}`,
    `--log=${installLog}`,
    ...(chosenMedia.mongodb ? [] : [`--mongod=${mongod}`]),
  ]);
  let result;
  try {
    result = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    return { ok: false, reason: code === 1223 ? 'cancelled' : 'failed' };
  } finally {
    fs.rmSync(out, { force: true });
  }
  if (result.error) return { ok: false, reason: 'failed', message: result.error };
  try {
    store.changeDeployment({ profile: target.profile });
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, reason: 'invalid', problems: error.problems };
    throw error;
  }
  await syncDeviceCookie();
  startConnector();
  return { ok: true, version: result.version, settings: publicSettings(), laboratory: place.found, at: startedAt };
});

/**
 * Installs this PC as a BRANCH SERVER of an offline laboratory (D40), for an
 * activation key the platform says is a branch's: the media's server, every
 * file checked, elevated (Windows asks) — `install.js --branch-of` with the
 * main server's address through its Space Link, serving the branch's own PCs.
 * No owner and no backup administrator: its users are the main's, and arrive
 * with the laboratory. Only the recovery passphrase that opens its own backups
 * is made here, and shown once. Then it is licensed from this PC
 * (`activateBranch`); linking it with the main and registering it there are
 * the setup window's next steps (`branch:*`).
 *
 * @param {Record<string, any>} input what the page sent
 * @param {{ laboratory: { id: string, code: string, name: { ar: string, en: string } }, setupKey: string }} known the platform's identify
 * @param {string} activationKey
 * @param {{ platform: string, fetchImpl: import('./activation').Fetch }} where
 */
async function installBranchServer(input, known, activationKey, { platform, fetchImpl }) {
  if (!chosenMedia) return { ok: false, reason: 'no-media' };
  const media = chosenMedia;
  const problems = branchInstallProblems(input, { bundledMongo: !!media.mongodb });
  if (Object.keys(problems).length) return { ok: false, reason: 'invalid', problems };
  const place = input.drive === undefined ? null : await chosenDataPlace(input.drive);
  if (input.drive !== undefined && !place) return { ok: false, reason: 'drive' };
  if (place?.found) return { ok: false, reason: 'data-found' };
  const lab = decodeSetupKey(known.setupKey);
  const main = lab ? branchMainApi(lab.code, { packaged: PACKAGED }) : null;
  if (!lab || !main) return { ok: false, reason: 'invalid', problems: { setupKey: 'invalid' } };
  const before = structuredClone(store.config.deployment);
  const target = { ...before, profile: /** @type {'host'} */ ('host') };
  if (before.profile !== null && !(await confirmDeploymentChange(before, target))) return { ok: false, reason: 'cancelled' };

  // Every file: the bundle's node.exe and install.js are about to run with administrator rights.
  const checked = await verifyBundle(media.bundle, { allowUnsigned: allowUnsignedMedia(), keys: selfTestKeys });
  if (!checked.ok) return { ok: false, reason: 'refused', message: checked.detail ? `${checked.reason}: ${checked.detail}` : checked.reason };

  const passphrase = recoveryPassphrase();
  const temp = app.getPath('temp');
  const id = randomUUID();
  const secretsFile = path.join(temp, `space-lab-install-${id}.json`);
  const out = path.join(temp, `space-lab-install-${id}.out.json`);
  installLog = path.join(temp, `space-lab-install-${id}.log`);
  fs.writeFileSync(secretsFile, JSON.stringify({ backupPassphrase: passphrase }), { mode: 0o600 });
  const code = await runElevated(path.join(media.bundle, 'node', 'node.exe'), [
    path.join(media.bundle, 'server', 'install.js'),
    `--bundle=${media.bundle}`,
    `--winsw=${media.winsw}`,
    `--secrets-file=${secretsFile}`,
    `--out=${out}`,
    `--log=${installLog}`,
    ...(place ? [`--data-dir=${place.folder}`] : []),
    ...(media.mongodb ? [] : [`--mongod=${input.mongod}`]),
    `--branch-of=${main}`,
    `--tenant-id=${lab.id}`,
    `--code=${lab.code}`,
    `--name-ar=${lab.name.ar}`,
    `--name-en=${lab.name.en}`,
    // The branch's own PCs pair with it, as many as its licence allows.
    '--lan',
  ]);
  fs.rmSync(secretsFile, { force: true });
  let result;
  try {
    result = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    return { ok: false, reason: code === 1223 ? 'cancelled' : 'failed' };
  } finally {
    fs.rmSync(out, { force: true });
  }
  if (result.error) return { ok: false, reason: 'failed', message: result.error };
  try {
    store.changeDeployment({ profile: target.profile });
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, reason: 'invalid', problems: error.problems };
    throw error;
  }
  await syncDeviceCookie();
  startConnector();
  const activation = await activateBranch({ key: activationKey, localApi: LOCAL_API, platform, fetchImpl });
  return {
    ok: true,
    version: result.version,
    settings: publicSettings(),
    branch: true,
    activation,
    recovery: { laboratory: lab, passphrase },
  };
}

// ── a branch server on this PC (D40) ────────────────────────────────────────

/** Whether this PC's server is a branch server. */
const branchHere = () => serverInstalled() && readBranchSettings(serverDataDir()) !== null;

/** A branch server here that does not hold the laboratory yet: nothing to sign in to. */
async function branchWaitingForMain() {
  if (!branchHere()) return false;
  const view = await branchCall({ localApi: LOCAL_API }, 'GET', '', undefined, 5000);
  // A server that does not answer is the lab window's to say (it starts it, or explains).
  return view.ok && !branchHoldsLaboratory(view.body);
}

/**
 * The branch server on this PC, for the setup window and *This PC → Branch*:
 * whether this PC has one, which laboratory, and the server's own account of
 * how it syncs (`GET /branch`, null while it does not answer).
 */
answer('branch:status', async () => {
  const settings = branchHere() ? readBranchSettings(serverDataDir()) : null;
  if (!settings) return { installed: false, laboratory: null, view: null };
  const view = await branchCall({ localApi: LOCAL_API }, 'GET', '', undefined, 10_000);
  return { installed: true, laboratory: { id: settings.tenantId, code: settings.code, name: settings.name }, view: view.ok ? view.body : null };
}, { lab: true });

/**
 * Links this branch server with its main server's Space Link, with a one-time
 * code from the MAIN's *This PC → Space Link* — as a phone links. The main
 * lists it among its linked devices by this PC's name.
 */
answer('branch:link', async (_event, input) => {
  if (!branchHere()) return { ok: false, status: 0, reason: 'not-branch' };
  const code = linkCode(input?.code);
  if (!code) return { ok: false, status: 0, reason: 'link-code' };
  const name = `${t('سيرفر فرع', 'Branch server')} — ${os.hostname()}`.slice(0, 80);
  return branchCall({ localApi: LOCAL_API }, 'POST', '/link', { code, name });
}, { lab: true });

/** The main server's branches, to choose this server's from — an account of the MAIN's, used once and never kept. */
answer('branch:main-branches', async (_event, input) => {
  if (!branchHere()) return { ok: false, status: 0, reason: 'not-branch' };
  const account = mainAccount(input);
  if (!account) return { ok: false, status: 0, reason: 'sign-in' };
  return branchCall({ localApi: LOCAL_API }, 'POST', '/main-branches', account);
}, { lab: true });

/**
 * Registers this server on the main as the branch chosen — the main's owner's
 * account again, used once. The first sync starts at once: the whole
 * laboratory, users and all, comes down.
 */
answer('branch:register', async (_event, input) => {
  if (!branchHere()) return { ok: false, status: 0, reason: 'not-branch' };
  const account = mainAccount(input);
  const branch = branchChoice(input?.branch);
  if (!account) return { ok: false, status: 0, reason: 'sign-in' };
  if (!branch) return { ok: false, status: 0, reason: 'branch' };
  return branchCall({ localApi: LOCAL_API }, 'POST', '/register', { ...account, branch, name: os.hostname().slice(0, 80) }, 60_000);
}, { lab: true });

/** A round with the main now (*Sync now*). */
answer('branch:sync', async () => {
  if (!branchHere()) return { ok: false, status: 0, reason: 'not-branch' };
  return branchCall({ localApi: LOCAL_API }, 'POST', '/sync', undefined, 90_000);
}, { lab: true });

/**
 * The branch server's licence from its activation key again — when the
 * platform could not be reached at installation, or the supplier reset the
 * key for another PC. Nobody signs in: its API takes this from this PC only.
 */
answer('branch:activate', async (_event, input) => {
  if (!branchHere()) return { ok: false, step: 'server', reason: 'not-branch' };
  const key = String(input?.key ?? '').trim();
  if (!isActivationKey(key)) return { ok: false, step: 'activate', reason: 'invalid' };
  return activateBranch({
    key,
    localApi: LOCAL_API,
    platform: platformApi({ packaged: PACKAGED }),
    fetchImpl: /** @type {import('./activation').Fetch} */ ((url, init) => net.fetch(url, init)),
    waitMs: 20_000,
  });
}, { lab: true });

/**
 * Online activation again, for a server installed while the platform could
 * not be reached. The owner's password, typed again, signs in to THIS PC's
 * server only, as at installation. The key is not looked up first: one that
 * has already claimed this installation is refused by a look-up ("used") but
 * answered by activation itself, which hands the same installation the same
 * licence.
 */
answer('server:activate', async (_event, given) => {
  if (!serverInstalled()) return { ok: false, step: 'server', reason: 'not-installed' };
  const key = String(given?.key ?? '').trim();
  const code = String(given?.code ?? '').trim();
  if (!isActivationKey(key) || !/^[a-z0-9-]+$/.test(code)) return { ok: false, step: 'activate', reason: 'invalid' };
  return activateInstalled({
    key,
    laboratory: { code },
    username: String(given?.username ?? '').trim().toLowerCase(),
    password: String(given?.password ?? ''),
    localApi: LOCAL_API,
    platform: platformApi({ packaged: PACKAGED }),
    fetchImpl: /** @type {import('./activation').Fetch} */ ((url, init) => net.fetch(url, init)),
    waitMs: 20_000,
  });
});

/**
 * After the laboratory has moved online: this PC opens it there, and its
 * analyser connector sends there (same key — the connector moved with the
 * laboratory). Asks first, like any change of what the window opens; the
 * offline server is left as it is, read-only.
 */
answer('deployment:follow-move', async (event) => {
  const moved = await movedSummary();
  if (moved?.stage !== 'completed' || !moved.movedTo) return { ok: false, reason: 'not-moved' };
  const before = structuredClone(store.config.deployment);
  const next = { ...before, profile: /** @type {const} */ ('online'), cloudUrl: normalizeUrl(moved.movedTo) };
  if (!(await confirmDeploymentChange(before, next, ownerOf(event)))) return { ok: false, reason: 'cancelled' };
  try {
    store.changeDeployment({ profile: 'online', cloudUrl: next.cloudUrl });
    if (moved.api && store.config.connector.key) store.saveConnector({ serverUrl: normalizeUrl(moved.api), key: '' });
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, reason: 'invalid', problems: error.problems };
    throw error;
  }
  await syncDeviceCookie();
  startConnector();
  offline?.close();
  offline = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    const url = await dashboardUrl().catch(() => null);
    if (url) await mainWindow.loadURL(url).catch(() => undefined);
  }
  return { ok: true, settings: publicSettings() };
}, { lab: true });

/**
 * Where the laboratory server on this PC keeps its data (`SPACE_LAB_SERVER_DATA` in tests): the
 * folder its installation recorded — another drive than Windows' since D39 — else the classic one.
 */
function serverDataDir() {
  return process.env.SPACE_LAB_SERVER_DATA || defaultDataDir();
}

/**
 * Where the laboratory's data can go on this PC (D39, data-drives.js): its usable drives, what
 * each already holds, and the one picked. Read again for every installation, never taken from the
 * page — the page names a DRIVE, and the folder on it is the main process's to decide.
 */
async function serverDataPlaces() {
  const places = dataPlaces(await readDrives());
  return { places, suggested: suggestedDrive(places) };
}

/**
 * Whether the media's server puts its data where it is told (D39): an older install.js takes
 * `--data-dir` but registers the service on the classic folder, which would then start empty.
 * The installer always carries its own, newer one; media chosen by hand may be older.
 */
const mediaKnowsPlaces = () => !!chosenMedia && fs.existsSync(path.join(chosenMedia.bundle, 'server', 'data-location.js'));

/** The place on the drive the page chose: null when that is not one of this PC's usable drives. */
async function chosenDataPlace(/** @type {unknown} */ drive) {
  if (!mediaKnowsPlaces()) return null;
  const letter = `${String(drive ?? '').trim().charAt(0).toUpperCase()}:`;
  return (await serverDataPlaces()).places.find((place) => place.letter === letter) ?? null;
}

/**
 * Pairs this PC with a laboratory server on the LAN and makes it a client.
 * Asks first — before the code is used — when this PC already shows a
 * laboratory, since afterwards it shows that server's. See server/pairing.js.
 */
answer('host:pair', async (event, input) => {
  const url = normalizeUrl(input?.url);
  const code = String(input?.code ?? '');
  if (!/^https:\/\//.test(url)) return { ok: false, reason: 'https-required' };
  const before = structuredClone(store.config.deployment);
  const target = { ...before, profile: /** @type {const} */ ('client'), host: { ...before.host, url } };
  if (before.profile !== null && !(await confirmDeploymentChange(before, target, ownerOf(event)))) return { ok: false, reason: 'cancelled' };

  let paired;
  try {
    paired = await pairWithHost({ url, code });
  } catch (error) {
    return { ok: false, reason: /** @type {any} */ (error).reason ?? 'unreachable', message: /** @type {Error} */ (error).message };
  }
  try {
    // A client's server is never a branch copy: a pairing with one before is replaced whole.
    store.changeDeployment({ profile: 'client', host: { ...paired, copy: false } });
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, reason: 'invalid', problems: error.problems };
    throw error;
  }
  await syncDeviceCookie();
  startConnector();
  offline?.close();
  offline = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    const next = await dashboardUrl().catch(() => null);
    if (next) await mainWindow.loadURL(next).catch(() => undefined);
  }
  return { ok: true, settings: publicSettings() };
}, { lab: true });

/**
 * Runs `file args` with administrator rights — Windows asks the person at the
 * PC. Resolves with the exit code; 1223 is "the person said no". Tests set
 * SPACE_LAB_ADMIN_NO_ELEVATION=1 and run it as themselves.
 *
 * @param {string} file
 * @param {string[]} args
 * @returns {Promise<number>}
 */
function runElevated(file, args) {
  if (process.env.SPACE_LAB_ADMIN_NO_ELEVATION === '1') {
    return new Promise((resolve) => spawn(file, args, { windowsHide: true }).on('exit', (code) => resolve(code ?? 1)));
  }
  const single = (text) => `'${String(text).replace(/'/g, "''")}'`;
  const list = args.map((arg) => single(`"${arg}"`)).join(',');
  const command = `try { $p = Start-Process -FilePath ${single(file)} -ArgumentList @(${list}) -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode } catch { exit 1223 }`;
  return new Promise((resolve) =>
    spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { windowsHide: true }).on('exit', (code) => resolve(code ?? 1)),
  );
}

/**
 * What an elevated script wrote to `out`, which is deleted as it is read: its
 * result, or why there is none — 1223 is "the person said no" to Windows.
 *
 * @param {string} out
 * @param {number} code the script's exit code
 * @returns {{ ok: boolean, reason?: string, message?: string, [key: string]: unknown }}
 */
function readOut(out, code) {
  try {
    const result = JSON.parse(fs.readFileSync(out, 'utf8'));
    return result.error ? { ok: false, reason: typeof result.reason === 'string' ? result.reason : 'failed', message: result.error } : { ok: true, ...result };
  } catch {
    return { ok: false, reason: code === 1223 ? 'cancelled' : 'failed' };
  } finally {
    fs.rmSync(out, { force: true });
  }
}

/**
 * Removes the laboratory server's program from this PC and keeps its data
 * (server/uninstall.js): asks in a main-process dialog first, then runs it
 * elevated from the installed version itself.
 */
answer('server:uninstall', async (event) => {
  if (!serverInstalled()) return { ok: false, reason: 'not-installed' };
  const dataDir = serverDataDir();
  const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
  const owner = ownerOf(event);
  /** @type {Electron.MessageBoxOptions} */
  const question = {
    type: 'warning',
    title: 'Space Lab',
    buttons: [t('إزالة', 'Remove'), t('إلغاء', 'Cancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message: t('إزالة برنامج السيرفر من هذا الكمبيوتر؟', 'Remove the server program from this PC?'),
    detail: t(
      `تؤخذ نسخة احتياطية أخيرة، ثم يتوقف السيرفر وتُزال الخدمة. بيانات المعمل تبقى في ${dataDir} ولا يُحذف منها شيء. الكمبيوترات المرتبطة بهذا السيرفر لن تصل إلى المعمل حتى يُثبَّت من جديد.`,
      `A last backup is taken, then the server stops and its service is removed. The laboratory's data stays in ${dataDir}; nothing in it is deleted. PCs paired with this server cannot reach the laboratory until it is installed again.`,
    ),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
  if (response !== 0) return { ok: false, reason: 'cancelled' };
  const out = path.join(app.getPath('temp'), `space-lab-uninstall-${randomUUID()}.json`);
  const code = await runElevated(config.node, [path.join(config.programDir, 'uninstall.js'), `--data-dir=${dataDir}`, `--out=${out}`]);
  return readOut(out, code);
}, { lab: true });

/**
 * The laboratory's administrator accounts, from the server PC
 * (server/accounts.js), elevated: the list, a temporary password for one
 * account, or another administrator — the way back in when nobody can sign in
 * to manage users. A reset asks first, in a main-process dialog: it ends that
 * person's sessions everywhere (refresh tokens revoked; an access token already
 * issued lives out its 15 minutes). The temporary password is shown once and
 * kept nowhere: to the settings page, which shows it; never to the lab page —
 * this process shows it there instead (D21).
 */
answer('server:accounts', async (event, input) => {
  if (!serverInstalled()) return { ok: false, reason: 'not-installed' };
  const action = /** @type {Record<string, string>} */ ({ list: 'list-admins', reset: 'reset-password', add: 'add-admin' })[String(input?.action)];
  if (!action) return { ok: false, reason: 'bad-action' };
  const username = String(input?.username ?? '').trim();
  // What would break the elevated command line, as server/accounts.js refuses it.
  if (action !== 'list-admins' && (username.length < 3 || username.length > 100 || /["\p{Cc}]/u.test(username))) return { ok: false, reason: 'bad-username' };
  const dataDir = serverDataDir();
  const config = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
  const script = path.join(config.programDir, 'accounts.js');
  if (!fs.existsSync(script)) return { ok: false, reason: 'needs-update' };
  if (action === 'reset-password') {
    const owner = ownerOf(event);
    /** @type {Electron.MessageBoxOptions} */
    const question = {
      type: 'warning',
      title: 'Space Lab',
      buttons: [t('تعيين كلمة مرور مؤقتة', 'Set a temporary password'), t('إلغاء', 'Cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      message: t(`كلمة مرور جديدة مؤقتة لـ «${username}»؟`, `A new temporary password for “${username}”?`),
      detail: t(
        'تتوقف كلمة المرور الحالية فورًا، ويُسجَّل خروج هذا الحساب من كل جهاز خلال 15 دقيقة على الأكثر، ويُكتب ذلك في سجل التدقيق. تظهر الكلمة المؤقتة مرة واحدة: سلّمها لصاحب الحساب ليغيّرها بعد الدخول.',
        'The current password stops working at once, the account is signed out on every PC within 15 minutes, and the change is written to the audit log. The temporary password is shown once: give it to the account’s owner to change after signing in.',
      ),
    };
    const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
    if (response !== 0) return { ok: false, reason: 'cancelled' };
  }
  const name = String(input?.name ?? '').trim().slice(0, 100);
  const out = path.join(app.getPath('temp'), `space-lab-accounts-${randomUUID()}.json`);
  const args = [
    script,
    action,
    `--data-dir=${dataDir}`,
    `--out=${out}`,
    ...(action === 'list-admins' ? [] : [`--username=${username}`]),
    ...(action === 'add-admin' && name && !/["\p{Cc}]/u.test(name) ? [`--name=${name}`] : []),
  ];
  const code = await runElevated(config.node, args);
  const result = readOut(out, code);
  if (!result.ok || typeof result.password !== 'string' || !fromLab(event)) return result;
  const { password, ...told } = result;
  await showSecret(ownerOf(event), {
    message:
      action === 'add-admin'
        ? t(`أُضيف «${username}» مديرًا. كلمة المرور المؤقتة:`, `“${username}” was added as an administrator. The temporary password:`)
        : t(`كلمة المرور المؤقتة لـ «${username}»:`, `The temporary password for “${username}”:`),
    secret: password,
    detail: t('تظهر هذه المرة فقط. بعد الدخول بها تُغيَّر من شاشة المستخدمين.', 'Shown this once. After signing in with it, change it from the Users screen.'),
  });
  return { ...told, shown: 'dialog' };
}, { lab: true });

/**
 * The LAN host's administration: a pairing code for a new PC, or a PC
 * removed. Needs administrator rights (server/admin.js). A code asked for by
 * the lab page is shown by this process, not handed to the page (D21).
 */
answer('host:admin', async (event, input) => {
  // A LAN host — or a branch copy's PC, pairing the branch's other PCs with it (D37).
  if (store.config.deployment.profile !== 'host' && !copyHere()) return { ok: false, reason: 'not-host' };
  const action = input?.action === 'revoke' ? 'revoke' : 'pair';
  const deviceId = String(input?.deviceId ?? '');
  if (action === 'revoke' && !/^[0-9a-f]{24}$/.test(deviceId)) return { ok: false, reason: 'bad-device' };
  const dataDir = serverDataDir();
  let server;
  try {
    server = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
  } catch {
    return { ok: false, reason: 'no-server' };
  }
  const out = path.join(app.getPath('temp'), `space-lab-admin-${randomUUID()}.json`);
  const args = [path.join(server.programDir, 'admin.js'), action, `--data-dir=${dataDir}`, `--out=${out}`, ...(action === 'revoke' ? [`--device=${deviceId}`] : [])];
  const code = await runElevated(server.node, args);
  const result = readOut(out, code);
  if (!result.ok || typeof result.code !== 'string' || !fromLab(event)) return result;
  const { code: pairingCode, ...told } = result;
  await showSecret(ownerOf(event), {
    message: t('أدخل هذا الرمز على الجهاز الجديد خلال عشر دقائق:', 'Enter this code on the new PC within ten minutes:'),
    secret: pairingCode,
    detail: typeof result.fingerprint === 'string' ? `${t('بصمة السيرفر', 'Server fingerprint')}: ${result.fingerprint}` : '',
  });
  return { ...told, shown: 'dialog' };
}, { lab: true });

/** The first server version that can make itself the network's server (`admin.js lan`). */
const SERVE_NETWORK_FROM = '1.1.3';

/**
 * Makes this PC's laboratory server the laboratory's NETWORK server — for a
 * laboratory installed with one PC that adds another (admin.js `lan`): asks in
 * this process's dialog, then Windows asks; the INSTALLED server's admin.js
 * switches the gateway on, lets its port in on private networks and restarts
 * the service, and this PC becomes the host. Refused by the server, with the
 * reason, under a licence for one PC. An older server has no such command: it
 * is updated first, from the app (D29).
 */
answer('host:serve-network', async (event) => {
  // A branch copy's PC too (D37): the branch's other PCs reach the copy while the cloud cannot be reached.
  const copy = copyHere();
  if (!isServerPc() && !copy) return { ok: false, reason: 'not-server' };
  const dataDir = serverDataDir();
  const server = installedServer(dataDir);
  if (!server) return { ok: false, reason: 'no-server' };
  if (compareVersions(server.version, SERVE_NETWORK_FROM) < 0) return { ok: false, reason: 'update-server', message: server.version };
  const owner = ownerOf(event);
  /** @type {Electron.MessageBoxOptions} */
  const question = {
    type: 'question',
    title: 'Space Lab',
    noLink: true,
    buttons: [t('نعم، يخدم أجهزة المعمل', 'Yes, serve the laboratory’s PCs'), t('إلغاء', 'Cancel')],
    defaultId: 0,
    cancelId: 1,
    message: copy
      ? t('أجهزة الفرع التانية توصل للنسخة دي لما النت يفصل؟', 'Let the branch’s other PCs reach this copy when the internet is cut?')
      : t('جعل هذا الكمبيوتر سيرفر المعمل لأجهزة الشبكة؟', 'Make this PC the laboratory’s server for the network?'),
    detail: copy
      ? t(
          'ويندوز هيطلب موافقتك، وبعدها يتفتح منفذ النسخة (8443) لأجهزة الشبكة الخاصة بس، والنسخة تعيد تشغيلها في دقيقة. بعدها كل جهاز في الفرع يتربط برمز من «ربط جهاز جديد». طول ما النت شغال الأجهزة كلها شغالة أونلاين زي ما هي.',
          'Windows asks for your permission; then the copy’s port (8443) is opened to private networks only, and the copy restarts within a minute. Then each PC of the branch is paired with a code from “Pair a new PC”. While the internet works, every PC works online as before.',
        )
      : t(
          'يطلب ويندوز موافقتك، ثم يُفتح منفذ السيرفر (8443) لأجهزة الشبكة الخاصة فقط، ويُعاد تشغيل السيرفر — يتوقف المعمل دقيقة تقريبًا. بعدها يُربط كل كمبيوتر برمز من «ربط جهاز جديد». لا تتغير البيانات ولا كلمات المرور.',
          'Windows asks for your permission; then the server’s port (8443) is opened to private networks only, and the server restarts — the laboratory stops for about a minute. Then each PC is paired with a code from “Pair a new PC”. No data or password changes.',
        ),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
  if (response !== 0) return { ok: false, reason: 'cancelled' };
  const out = path.join(app.getPath('temp'), `space-lab-lan-${randomUUID()}.json`);
  restartingServer = true;
  let result;
  try {
    const code = await runElevated(server.node, [path.join(server.programDir, 'admin.js'), 'lan', `--data-dir=${dataDir}`, `--out=${out}`]);
    result = readOut(out, code);
  } finally {
    restartingServer = false;
  }
  if (!result.ok) return result;
  // The Paired PCs tab and the pairing itself are a host's. A copy's PC stays online: the cloud is still the laboratory.
  if (!copy && store.config.deployment.profile !== 'host') {
    try {
      store.changeDeployment({ profile: 'host' });
    } catch (error) {
      if (error instanceof ConfigError) return { ok: false, reason: 'invalid', problems: error.problems };
      throw error;
    }
  }
  void probeLab();
  return { ...result, settings: publicSettings() };
}, { lab: true });

/*
 * The laboratory's backups (D34): This PC → Backups on the server PC — when,
 * where else (a folder on a stick or a disk, the laboratory's Google Drive),
 * and bringing one back. The settings are changed by the INSTALLED server's
 * admin.js and a backup is brought back by its restore.js, both elevated
 * (Windows asks); this process asks in its own dialog first where something
 * is undone or goes off this PC. The page is handed no path it could not have
 * chosen itself and no token: a folder it saves is one chosen in this
 * process's dialog (or one already saved), and a backup it restores is named
 * by an id this process gave out with the list.
 */

/** The first server version with backup settings, Google Drive and restore from This PC (D34). */
const BACKUPS_FROM = '1.1.11';

/** The folders chosen in this process's dialog since the app started — the only new folders a save may add. */
const chosenBackupFolders = new Set();

/** The backups the page was last shown, by the id it was given: what it may ask to restore. */
const offeredBackups = new Map();

/** This PC's server, when it can do D34 — else why not. */
function backupServer() {
  if (!isServerPc()) return { ok: false, reason: 'not-server' };
  const dataDir = serverDataDir();
  const server = installedServer(dataDir);
  if (!server) return { ok: false, reason: 'no-server' };
  if (compareVersions(server.version, BACKUPS_FROM) < 0) return { ok: false, reason: 'update-server', message: server.version };
  return { ok: true, dataDir, server };
}

/*
 * Space Link (D38): This PC → Space Link on the server PC — on or off, and the
 * devices linked through it. Switched by the INSTALLED server's admin.js,
 * elevated (Windows asks), after this process's own dialog: letting devices
 * reach the laboratory from the internet is a decision someone makes on
 * purpose. A link code is shown in this process's dialog, never handed to the
 * page — the rule every pairing code follows (D21).
 */

/** The first server version that carries Space Link. */
const SPACE_LINK_FROM = '1.1.19';

/** This PC's server, when it can do Space Link — else why not. */
function linkServer() {
  if (!isServerPc()) return { ok: false, reason: 'not-server' };
  const dataDir = serverDataDir();
  const server = installedServer(dataDir);
  if (!server) return { ok: false, reason: 'no-server' };
  if (compareVersions(server.version, SPACE_LINK_FROM) < 0) return { ok: false, reason: 'update-server', message: server.version };
  return { ok: true, dataDir, server };
}

answer('space-link:switch', async (event, input) => {
  const target = linkServer();
  if (!target.ok) return target;
  const on = input?.on === true;
  const owner = ownerOf(event);
  /** @type {Electron.MessageBoxOptions} */
  const question = on
    ? {
        type: 'question',
        title: 'Space Lab',
        noLink: true,
        buttons: [t('نعم، شغّل سبيس لينك', 'Yes, switch Space Link on'), t('إلغاء', 'Cancel')],
        defaultId: 0,
        cancelId: 1,
        message: t('تشغيل سبيس لينك على هذا السيرفر؟', 'Switch Space Link on for this server?'),
        detail: t(
          'يتصل السيرفر بمنصة Space Lab ليصل إليه من الإنترنت كل جهاز تربطه برمز من هذه الشاشة — موبايل، فرع، البيت — بلا IP ثابت ولا ضبط للراوتر. لا يدخل أي جهاز قبل ربطه، ثم يسجّل الدخول بحسابه كالمعتاد. يطلب ويندوز موافقتك.',
          'The server connects to the Space Lab platform so that every device you link with a code from this screen — a phone, a branch, home — reaches it over the internet, with no fixed IP and nothing set on the router. No device gets in before it is linked, and then it signs in as usual. Windows asks for your permission.',
        ),
      }
    : {
        type: 'warning',
        title: 'Space Lab',
        noLink: true,
        buttons: [t('إيقاف سبيس لينك', 'Switch Space Link off'), t('إلغاء', 'Cancel')],
        defaultId: 1,
        cancelId: 1,
        message: t('إيقاف سبيس لينك؟', 'Switch Space Link off?'),
        detail: t(
          'تنقطع كل الأجهزة المتصلة من خارج المعمل فورًا. تبقى الأجهزة مربوطة، وتعود عند التشغيل مرة أخرى. يطلب ويندوز موافقتك.',
          'Every device reaching the laboratory from outside is cut off at once. They stay linked, and come back when it is switched on again. Windows asks for your permission.',
        ),
      };
  const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
  if (response !== 0) return { ok: false, reason: 'cancelled' };
  return runServerAdmin(target, [on ? 'link-on' : 'link-off']);
}, { lab: true });

answer('space-link:admin', async (event, input) => {
  const target = linkServer();
  if (!target.ok) return target;
  const action = input?.action === 'revoke' ? 'revoke' : 'pair';
  const deviceId = String(input?.deviceId ?? '');
  if (action === 'revoke' && !/^[0-9a-f]{24}$/.test(deviceId)) return { ok: false, reason: 'bad-device' };
  const result = await runServerAdmin(target, action === 'revoke' ? ['link-revoke', `--device=${deviceId}`] : ['link-pair']);
  // The code, its link and its QR stay in this process: the page is told only that it was shown.
  const { code, url: _url, qr, ...told } = result;
  if (!result.ok || typeof code !== 'string' || !fromLab(event)) return told;
  const address = typeof result.address === 'string' ? result.address : '';
  const drawn = /** @type {any} */ (qr);
  if (address && drawn && Number.isInteger(drawn.size) && typeof drawn.path === 'string' && /^[MhvzHVZ0-9 -]*$/.test(drawn.path)) {
    await showLinkCode(ownerOf(event), { address, code, qr: { size: drawn.size, path: drawn.path } });
    return { ...told, shown: 'dialog' };
  }
  await showSecret(ownerOf(event), {
    message: address
      ? t(`على الجهاز افتح ${address} واكتب هذا الرمز خلال عشر دقائق:`, `On the device, open ${address} and type this code within ten minutes:`)
      : t('اكتب هذا الرمز على الجهاز خلال عشر دقائق:', 'Type this code on the device within ten minutes:'),
    secret: code,
    detail: t('يُستخدم مرة واحدة لجهاز واحد. بعد الربط يسجّل صاحب الجهاز الدخول بحسابه كالمعتاد.', 'It links one device, once. Once linked, its owner signs in with their own account as usual.'),
  });
  return { ...told, shown: 'dialog' };
}, { lab: true });

/** The server's own report on its backups (status.json, D34), and server.json's settings for what that report lacks. */
function backupReport(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, 'status.json'), 'utf8')).backup ?? null;
  } catch {
    return null;
  }
}

/**
 * Runs the installed server's admin.js elevated. `input`, when there is one,
 * is handed over in a file only this user reads, named by `flag`.
 *
 * @param {{ dataDir: string, server: { node: string, programDir: string } }} target
 * @param {string[]} args
 * @param {{ flag: '--settings' | '--link', value: unknown }} [input]
 */
async function runServerAdmin(target, args, input) {
  const file = input ? path.join(app.getPath('temp'), `space-lab-backup-${randomUUID()}.json`) : null;
  const out = path.join(app.getPath('temp'), `space-lab-backup-${randomUUID()}.out.json`);
  try {
    if (file) fs.writeFileSync(file, JSON.stringify(input?.value), { mode: 0o600 });
    const code = await runElevated(target.server.node, [path.join(target.server.programDir, 'admin.js'), ...args, `--data-dir=${target.dataDir}`, `--out=${out}`, ...(file ? [`${input?.flag}=${file}`] : [])]);
    return readOut(out, code);
  } finally {
    // admin.js deletes it as it reads it; this is for a "no" to Windows, when it never ran.
    if (file) fs.rmSync(file, { force: true });
  }
}

answer('backup:status', () => {
  const target = backupServer();
  const dataDir = serverDataDir();
  return { ok: target.ok, ...(target.ok ? {} : { reason: target.reason }), version: installedServer(dataDir)?.version ?? null, backup: backupReport(dataDir) };
}, { lab: true });

answer('backup:choose-folder', async (event) => {
  const owner = ownerOf(event);
  /** @type {Electron.OpenDialogOptions} */
  const options = {
    title: t('اختار فين تتحفظ النسخ الاحتياطية', 'Choose where the backups go'),
    buttonLabel: t('اختيار', 'Choose'),
    properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
  };
  const picked = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
  const chosen = picked.filePaths[0];
  if (picked.canceled || !chosen) return { ok: false, reason: 'cancelled' };
  if (!/^[A-Za-z]:\\/.test(chosen)) return { ok: false, reason: 'not-a-drive' };
  // In a folder of their own there — on a stick's root as anywhere else.
  const folder = path.basename(chosen).toLowerCase() === 'space lab backups' ? chosen : path.join(chosen, 'Space Lab backups');
  const dataDir = serverDataDir();
  // Not inside the server's own folders: that is no second place.
  if (folder.toLowerCase().startsWith(path.dirname(dataDir).toLowerCase())) return { ok: false, reason: 'inside-server' };
  chosenBackupFolders.add(folder.toLowerCase());
  // The same disk as the data survives a deleted file, not a dead disk: the page says so.
  return { ok: true, path: folder, sameDisk: path.parse(folder).root.toLowerCase() === path.parse(dataDir).root.toLowerCase() };
}, { lab: true });

answer('backup:save', async (_event, input) => {
  const target = backupServer();
  if (!target.ok) return target;
  const saved = new Set((backupReport(target.dataDir)?.destinations ?? []).filter((d) => d.kind === 'folder').map((d) => String(d.path).toLowerCase()));
  const destinations = Array.isArray(input?.destinations) ? input.destinations.slice(0, 5) : [];
  for (const destination of destinations) {
    if (destination?.kind === 'folder' && !saved.has(String(destination.path).toLowerCase()) && !chosenBackupFolders.has(String(destination.path).toLowerCase())) {
      return { ok: false, reason: 'folder-not-chosen' };
    }
  }
  const settings = {
    enabled: input?.enabled === true,
    every: String(input?.every ?? 'daily'),
    time: String(input?.time ?? '02:30'),
    weekday: Number(input?.weekday ?? 5),
    keep: Number(input?.keep ?? 14),
    destinations: destinations.map((/** @type {any} */ d) => (d?.kind === 'gdrive' ? { id: 'gdrive', kind: 'gdrive', keep: Number(d.keep ?? 14) } : { id: String(d?.id ?? ''), kind: 'folder', path: String(d?.path ?? ''), keep: Number(d?.keep ?? 14) })),
  };
  return runServerAdmin(target, ['backup-settings', ...(input?.now === true ? ['--now'] : [])], { flag: '--settings', value: settings });
}, { lab: true });

answer('backup:now', async () => {
  const target = backupServer();
  if (!target.ok) return target;
  return runServerAdmin(target, ['backup-now']);
}, { lab: true });

answer('backup:link-drive', async (event) => {
  const target = backupServer();
  if (!target.ok) return target;
  let link;
  try {
    const client = await driveClient(platformApi({ packaged: PACKAGED }));
    if (!client) return { ok: false, reason: 'not-offered' };
    link = await linkGoogleDrive({ client, openExternal: (url) => shell.openExternal(url) });
  } catch (error) {
    return { ok: false, reason: error instanceof LinkError ? error.reason : 'failed', message: /** @type {Error} */ (error).message };
  } finally {
    // Back from the browser: the app in front again.
    const owner = ownerOf(event);
    if (owner && !owner.isDestroyed()) {
      if (owner.isMinimized()) owner.restore();
      owner.focus();
    }
  }
  const result = await runServerAdmin(target, ['backup-drive-link'], { flag: '--link', value: link });
  // Never the token: the account, for the screen.
  return result.ok ? { ok: true, account: typeof result.account === 'string' ? result.account : '' } : result;
}, { lab: true });

answer('backup:unlink-drive', async (event) => {
  const target = backupServer();
  if (!target.ok) return target;
  const owner = ownerOf(event);
  /** @type {Electron.MessageBoxOptions} */
  const question = {
    type: 'question',
    title: 'Space Lab',
    noLink: true,
    buttons: [t('فك الربط', 'Unlink'), t('إلغاء', 'Cancel')],
    defaultId: 1,
    cancelId: 1,
    message: t('فك ربط جوجل درايف؟', 'Unlink Google Drive?'),
    detail: t(
      'السيرفر هيبطل يرفع نسخ على جوجل درايف. النسخ اللي اترفعت قبل كده بتفضل في الدرايف في فولدر «Space Lab backups»، ومحدش يقدر يفتحها من غير عبارة الاسترجاع.',
      'The server stops uploading backups to Google Drive. The ones already there stay in its “Space Lab backups” folder, and nobody opens them without the recovery passphrase.',
    ),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
  if (response !== 0) return { ok: false, reason: 'cancelled' };
  return runServerAdmin(target, ['backup-drive-unlink']);
}, { lab: true });

/** One backup the page may be shown, given an id. */
function offerBackup(entry) {
  const id = randomUUID();
  offeredBackups.set(id, entry);
  return { id, source: entry.source, where: entry.where, name: entry.name, size: entry.size, at: entry.at };
}

answer('backup:list', () => {
  offeredBackups.clear();
  const dataDir = serverDataDir();
  const report = backupReport(dataDir);
  /** @type {ReturnType<typeof offerBackup>[]} */
  const items = [];
  // On this PC: the nightly ones, and those kept before an update, a move online or a removal.
  const local = path.join(dataDir, 'backups');
  for (const folder of [local, ...['before-update', 'before-move-online', 'before-uninstall'].map((name) => path.join(local, name))]) {
    let names = [];
    try {
      names = fs.readdirSync(folder).filter((name) => name.endsWith('.slbackup'));
    } catch {
      continue;
    }
    for (const name of names) {
      try {
        const file = path.join(folder, name);
        const stat = fs.statSync(file);
        items.push(offerBackup({ source: 'local', where: folder === local ? '' : path.basename(folder), file, name, size: stat.size, at: stat.mtime.toISOString() }));
      } catch {
        // Gone since the listing.
      }
    }
  }
  // In each folder destination that is connected now.
  for (const destination of report?.destinations ?? []) {
    if (destination.kind !== 'folder') continue;
    const dir = locateFolder({ id: destination.id, kind: 'folder', path: destination.path, keep: destination.keep });
    if (!dir) continue;
    for (const backup of backupsIn(dir)) items.push(offerBackup({ source: 'folder', where: dir, file: backup.file, name: backup.name, size: backup.size, at: backup.at }));
  }
  // On the Drive, as the server last listed it (the app holds no key to it).
  for (const backup of report?.drive?.backups ?? []) {
    if (typeof backup.id === 'string') items.push(offerBackup({ source: 'gdrive', where: report.drive.account ?? '', drive: backup.id, name: backup.name, size: backup.size, at: backup.at }));
  }
  items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { ok: true, items, driveListedAt: report?.drive?.listedAt ?? null };
}, { lab: true });

answer('backup:choose-file', async (event) => {
  const owner = ownerOf(event);
  /** @type {Electron.OpenDialogOptions} */
  const options = { title: t('اختار ملف النسخة الاحتياطية', 'Choose the backup file'), properties: ['openFile', 'dontAddToRecent'], filters: [{ name: 'Space Lab backup', extensions: ['slbackup'] }] };
  const picked = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
  const file = picked.filePaths[0];
  if (picked.canceled || !file) return { ok: false, reason: 'cancelled' };
  try {
    const stat = fs.statSync(file);
    return { ok: true, item: offerBackup({ source: 'file', where: path.dirname(file), file, name: path.basename(file), size: stat.size, at: stat.mtime.toISOString() }) };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}, { lab: true });

answer('backup:restore', async (event, input) => {
  const target = backupServer();
  if (!target.ok) return target;
  const entry = offeredBackups.get(String(input?.id ?? ''));
  if (!entry) return { ok: false, reason: 'unknown-backup' };
  const passphrase = String(input?.passphrase ?? '').trim();
  if (passphrase.length < 8 || passphrase.length > 400 || /[\r\n]/.test(passphrase)) return { ok: false, reason: 'bad-passphrase' };
  const owner = ownerOf(event);
  const when = new Date(entry.at).toLocaleString(store.config.preferences.language === 'en' ? 'en-GB' : 'ar-EG');
  /** @type {Electron.MessageBoxOptions} */
  const question = {
    type: 'warning',
    title: 'Space Lab',
    noLink: true,
    buttons: [t('استرجاع', 'Restore'), t('إلغاء', 'Cancel')],
    defaultId: 1,
    cancelId: 1,
    message: t(`استرجاع نسخة ${when}؟`, `Restore the backup of ${when}?`),
    detail: t(
      'يطلب ويندوز موافقتك. النسخة تتفك وتتراجع كلها الأول والمعمل شغال، وبعدين السيرفر يقف حوالي دقيقة ويرجع على بياناتها — على كل أجهزة المعمل. أي حاجة اتسجلت بعد وقت النسخة مش هتظهر. البيانات الحالية ما بتتمسحش: بتفضل محفوظة جنبها.',
      'Windows asks for your permission. The backup is opened and checked in full first, with the laboratory running; then the server stops for about a minute and comes back on its data — on every PC of the laboratory. Anything recorded after the backup was made will not be there. The current data is not deleted: it is kept beside it.',
    ),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
  if (response !== 0) return { ok: false, reason: 'cancelled' };
  const secret = path.join(app.getPath('temp'), `space-lab-restore-${randomUUID()}.txt`);
  const out = path.join(app.getPath('temp'), `space-lab-restore-${randomUUID()}.json`);
  restartingServer = true;
  let result;
  try {
    fs.writeFileSync(secret, passphrase, { mode: 0o600 });
    const source = entry.source === 'gdrive' ? `--drive=${entry.drive}` : `--file=${entry.file}`;
    const code = await runElevated(target.server.node, [path.join(target.server.programDir, 'restore.js'), 'bring-back', source, `--passphrase-file=${secret}`, `--data-dir=${target.dataDir}`, `--out=${out}`]);
    result = readOut(out, code);
  } finally {
    restartingServer = false;
    fs.rmSync(secret, { force: true });
  }
  if (!result.ok) return { ok: false, reason: result.reason === 'cancelled' ? 'cancelled' : 'failed', message: result.message };
  // The laboratory is another one's data now: its page from the start (signed in again).
  if (mainWindow && !mainWindow.isDestroyed()) {
    const next = await dashboardUrl().catch(() => null);
    if (next) setTimeout(() => void mainWindow?.loadURL(next).catch(() => undefined), 1500);
  }
  return { ok: true, documents: typeof result.documents === 'number' ? result.documents : null, laboratory: result.laboratory ?? null };
}, { lab: true });

answer('app:open-logs', () => shell.openPath(path.join(app.getPath('userData'), 'connector', 'logs')), { lab: true });
answer('app:open-lab', () => openDashboard());
/** The settings window — from the lab page, for what only it does: installing the server here. */
answer('app:open-settings', () => openSettings(), { lab: true });

// ── this app's own updates (D27) ────────────────────────────────────────────

/** Versions already announced in a Windows notification while this copy runs: once each. */
const announced = new Set();

updater.on('status', (/** @type {import('./updates').UpdateStatus} */ status) => {
  tell('update:status', status);
  updateTray();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setProgressBar(status.state === 'downloading' && status.progress ? status.progress.received / status.progress.total : -1);
  }
  const version = status.release?.version;
  if (status.state === 'available' && version && !announced.has(version) && !SELF_TEST && SystemNotification.isSupported()) {
    announced.add(version);
    const note = new SystemNotification({
      title: t('تحديث جديد لـ Space Lab', 'A Space Lab update'),
      body: t(`الإصدار ${version} متاح — اضغط للتحديث.`, `Version ${version} is available — click to update.`),
      icon: ICON,
    });
    note.on('click', () => void promptUpdate());
    note.show();
  }
});

const megabytes = (/** @type {number} */ bytes) => `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;

/**
 * The update from the shell alone — the tray, the notification — for a
 * laboratory whose screens do not have the *Updates* tab yet (an offline
 * server's screens come from the server). Looks first when nothing is known;
 * `told`: say so when there is nothing newer.
 */
async function promptUpdate({ told = false } = {}) {
  let status = updater.status();
  if (status.state === 'ready') return installUpdate(null);
  if (status.state === 'downloading') return;
  if (!status.release || status.state === 'error') status = await updater.check();
  const release = status.release;
  if (!release) {
    if (!told) return;
    const failed = status.state === 'error';
    await dialog.showMessageBox({
      type: failed ? 'warning' : 'info',
      title: 'Space Lab',
      noLink: true,
      message: failed ? t('تعذّر البحث عن تحديثات.', 'Could not look for updates.') : t('هذا أحدث إصدار.', 'This is the latest version.'),
      detail: failed ? `${status.error?.reason ?? ''}` : `Space Lab ${app.getVersion()}`,
    });
    return;
  }
  const notes = (store.config.preferences.language === 'en' ? release.notes.en : release.notes.ar) || '';
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'Space Lab',
    noLink: true,
    buttons: [t('تنزيل وتثبيت', 'Download and install'), t('لاحقًا', 'Later')],
    defaultId: 0,
    cancelId: 1,
    message: t(`الإصدار ${release.version} من Space Lab متاح.`, `Space Lab ${release.version} is available.`),
    detail: [t(`الإصدار الحالي ${app.getVersion()} · حجم التنزيل ${megabytes(release.size)}`, `You have ${app.getVersion()} · download ${megabytes(release.size)}`), notes].filter(Boolean).join('\n\n'),
  });
  if (response !== 0) return;
  const done = await updater.download();
  if (done.state === 'ready') return installUpdate(null);
  await dialog.showMessageBox({
    type: 'warning',
    title: 'Space Lab',
    noLink: true,
    message: t('لم يكتمل تنزيل التحديث.', 'The update did not download.'),
    detail: t(`السبب: ${done.error?.reason ?? ''}. ما وصل محفوظ، وتكمل المحاولة التالية من حيث توقف.`, `Why: ${done.error?.reason ?? ''}. What arrived is kept; the next try carries on from there.`),
  });
}

/**
 * Runs the downloaded installer and closes this app for it — after asking, in
 * this process's own dialog, whoever asked (the lab page, the tray). Only an
 * installer measured again now (`installerToRun`).
 *
 * @param {BrowserWindow | null} owner
 * @returns {Promise<{ ok: boolean, reason?: string, message?: string }>}
 */
async function installUpdate(owner) {
  const version = updater.status().release?.version ?? '';
  const installer = await updater.installerToRun();
  if (!installer) return { ok: false, reason: 'not-ready' };
  /** @type {Electron.MessageBoxOptions} */
  const options = {
    type: 'question',
    title: 'Space Lab',
    noLink: true,
    buttons: [t('ثبّت الآن', 'Install now'), t('لاحقًا', 'Later')],
    defaultId: 0,
    cancelId: 1,
    message: t(`تثبيت الإصدار ${version} الآن؟`, `Install version ${version} now?`),
    detail: t(
      'يُغلق Space Lab ويُثبَّت الإصدار الجديد ثم يفتح من جديد، في دقيقة تقريبًا. النتائج التي استلمها الجهاز محفوظة عليه، ويتوقف استقبال نتائج الأجهزة خلال هذه الدقيقة فقط.',
      'Space Lab closes, installs the new version and opens again — about a minute. Results this PC has received stay saved on it; the analysers are not listened to during that minute only.',
    ),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
  if (response !== 0) return { ok: false, reason: 'cancelled' };
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(installer, [...INSTALLER_ARGS], { detached: true, stdio: 'ignore' });
      child.once('spawn', resolve);
      child.once('error', reject);
      child.unref();
    });
  } catch (error) {
    return { ok: false, reason: 'start-failed', message: /** @type {Error} */ (error).message };
  }
  // The installer waits for this app to close; the answer reaches the page first.
  quitting = true;
  setTimeout(() => app.quit(), 300);
  return { ok: true };
}

answer('update:status', () => updater.status(), { lab: true });
answer('update:check', () => updater.check(), { lab: true });
answer('update:download', () => updater.download(), { lab: true });
answer('update:install', (event) => installUpdate(ownerOf(event)), { lab: true });

// ── the laboratory server this app carries (D29) ────────────────────────────

/** The bundle the current offer was made from: checked when offered, and every file again by the updater. */
let serverUpdateBundle = /** @type {string | null} */ (null);
/** @type {Promise<import('./server-update').ServerUpdateOutcome | { ok: false, reason: 'up-to-date' }> | null} One update at a time. */
let applyingServerUpdate = null;
/** Server versions already announced in a Windows notification while this copy runs: once each. */
const serverAnnounced = new Set();

const isServerPc = () => ['standalone', 'host'].includes(String(store.config.deployment.profile));

/** @param {Partial<ServerUpdateStatus>} patch */
function setServerUpdate(patch) {
  serverUpdate = { ...serverUpdate, ...patch };
  tell('server-update:status', serverUpdate);
  updateTray();
}

/**
 * Looks again: the server installed here (a server PC only) and the one this
 * app carries, whose signature is checked now — a bundle this copy does not
 * trust is never offered. Leaves a running update alone.
 *
 * @returns {Promise<ServerUpdateStatus>}
 */
async function refreshServerUpdate() {
  if (serverUpdate.state === 'updating') return serverUpdate;
  const server = isServerPc() ? installedServer(serverDataDir()) : null;
  /** @type {string | null} */
  let bundled = null;
  serverUpdateBundle = null;
  const found = server ? bundledServerMedia() : null;
  /** @type {string | null} why a light server the app carries cannot update this one */
  let needsFull = null;
  if (found) {
    const checked = await verifyBundle(found.bundle, { contents: false, allowUnsigned: allowUnsignedMedia(), keys: selfTestKeys });
    if (checked.ok && typeof checked.manifest?.version === 'string') {
      bundled = checked.manifest.version;
      serverUpdateBundle = found.bundle;
      // A LIGHT server (only what changed) is offered only where it can be
      // applied: this server's updater assembles, and has the rest installed.
      // The update itself checks every byte again (versions.js fillFromInstalled).
      if (server && serverUpdateAvailable(server.version, bundled)) {
        const root = path.dirname(path.dirname(server.programDir));
        const fit = await canApply(found.bundle, checked.manifest, root).catch(() => ({ ok: false, reason: 'needs-full' }));
        if (!fit.ok) {
          needsFull = fit.reason ?? 'needs-full';
          serverUpdateBundle = null;
        }
      }
    }
  }
  setServerUpdate({
    state: serverUpdateBundle && serverUpdateAvailable(server?.version, bundled) ? 'available' : 'none',
    installed: server?.version ?? null,
    bundled,
    needsFull,
  });
  return serverUpdate;
}

/** @param {BrowserWindow} window */
async function showUpdatingServer(window) {
  const ar = store.config.preferences.language !== 'en';
  await window.loadURL(dataUrl(updatingServerPage({ ar, from: serverUpdate.installed ?? '', to: serverUpdate.bundled ?? '' }))).catch(() => undefined);
}

/** @param {BrowserWindow | null} owner */
async function confirmServerUpdate(owner) {
  const { installed, bundled } = serverUpdate;
  const host = store.config.deployment.profile === 'host';
  /** @type {Electron.MessageBoxOptions} */
  const options = {
    type: 'question',
    title: 'Space Lab',
    noLink: true,
    buttons: [t('حدّث الآن', 'Update now'), t('لاحقًا', 'Later')],
    defaultId: 0,
    cancelId: 1,
    message: t(`تحديث سيرفر المعمل إلى الإصدار ${bundled}؟`, `Update the laboratory server to version ${bundled}?`),
    detail: t(
      `يعمل سيرفر المعمل على هذا الكمبيوتر بالإصدار ${installed}، ويحمل البرنامج الإصدار ${bundled} ومعه شاشات المعمل الجديدة. يطلب ويندوز موافقتك، ثم: نسخة احتياطية، ويتوقف السيرفر دقيقة تقريبًا${host ? ' ومعه الكمبيوترات المرتبطة به' : ''}، وإن لم يعمل الإصدار الجديد يعود السابق وحده. بضع دقائق في المجموع.`,
      `The laboratory server on this PC runs version ${installed}; the app carries ${bundled}, with the laboratory's new screens. Windows asks for your permission, then: a backup, the server stops for about a minute${host ? ', and the PCs paired with it with it' : ''}, and if the new version does not start the previous one comes back by itself. A few minutes in all.`,
    ),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
  return response === 0;
}

/**
 * Updates the laboratory server on this PC to the one this app carries: asks
 * (unless `asked`), then runs the INSTALLED server's updater elevated — see
 * server-update.js for why that one — while the window says what is
 * happening, and opens the laboratory again on its new screens. One at a time.
 *
 * @param {BrowserWindow | null} owner
 * @param {{ asked?: boolean }} [options]
 */
function applyServerUpdate(owner, { asked = false } = {}) {
  applyingServerUpdate ??= runServerUpdate(owner, asked).finally(() => {
    applyingServerUpdate = null;
  });
  return applyingServerUpdate;
}

/**
 * @param {BrowserWindow | null} owner
 * @param {boolean} asked
 * @returns {Promise<import('./server-update').ServerUpdateOutcome | { ok: false, reason: 'up-to-date' }>}
 */
async function runServerUpdate(owner, asked) {
  await refreshServerUpdate();
  const server = installedServer(serverDataDir());
  const bundle = serverUpdateBundle;
  const to = serverUpdate.bundled;
  if (serverUpdate.state !== 'available' || !server || !bundle || !to) return { ok: false, reason: 'up-to-date' };
  if (!asked && !(await confirmServerUpdate(owner))) return { ok: false, reason: 'cancelled' };

  const from = server.version;
  const id = randomUUID();
  const out = path.join(app.getPath('temp'), `space-lab-server-update-${id}.json`);
  const log = path.join(app.getPath('temp'), `space-lab-server-update-${id}.log`);
  setServerUpdate({ state: 'updating', error: null, done: null });
  createMainWindow();
  const window = /** @type {BrowserWindow} */ (mainWindow);
  await showUpdatingServer(window);
  window.show();
  window.setProgressBar(2, { mode: 'indeterminate' });

  const { file, args } = serverUpdateCommand({ node: server.node, programDir: server.programDir, bundle, out, log });
  const code = await runElevated(file, args);
  let written = null;
  try {
    written = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    // An updater from before --out, or none ran (the person said no to Windows).
  }
  const lastLine = lastLogLine(log);
  fs.rmSync(out, { force: true });
  fs.rmSync(log, { force: true });
  const installedAfter = installedServer(serverDataDir())?.version ?? null;
  const outcome = serverUpdateOutcome({ written, code, installedAfter, from, to });

  if (!window.isDestroyed()) window.setProgressBar(-1);
  const failure = outcome.ok ? null : /** @type {{ reason: 'cancelled' | 'rolled-back' | 'failed', message?: string }} */ (outcome);
  if (!failure) {
    setServerUpdate({ state: 'none', installed: installedAfter ?? to, error: null, done: { from, to } });
    // The new screens, all of them: servers before 1.1.2 let the window keep every file
    // that keeps its name (the translations, the icons) for a year — see static-cache.js.
    await session.defaultSession.clearCache().catch(() => undefined);
  } else {
    const message = failure.message || lastLine;
    setServerUpdate({ state: 'none', error: failure.reason === 'cancelled' ? null : { reason: failure.reason, ...(message ? { message } : {}) } });
    // Offered again: the bundle is still here, and the server still behind it.
    await refreshServerUpdate();
    if (failure.reason !== 'cancelled') {
      errorReporter.capture(new Error(`Server update ${from} → ${to} failed: ${failure.reason}${message ? ` — ${message}` : ''}`.slice(0, 500)), 'server-update');
    }
  }
  await openDashboard();
  if (failure?.reason === 'cancelled') return outcome;
  await tellServerUpdateOutcome(failure?.reason ?? null, from, to);
  return outcome;
}

/**
 * @param {'rolled-back' | 'failed' | null} failed null: it worked
 * @param {string} from
 * @param {string} to
 */
async function tellServerUpdateOutcome(failed, from, to) {
  const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const why = failed ? serverUpdate.error?.message ?? '' : '';
  const host = store.config.deployment.profile === 'host';
  /** @type {Electron.MessageBoxOptions} */
  const options = !failed
    ? {
        type: 'info',
        title: 'Space Lab',
        noLink: true,
        message: t(`تم تحديث سيرفر المعمل إلى الإصدار ${to}.`, `The laboratory server is now version ${to}.`),
        detail: [
          t('أُخذت نسخة احتياطية قبل التحديث.', 'A backup was taken first.'),
          host ? t('الكمبيوترات المرتبطة بالسيرفر تأخذ الشاشات الجديدة عند إعادة تحميلها.', 'PCs paired with this server get the new screens when they reload.') : '',
        ]
          .filter(Boolean)
          .join(' '),
      }
    : failed === 'rolled-back'
      ? {
          type: 'warning',
          title: 'Space Lab',
          noLink: true,
          message: t(`لم يعمل الإصدار ${to}، فعاد سيرفر المعمل إلى الإصدار ${from}.`, `Version ${to} did not start, so the laboratory server went back to ${from}.`),
          detail: t(`لم يُفقد شيء والمعمل يعمل كما كان.${why ? ` السبب: ${why}` : ''}`, `Nothing was lost and the laboratory works as before.${why ? ` Why: ${why}` : ''}`),
        }
      : {
          type: 'warning',
          title: 'Space Lab',
          noLink: true,
          message: t('لم يكتمل تحديث سيرفر المعمل.', 'The laboratory server update did not complete.'),
          detail: t(
            `السيرفر يعمل على الإصدار ${serverUpdate.installed ?? from}.${why ? ` السبب: ${why}.` : ''} يمكن المحاولة مرة أخرى من أيقونة Space Lab بجوار الساعة.`,
            `The server runs version ${serverUpdate.installed ?? from}.${why ? ` Why: ${why}.` : ''} Try again from the Space Lab icon by the clock.`,
          ),
        };
  if (owner) await dialog.showMessageBox(owner, options);
  else await dialog.showMessageBox(options);
}

/**
 * At start, on a server PC whose app carries a newer server: asks, in the
 * app's own dialog — or, when the app started hidden with Windows, says so in
 * a notification instead of a dialog nobody asked to see. "Later" leaves it in
 * the tray (and This PC → Updates) and asks again at the next start.
 *
 * @param {{ ask: boolean }} options
 */
async function offerServerUpdate({ ask }) {
  const status = await refreshServerUpdate().catch(() => null);
  if (status?.state !== 'available' || !status.bundled) return;
  if (ask) {
    await applyServerUpdate(mainWindow && !mainWindow.isDestroyed() ? mainWindow : null);
    return;
  }
  if (serverAnnounced.has(status.bundled) || !SystemNotification.isSupported()) return;
  serverAnnounced.add(status.bundled);
  const note = new SystemNotification({
    title: t('تحديث لسيرفر المعمل', 'A laboratory server update'),
    body: t(`الإصدار ${status.bundled} جاهز للتثبيت على هذا الكمبيوتر — اضغط للتحديث.`, `Version ${status.bundled} is ready to install on this PC — click to update.`),
    icon: ICON,
  });
  note.on('click', () => void applyServerUpdate(null));
  note.show();
}

answer('server-update:status', () => refreshServerUpdate(), { lab: true });
answer('server-update:apply', (event) => applyServerUpdate(ownerOf(event)), { lab: true });

// ── the branch copy: what the lab page asks (D37) ───────────────────────────

/**
 * The copy on this PC, for *This PC → Working without internet* and for the
 * copy's own banner: whether this PC could hold one, holds one, or has a
 * laboratory server of its own instead; whether the window shows it; and the
 * copy's own account of itself (`GET /copy`).
 */
answer('copy:status', async () => {
  const { profile } = store.config.deployment;
  const settings = readCopySettings(serverDataDir());
  const installed = serverInstalled();
  const paired = copyPaired();
  const target = copyTarget();
  return {
    profile,
    canInstall: profile === 'online' && !installed && !paired,
    installed: installed && settings !== null,
    otherServer: installed && settings === null,
    laboratory: settings ? { id: settings.tenantId, code: settings.code, name: settings.name } : null,
    // An online PC paired with its branch's copy PC (D37 step 3): where it is.
    paired: paired ? { url: store.config.deployment.host.url, fingerprint: store.config.deployment.host.fingerprint } : null,
    onCopy,
    copy: target ? await copyCall(target.api, 'GET') : null,
  };
}, { lab: true });

/**
 * Pairs this online PC with the PC of its branch that holds the copy (D37 step
 * 3), with a code from that PC's *This PC → Working without internet* — the
 * same pairing as a LAN client's (pinned certificate, device token), but this
 * PC stays ONLINE: the copy PC is only shown while the cloud cannot be
 * reached. It must be a copy, and of the laboratory the page shows
 * (`laboratory`, its code); anything else is unpaired again at once.
 */
answer('copy:pair', async (_event, input) => {
  const { profile } = store.config.deployment;
  if (profile !== 'online') return { ok: false, reason: 'not-online' };
  if (serverInstalled()) return { ok: false, reason: readCopySettings(serverDataDir()) ? 'installed' : 'server-here' };
  if (onCopy) return { ok: false, reason: 'on-copy' };
  const url = normalizeUrl(input?.url);
  const code = String(input?.code ?? '');
  const laboratory = String(input?.laboratory ?? '').trim().toLowerCase();
  if (!/^https:\/\//.test(url)) return { ok: false, reason: 'https-required' };
  let paired;
  try {
    paired = await pairWithHost({ url, code });
  } catch (error) {
    return { ok: false, reason: /** @type {any} */ (error).reason ?? 'unreachable', message: /** @type {Error} */ (error).message };
  }
  const before = structuredClone(store.config.deployment.host);
  try {
    store.changeDeployment({ host: { ...paired, copy: true } });
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, reason: 'invalid', problems: error.problems };
    throw error;
  }
  await syncDeviceCookie();
  const view = await copyCall(/** @type {NonNullable<ReturnType<typeof copyTarget>>} */ (copyTarget()).api, 'GET');
  const wrong = !view?.enabled ? 'not-a-copy' : laboratory && view.laboratory?.code !== laboratory ? 'other-laboratory' : null;
  if (wrong) {
    await session.defaultSession.cookies.remove(url, 'space_device').catch(() => undefined);
    store.changeDeployment({ host: { ...before, copy: before.copy === true } });
    return { ok: false, reason: wrong };
  }
  return { ok: true, settings: publicSettings() };
}, { lab: true });

/** No longer paired with the branch's copy: the window then has nowhere to go when the cloud is gone. */
answer('copy:unpair', async () => {
  if (!copyPaired()) return { ok: true };
  if (onCopy) return { ok: false, reason: 'on-copy' };
  const { url } = store.config.deployment.host;
  await session.defaultSession.cookies.remove(url, 'space_device').catch(() => undefined);
  store.changeDeployment({ host: { url: '', fingerprint: '', deviceId: '', token: '', copy: false } });
  return { ok: true, settings: publicSettings() };
}, { lab: true });

/**
 * Installs the server on this PC as a branch copy of the laboratory the page
 * shows — the media the installer carries, every file checked, elevated
 * (Windows asks), after a question in this process's own dialog. The cloud's
 * address is this PC's, never the page's. No password and no recovery sheet:
 * a copy has no owner of its own; the laboratory registers it next
 * (`copy:request`, then `POST /branch-copies` online).
 */
answer('copy:install', async (event, given) => {
  const { profile, cloudUrl } = store.config.deployment;
  if (profile !== 'online' || !cloudUrl) return { ok: false, reason: 'not-online' };
  if (serverInstalled()) return { ok: false, reason: readCopySettings(serverDataDir()) ? 'installed' : 'server-here' };
  const lab = copyLaboratory(given?.laboratory);
  if (!lab) return { ok: false, reason: 'invalid' };
  await useBundledMedia();
  if (!chosenMedia) return { ok: false, reason: 'no-media' };
  if (chosenMedia.light) return { ok: false, reason: 'light-media', fullDownload: fullDownloadUrl() };
  if (!chosenMedia.winsw || !chosenMedia.mongodb) return { ok: false, reason: 'no-media' };
  const owner = ownerOf(event);
  /** @type {Electron.MessageBoxOptions} */
  const question = {
    type: 'question',
    title: 'Space Lab',
    buttons: [t('احتفظ بنسخة هنا', 'Keep a copy here'), t('إلغاء', 'Cancel')],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
    message: t('نسخة من المعمل على الجهاز ده؟', 'A copy of the laboratory on this PC?'),
    detail: t(
      'الجهاز ده هيحتفظ بنسخة كاملة من المعمل — التحاليل والأسعار وتصاميم التقارير والمجموعات والمرضى — بتتحدث مع كل تغيير أونلاين، والفرع يشتغل عليها لو النت فصل. بتاخد حوالي ٤٠٠ ميجا، وويندوز هيطلب صلاحية المسؤول.',
      'This PC will keep a whole copy of the laboratory — tests, prices, report designs, groups and patients — kept current with every change online, for the branch to work on when the internet is cut. It takes about 400 MB, and Windows will ask for administrator rights.',
    ),
  };
  const { response } = owner ? await dialog.showMessageBox(owner, question) : await dialog.showMessageBox(question);
  if (response !== 0) return { ok: false, reason: 'cancelled' };
  // Every file: the bundle's node.exe and install.js are about to run with administrator rights.
  const checked = await verifyBundle(chosenMedia.bundle, { allowUnsigned: allowUnsignedMedia(), keys: selfTestKeys });
  if (!checked.ok) return { ok: false, reason: 'refused', message: checked.detail ? `${checked.reason}: ${checked.detail}` : checked.reason };
  const temp = app.getPath('temp');
  const id = randomUUID();
  const out = path.join(temp, `space-lab-copy-${id}.out.json`);
  installLog = path.join(temp, `space-lab-copy-${id}.log`);
  const args = [
    path.join(chosenMedia.bundle, 'server', 'install.js'),
    `--bundle=${chosenMedia.bundle}`,
    `--winsw=${chosenMedia.winsw}`,
    `--out=${out}`,
    `--log=${installLog}`,
    `--copy-of=${apiFromAppUrl(cloudUrl)}`,
    `--tenant-id=${lab.id}`,
    `--code=${lab.code}`,
    `--name-ar=${lab.name.ar}`,
    `--name-en=${lab.name.en}`,
  ];
  const code = await runElevated(path.join(chosenMedia.bundle, 'node', 'node.exe'), args);
  let result;
  try {
    result = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    return { ok: false, reason: code === 1223 ? 'cancelled' : 'failed' };
  } finally {
    fs.rmSync(out, { force: true });
  }
  if (result.error) return { ok: false, reason: 'failed', message: result.error };
  updateTray();
  return { ok: true, version: result.version };
}, { lab: true });

/**
 * The copy's own signed request (its installation key, made at setup), for
 * the page to register it online with `POST /branch-copies` — waited for
 * while the server starts, up to three minutes.
 */
answer('copy:request', async () => {
  if (!readCopySettings(serverDataDir())) return { ok: false, reason: 'no-copy' };
  for (const deadline = Date.now() + 180_000; Date.now() < deadline; ) {
    const request = await copyCall({ localApi: LOCAL_API }, 'GET', '/registration-request');
    if (request?.installation && request?.signature) return { ok: true, request };
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return { ok: false, reason: 'server-down' };
}, { lab: true });

/** A round with the cloud now (the copy's "Sync now"). */
answer('copy:sync', () => {
  const target = copyTarget();
  return target ? copyCall(target.api, 'POST', '/sync', 60_000) : null;
}, { lab: true });

/** Back online, from the copy's banner. */
answer('copy:return', () => returnToCloud(), { lab: true });

// ── the app ─────────────────────────────────────────────────────────────────

app.on('second-instance', () => void openDashboard());

app.whenReady().then(async () => {
  store.load();
  serveAppPages(bundledLabBuild, CONTENT_TYPES);
  // Permissions are granted to the laboratory's own origin only, as it is now.
  hardenSession(session.defaultSession, (origin) => origin !== null && origin === appOrigin());
  // A LAN client: the paired server's key, and this PC's credential for it.
  pinLaboratoryServer(session.defaultSession);
  await syncDeviceCookie().catch(() => undefined);
  createMenu();
  createTray();
  startConnector();
  // The self-test probes when it means to: never the internet on its own.
  if (SELF_TEST) return selfTest();
  errorReporter.start();
  void probeLab();
  // Every 30 s; every 10 s on an online PC holding a branch copy (D37), so the branch is not kept waiting.
  let lastProbe = Date.now();
  setInterval(() => {
    if (Date.now() - lastProbe < (copyTarget() ? COPY_PROBE_EVERY_MS : PROBE_EVERY_MS) - 1000) return;
    lastProbe = Date.now();
    void probeLab();
  }, COPY_PROBE_EVERY_MS);
  setTimeout(() => void updater.check(), FIRST_UPDATE_CHECK_MS);
  setInterval(() => void updater.check(), UPDATE_CHECK_EVERY_MS);
  if (process.argv.includes('--hidden') && store.config.preferences.startHidden) {
    void offerServerUpdate({ ask: false });
    return;
  }
  await openDashboard();
  // After the app has updated itself, the server it carries is newer than the one here (D29).
  void offerServerUpdate({ ask: true });
});

async function selfTest() {
  /** @type {string[]} */
  const lines = [];
  const check = (/** @type {string} */ label, /** @type {boolean} */ ok, /** @type {unknown} */ detail = '') =>
    lines.push(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === '' ? '' : ` — ${JSON.stringify(detail)}`}`);
  try {
    const win = new BrowserWindow({ show: false, webPreferences: webPreferences({ packaged: PACKAGED, preload: SETTINGS_PRELOAD }) });
    settingsWindow = win;
    await win.loadURL(SETTINGS_URL);
    const js = (/** @type {string} */ code) => win.webContents.executeJavaScript(code);
    /** Polls until `condition` holds in the page or `ms` pass: the lab app renders when its answers arrive. */
    const waitIn = async (/** @type {string} */ condition, ms = 20_000) => {
      for (let waited = 0; waited < ms; waited += 250) {
        if (await js(condition).catch(() => false)) return true;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return false;
    };
    const stateText = "(document.querySelector('[data-connector-state]')?.textContent ?? '').trim()";

    const drawn = await waitIn("!!document.querySelector('app-setup-page [data-setup-title]')");
    check('the settings window shows the lab app’s own setup screen, from the build bundled with the app (D22)', drawn && (await js('location.href')).startsWith(SETTINGS_URL), await js('location.href'));
    const title = await js("document.querySelector('[data-setup-title]')?.textContent.trim()");
    check('the settings page renders, in Arabic, right to left', title === 'إعداد هذا الكمبيوتر' && (await js('document.dir')) === 'rtl', title);
    check('it reaches the main process through its bridge only', (await js('typeof window.desktop.saveSettings')) === 'function' && (await js('typeof require')) === 'undefined');
    check(
      'it keeps only the setup: the connector, accounts and paired PCs are the lab page’s (D21)',
      (await js("typeof window.desktop.serverAccounts === 'undefined' && typeof window.desktop.hostAdmin === 'undefined'")) === true,
    );
    const violated = await js(`new Promise((resolve) => {
      document.addEventListener('securitypolicyviolation', (e) => resolve(e.violatedDirective), { once: true });
      fetch('https://example.com/').catch(() => undefined);
      setTimeout(() => resolve('no violation'), 3000);
    })`);
    check('…and connects to nothing but itself: its policy refuses the network', String(violated).startsWith('connect-src'), violated);
    if (serverInstalled()) {
      check('a fresh install on a PC that has the server already: the settings, not the activation', await waitIn("!!document.querySelector('[data-settings]') && !document.querySelector('[data-install-panel]')"));
    } else {
      check(
        'a fresh install opens on activation (D24): the key alone, the two other answers beneath, no settings',
        await waitIn(
          "!!document.querySelector('[data-install-panel] [data-key]') && !document.querySelector('[data-owner]') && document.querySelectorAll('[data-choice]').length === 2 && !document.querySelector('[data-settings]')",
        ),
      );
    }
    const info = await js('window.desktop.serverInstallInfo()');
    check('it knows whether this PC has the server, and which MongoDB servers are installed', typeof info.installed === 'boolean' && Array.isArray(info.mongods), info);
    const noMedia = await js("window.desktop.installServer({ setupKey: 'x' })");
    check(
      'installing the server needs media — the one the app carries, or one chosen; the page never names a program to run',
      noMedia.ok === false && (noMedia.reason === 'no-media' || noMedia.reason === 'installed' || (bundledServerMedia() !== null && noMedia.reason === 'invalid')),
      noMedia,
    );
    const setupKeyText = Buffer.from(JSON.stringify({ v: 1, id: '6a3a23fb5248934a9c821ef8', code: 'selftest', name: { ar: 'اختبار', en: 'Self test' } })).toString('base64url');
    const named = await js(`window.desktop.identify(${JSON.stringify(setupKeyText)})`);
    check('a setup key names its laboratory with no network at all', named.ok === true && named.offline === true && named.laboratory?.code === 'selftest', named);
    if (!PACKAGED) {
      // A developer's copy may point at another platform: here, one that is not there.
      const before = process.env.SPACE_LAB_PLATFORM_API;
      process.env.SPACE_LAB_PLATFORM_API = 'http://127.0.0.1:9';
      const unreachable = await js("window.desktop.identify('SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81')");
      if (before === undefined) delete process.env.SPACE_LAB_PLATFORM_API;
      else process.env.SPACE_LAB_PLATFORM_API = before;
      check('an activation key is looked up online — with no platform to reach, it says so', unreachable.ok === false && unreachable.reason === 'unreachable', unreachable);
    }
    check('nonsense is neither key', (await js("window.desktop.identify('hello')"))?.reason === 'invalid');
    if (!serverInstalled()) {
      // Media altered after it was chosen (signature still good): refused before
      // anything on it runs. Never elevated here, whatever happens.
      const { generateKeyPairSync } = require('node:crypto');
      const { writeManifest } = require('../../server/bundle');
      const key = generateKeyPairSync('ed25519');
      const media = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-self-test-media-'));
      const bundle = path.join(media, 'server');
      for (const [name, text] of Object.entries({ 'server/node/node.exe': '', 'server/server/install.js': 'process.exit(1);\n', 'SpaceLabServer-WinSW.exe': '', 'mongod.exe': '' })) {
        fs.mkdirSync(path.dirname(path.join(media, name)), { recursive: true });
        fs.writeFileSync(path.join(media, name), text);
      }
      await writeManifest(bundle, { version: '1.0.0', kid: 'selftest-1', privateKeyPem: key.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
      fs.writeFileSync(path.join(bundle, 'server', 'install.js'), 'process.exit(0); // altered after signing\n');
      selfTestKeys = { 'selftest-1': key.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
      process.env.SPACE_LAB_ADMIN_NO_ELEVATION = '1';
      chosenMedia = { bundle, winsw: path.join(media, 'SpaceLabServer-WinSW.exe'), version: '1.0.0' };
      const setupKey = Buffer.from(JSON.stringify({ v: 1, id: '6a3a23fb5248934a9c821ef8', code: 'selftest', name: { ar: 'اختبار', en: 'Self test' } })).toString('base64url');
      // What the page sends (D24): the key and the owner's account; the recovery secrets are made here.
      const input = { setupKey, username: 'owner', ownerPassword: 'OwnerPass!1', ownerPasswordAgain: 'OwnerPass!1', mongod: path.join(media, 'mongod.exe'), lan: false };
      const tampered = await js(`window.desktop.installServer(${JSON.stringify(input)})`);
      check('media altered after it was chosen is refused before anything on it runs', tampered.ok === false && tampered.reason === 'refused' && /changed-file/.test(tampered.message ?? ''), tampered);
      chosenMedia = null;
      selfTestKeys = undefined;
      delete process.env.SPACE_LAB_ADMIN_NO_ELEVATION;
      fs.rmSync(media, { recursive: true, force: true });
    }
    await probeLab();
    const firstLook = await js('window.desktop.connection()');
    check('the laboratory card says: not set up', firstLook?.state === 'not-set-up' && firstLook?.label?.ar === 'لم يُضبط بعد', firstLook);

    // The self-test cannot click a dialog: record the question and give a set answer.
    /** @type {boolean[]} */
    const asked = [];
    let reply = false;
    confirmDeploymentChange = async () => {
      asked.push(reply);
      return reply;
    };

    const saved = await js(
      "window.desktop.saveSettings({ profile: 'online', cloudUrl: 'https://lab.example.com/', serverUrl: '', connectorKey: 'lck_selftest_abcd', language: 'ar' })",
    );
    check('setting up a fresh install asks nothing and saves the profile', asked.length === 0 && saved.profile === 'online' && saved.deployment === 'changed', saved);
    check('a saved key is never sent back to a window', !JSON.stringify(saved).includes('lck_selftest') && saved.keyHint === 'abcd', saved);
    check('the server is worked out from the lab address', saved.suggestedServer === 'https://lab.example.com/api', saved.suggestedServer);

    const declined = await js(
      "window.desktop.saveSettings({ profile: 'standalone', cloudUrl: 'https://lab.example.com', serverUrl: '', connectorKey: '', language: 'ar' })",
    );
    check(
      'switching to offline asks first, and a "no" changes nothing',
      asked.length === 1 && declined.deployment === 'cancelled' && store.config.deployment.profile === 'online',
      { asked, deployment: declined.deployment, profile: store.config.deployment.profile },
    );
    reply = true;
    const otherLab = await js(
      "window.desktop.saveSettings({ profile: 'online', cloudUrl: 'https://other-lab.example.com', serverUrl: '', connectorKey: '', language: 'ar' })",
    );
    check('pointing at another laboratory asks too', asked.length === 2 && otherLab.deployment === 'changed' && otherLab.cloudUrl === 'https://other-lab.example.com', otherLab);
    await js(
      "window.desktop.saveSettings({ profile: 'online', cloudUrl: 'https://lab.example.com', serverUrl: '', connectorKey: '', language: 'ar' })",
    );
    const onDisk = fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8');
    check(
      safeStorage.isEncryptionAvailable() ? 'the key is stored encrypted' : 'no OS keychain here: the key is stored plain',
      safeStorage.isEncryptionAvailable() ? !onDisk.includes('lck_selftest') : onDisk.includes('lck_selftest'),
    );
    check('the connector restarted on the new server', connector?.status().serverUrl === 'https://lab.example.com/api', connector?.status().serverUrl);
    // The page read its settings when it opened — a fresh install, so the
    // activation, which shows no connector — and reads them again on a reload,
    // as after a person's own save.
    win.webContents.reload();
    const setUp = await waitIn("!!document.querySelector('[data-settings]')");
    check('once set up, the first-run activation is gone', setUp && (await js("!document.querySelector('[data-welcome]') && !document.querySelector('[data-install-panel]')")) === true);
    const followed = await waitIn(`${stateText} !== '' && ${stateText} !== 'لم يُضبط بعد'`, 5000);
    check('the page follows the connector', followed, await js(stateText));

    // The form no longer carries the connector or how the app starts (the lab
    // page sets them, D21): saving it must leave them as they are.
    store.savePreferences({ startHidden: true });
    await js("window.desktop.saveSettings({ profile: 'online', cloudUrl: 'https://lab.example.com', language: 'ar' })");
    check(
      'saving the settings window keeps the connector’s key and how the app starts, which it does not send',
      store.config.connector.key === 'lck_selftest_abcd' && store.config.preferences.startHidden === true,
      { hasKey: !!store.config.connector.key, startHidden: store.config.preferences.startHidden },
    );
    store.savePreferences({ startHidden: false });
    // As after a person's own save: the page reads its settings again.
    win.webContents.reload();
    check('…and reloads with them', await waitIn("!!document.querySelector('[data-settings]')"));

    await js("document.querySelector('[data-language] button').click()");
    const english = await waitIn("document.querySelector('[data-setup-title]')?.textContent.trim() === 'Setting up this PC' && document.dir === 'ltr'");
    check('it switches to English, left to right — and the tray and menus with it', english && store.config.preferences.language === 'en', {
      title: await js("document.querySelector('[data-setup-title]')?.textContent.trim()"),
      saved: store.config.preferences.language,
    });

    store.changeDeployment({ profile: 'standalone' });
    await probeLab();
    if (!serverInstalled()) {
      const said = await waitIn("(document.querySelector('[data-lab-connection]')?.textContent ?? '').includes('The laboratory server is not installed on this PC')", 5000);
      check('a server PC with no server installed says so, in the laboratory card', said, await js("document.querySelector('[data-lab-connection]')?.textContent.trim()"));
    }
    const url = await dashboardUrl();
    if (url) {
      const page = await (await fetch(url)).text();
      check('offline mode serves the bundled lab build', page.includes('<app-root'), page.slice(0, 80));
      const deep = await (await fetch(`${url}results/verification`)).text();
      check('a deep link is answered with the app', deep.includes('<app-root'));
      const outside = await fetch(`${url}..%2F..%2Fpackage.json`);
      check('nothing outside the build is served', !(await outside.text()).includes('"electron"'));
      await checkBoundary(url, check);
      // With a laboratory server running on this PC: the real app, signed in.
      if (process.env.SPACE_LAB_SELFTEST_LOGIN) await checkStandaloneLab(url, check, process.env.SPACE_LAB_SELFTEST_LOGIN);
    } else {
      check('offline mode finds a lab build (run `npx ng build lab`)', false, 'none found');
    }

    // A LAN client, paired through the settings window with a server running
    // on this PC:  SPACE_LAB_SELFTEST_CLIENT=<https url>|<pairing code>|<serviceCode:user:password>
    if (process.env.SPACE_LAB_SELFTEST_CLIENT) await checkClientProfile(js, check, process.env.SPACE_LAB_SELFTEST_CLIENT);

    // The bridge is loaded only into the settings window — but if it ever got
    // into another page, that page must still get no answers.
    const rogue = new BrowserWindow({ show: false, webPreferences: webPreferences({ packaged: PACKAGED, preload: SETTINGS_PRELOAD }) });
    await rogue.loadURL(dataUrl('<!doctype html><p>not the settings page</p>'));
    const rogueReply = await rogue.webContents.executeJavaScript("window.desktop.getSettings().then(() => 'answered', () => 'refused')");
    check('only the settings page itself gets answers from the main process', rogueReply === 'refused', rogueReply);
    rogue.destroy();
  } catch (error) {
    check('self-test ran to the end', false, /** @type {Error} */ (error).message);
  }
  console.log(lines.join('\n'));
  connector?.stop();
  offline?.close();
  app.exit(lines.some((line) => line.startsWith('FAIL')) ? 1 : 0);
}

/**
 * The lab window's boundary, tried from inside a real page: the bundled build,
 * guarded exactly as the lab window is.
 *
 * @param {string} url the bundled build's address
 * @param {(label: string, ok: boolean, detail?: unknown) => void} check
 */
async function checkBoundary(url, check) {
  /** @type {string[]} */
  const external = [];
  openExternal = async (target) => void external.push(target);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 500));

  const lab = new BrowserWindow({ show: false, webPreferences: webPreferences({ packaged: PACKAGED, preload: LAB_PRELOAD }) });
  guardContents(lab.webContents, { appOrigin, openExternal: (target) => openExternal(target), packaged: PACKAGED });
  // It stands in for the lab window: the bridge answers the lab window only.
  mainWindow = lab;
  await lab.loadURL(url);
  const inLab = (/** @type {string} */ code) => lab.webContents.executeJavaScript(code);
  const windows = () => BrowserWindow.getAllWindows().length;

  const bridge = await inLab("typeof window.spaceDesktop?.settings === 'function' && window.spaceDesktop.version === 1 && typeof require === 'undefined'");
  const answered = await inLab("window.spaceDesktop ? window.spaceDesktop.settings().then((s) => ('profile' in s ? 'answered' : 'odd'), () => 'refused') : 'no bridge'");
  check('the laboratory’s own page gets its bridge to this PC, and it answers (D21)', bridge === true && answered === 'answered', { bridge, answered });
  // What the bridge must and must not do — asked only of a bridge that is there (the check above already failed otherwise).
  if (bridge === true) {
    check('installing the server is not on the lab page’s bridge', (await inLab("'installServer' in window.spaceDesktop || 'chooseMedia' in window.spaceDesktop")) === false);
    if (!serverInstalled()) {
      const removal = await inLab('window.spaceDesktop.removeServer()');
      check('removing a server that is not installed asks nothing and changes nothing', removal.ok === false && removal.reason === 'not-installed', removal);
      const reset = await inLab("window.spaceDesktop.serverAccounts('reset', 'owner')");
      check('resetting a password needs this PC to hold the server: nothing asked, nothing run', reset.ok === false && reset.reason === 'not-installed', reset);
    }
    if (!PACKAGED) await checkSecretsStayInTheShell(inLab, check);
  }
  await checkThisPcScreen(lab, url, check);

  await inLab("location.href = 'https://example.com/elsewhere'; 0");
  await settle();
  check(
    'the lab window cannot be navigated to another site; the link goes to the browser',
    lab.webContents.getURL().startsWith(url) && external.includes('https://example.com/elsewhere'),
    { at: lab.webContents.getURL(), external },
  );

  const before = windows();
  const opened = await inLab("String(window.open('https://example.com/report'))");
  check('another site never opens inside the app', opened === 'null' && windows() === before && external.includes('https://example.com/report'), { opened, external });

  await inLab("window.open('file:///C:/Windows/win.ini'); window.open('ms-settings:'); 0");
  await settle();
  check('file:, ms-settings: and other program-starting addresses go nowhere', windows() === before && !external.some((u) => /^(file|ms-settings):/i.test(u)), external);

  // `http://127.0.0.1:4310` is a text prefix of `http://127.0.0.1:43100`; it is not its origin.
  const twin = `${url.replace(/\/$/, '')}0/`;
  await inLab(`window.open(${JSON.stringify(twin)}); 0`);
  await settle();
  check('an address that only starts like the lab is not the lab', windows() === before && external.includes(twin), { twin, external });

  /** Polls until `ready()` holds or five seconds pass; a fixed pause is either too short or too slow. */
  const waitFor = async (/** @type {() => boolean} */ ready) => {
    for (let waited = 0; waited < 5000 && !ready(); waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
    return ready();
  };

  /** @type {BrowserWindow | null} */
  let childWindow = null;
  lab.webContents.once('did-create-window', (created) => (childWindow = created));
  const child = await inLab("String(!!window.open(location.origin + '/patients'))");
  // Any page of the lab will do: signed out, the lab app sends /patients on to its login screen.
  const childLoaded = await waitFor(() => !!childWindow && childWindow.webContents.getURL().startsWith(url));
  check('the lab’s own pages do open in the app', child === 'true' && childLoaded, { child, at: childWindow?.webContents.getURL() });
  if (childWindow) {
    const opened = /** @type {BrowserWindow} */ (childWindow);
    check('a window the lab opens gets no bridge', (await opened.webContents.executeJavaScript('typeof window.spaceDesktop')) === 'undefined');
    await opened.webContents.executeJavaScript("location.href = 'https://example.com/from-child'; 0");
    await waitFor(() => external.includes('https://example.com/from-child'));
    check('a window the lab opens is held to the same rules', opened.webContents.getURL().startsWith(url) && external.includes('https://example.com/from-child'), external);
    opened.destroy();
  }

  const geolocation = await inLab("navigator.permissions.query({ name: 'geolocation' }).then((s) => s.state)");
  const notifications = await inLab('Notification.requestPermission()');
  const camera = await inLab("navigator.permissions.query({ name: 'camera' }).then((s) => s.state)");
  check('a page gets no location, notifications or camera', geolocation === 'denied' && notifications === 'denied' && camera === 'denied', { geolocation, notifications, camera });

  if (PACKAGED) {
    lab.webContents.openDevTools();
    await settle();
    check('the installed app opens no DevTools', !lab.webContents.isDevToolsOpened());
  }

  // The same window and preload showing anything but the laboratory — here the
  // shell's own "cannot reach" page — gets no answers at all.
  await lab.loadURL(dataUrl('<!doctype html><p>cannot reach the laboratory</p>'));
  const offOrigin = await inLab("window.spaceDesktop ? window.spaceDesktop.settings().then(() => 'answered', () => 'refused') : 'no bridge'");
  check('the lab window showing any other page gets no answers from the bridge', offOrigin === 'refused' || offOrigin === 'no bridge', offOrigin);
  mainWindow = null;
  lab.destroy();
}

/**
 * A temporary password the LAB page asks for is shown by this process and
 * never handed to the page (D21) — tried against a stand-in server folder
 * whose accounts.js answers like the real one, run with no elevation.
 * A developer's run only: it needs `node` on the PATH.
 *
 * @param {(code: string) => Promise<any>} inLab
 * @param {(label: string, ok: boolean, detail?: unknown) => void} check
 */
async function checkSecretsStayInTheShell(inLab, check) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-self-test-server-'));
  const programDir = path.join(dataDir, 'program');
  fs.mkdirSync(programDir);
  fs.writeFileSync(
    path.join(programDir, 'accounts.js'),
    "const out = process.argv.find((a) => a.startsWith('--out=')).slice(6);\nrequire('fs').writeFileSync(out, JSON.stringify({ username: 'second', password: 'Temp-Secret-4931', temporary: true }));\n",
  );
  fs.writeFileSync(path.join(dataDir, 'server.json'), JSON.stringify({ serverRoot: programDir, programDir, node: 'node' }));
  const saved = { data: process.env.SPACE_LAB_SERVER_DATA, elevation: process.env.SPACE_LAB_ADMIN_NO_ELEVATION };
  process.env.SPACE_LAB_SERVER_DATA = dataDir;
  process.env.SPACE_LAB_ADMIN_NO_ELEVATION = '1';
  const realShowSecret = showSecret;
  /** @type {string[]} */
  const shown = [];
  showSecret = async (_owner, what) => void shown.push(what.secret);
  try {
    const told = await inLab("window.spaceDesktop.serverAccounts('add', 'second')");
    check(
      'a temporary password the lab page asks for is shown by the shell, never handed to the page',
      told?.ok === true && told.shown === 'dialog' && told.username === 'second' && !JSON.stringify(told).includes('Temp-Secret-4931') && shown.includes('Temp-Secret-4931'),
      { told, shown },
    );
  } finally {
    showSecret = realShowSecret;
    for (const [name, value] of /** @type {const} */ ([['SPACE_LAB_SERVER_DATA', saved.data], ['SPACE_LAB_ADMIN_NO_ELEVATION', saved.elevation]])) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

/**
 * The whole chain, end to end: the lab app's own This PC screen (the bundled
 * build — `npm run bundle:lab` after `ng build lab`), signed out, drawn from
 * the main process's answers through the bridge; and "This PC" from the tray
 * taking the lab window there.
 *
 * @param {BrowserWindow} lab the lab window, at the laboratory's origin
 * @param {string} url the bundled build's address
 * @param {(label: string, ok: boolean, detail?: unknown) => void} check
 */
async function checkThisPcScreen(lab, url, check) {
  const inLab = (/** @type {string} */ code) => lab.webContents.executeJavaScript(code);
  const waitFor = async (/** @type {string} */ condition, ms = 20_000) => {
    for (let waited = 0; waited < ms; waited += 250) {
      if (await inLab(condition).catch(() => false)) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  };

  await lab.loadURL(`${url}auth/this-pc`);
  const drawn = await waitFor("!!document.querySelector('app-this-pc-page [data-connector-summary]')");
  check('the lab app draws This PC through the bridge, signed out: the connector tab, from the main process’s answers (D21)', drawn, await inLab('location.pathname'));
  if (drawn) {
    const summary = await inLab("document.querySelector('[data-connector-summary]').textContent");
    check('…showing the connector as it is in this process', summary.includes('https://lab.example.com/api') || summary.includes('127.0.0.1'), summary.slice(0, 160));
  }

  openThisPc();
  const followed = await waitFor("location.pathname === '/this-pc' || location.pathname.startsWith('/auth/')");
  check('"This PC" from the tray takes the lab window to it (signed out: to the sign-in, which leads there)', followed, await inLab('location.pathname'));
}

/**
 * The bundled lab app against the laboratory server on this PC, under the
 * Content-Security-Policy it is served with: it boots, its stylesheet loads
 * (the inline handler allowed by hash), a person signs in through the real
 * form, and pages open by address — with not one policy violation along the way.
 *
 *   SPACE_LAB_SELFTEST_LOGIN=<serviceCode>:<username>:<password> npx electron . --self-test
 *
 * @param {string} url the bundled build's address
 * @param {(label: string, ok: boolean, detail?: unknown) => void} check
 * @param {string} login
 */
async function checkStandaloneLab(url, check, login) {
  await checkLabWindow(url, check, login, 'the server on this PC');
}

/**
 * The lab app at `url`, signed in through its real form, with no policy
 * violation: shared by the standalone check and the LAN client check.
 *
 * @param {string} url
 * @param {(label: string, ok: boolean, detail?: unknown) => void} check
 * @param {string} login `<serviceCode>:<username>:<password>`
 * @param {string} where how the checks name the server
 */
async function checkLabWindow(url, check, login, where) {
  const [serviceCode, username, ...rest] = login.split(':');
  const password = rest.join(':');
  const lab = new BrowserWindow({ show: false, width: 1400, height: 900, webPreferences: webPreferences({ packaged: PACKAGED }) });
  guardContents(lab.webContents, { appOrigin, openExternal: (target) => openExternal(target), packaged: PACKAGED });
  /** @type {string[]} */
  const violations = [];
  lab.webContents.on('console-message', (details) => {
    const message = /** @type {any} */ (details).message ?? '';
    if (/Content Security Policy|Refused to/i.test(message)) violations.push(message.slice(0, 200));
  });
  const inLab = (/** @type {string} */ code) => lab.webContents.executeJavaScript(code);
  const waitFor = async (/** @type {string} */ condition, ms = 20_000) => {
    for (let waited = 0; waited < ms; waited += 250) {
      if (await inLab(condition).catch(() => false)) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  };

  await lab.loadURL(url);
  const form = await waitFor("!!document.querySelector('sa-control[formcontrolname=serviceCode] input')");
  check(`the lab boots under its policy and shows the sign-in form (${where})`, form);
  check(
    'its stylesheet is applied (the inline handler allowed by hash ran)',
    await waitFor("[...document.querySelectorAll('link[rel=stylesheet]')].every((l) => l.media !== 'print')"),
  );

  await inLab(`(() => {
    const fill = (name, value) => {
      const input = document.querySelector('sa-control[formcontrolname=' + name + '] input');
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    fill('serviceCode', ${JSON.stringify(serviceCode)});
    fill('username', ${JSON.stringify(username)});
    fill('password', ${JSON.stringify(password)});
    document.querySelector('form button[type=submit], form sa-btn button').click();
  })()`);
  const signedIn = await waitFor("!location.pathname.startsWith('/auth')");
  check(`a person signs in through the real form, against ${where}`, signedIn, await inLab('location.pathname'));

  for (const route of ['patients', 'visits']) {
    await lab.loadURL(`${url}${route}`);
    const shown = await waitFor(`location.pathname === '/${route}' && document.querySelectorAll('app-data-table, table, [role=table]').length > 0`, 20_000);
    check(`the ${route} page opens by address, signed in (${where})`, shown, await inLab('location.pathname'));
  }
  check(`not one Content-Security-Policy violation along the way (${where})`, violations.length === 0, violations);
  lab.destroy();
}

/**
 * A LAN client, end to end: paired through the settings window's own bridge,
 * its credential kept as an HttpOnly cookie, the server reached through the
 * pinned certificate (by the window and by the main process alike), signed in
 * to the lab through the gateway — and a wrong pin refused.
 *
 * @param {(code: string) => Promise<any>} js runs in the settings window
 * @param {(label: string, ok: boolean, detail?: unknown) => void} check
 * @param {string} spec `<https url>|<pairing code>|<serviceCode:user:password>`
 */
async function checkClientProfile(js, check, spec) {
  const [url, code, login] = spec.split('|');
  const paired = await js(`window.desktop.pair(${JSON.stringify(url)}, ${JSON.stringify(code)})`);
  check('the settings window pairs this PC with the laboratory server', paired.ok === true && store.config.deployment.profile === 'client', paired);
  if (!paired.ok) return;
  check('the window learns it is paired, never the token', paired.settings.host.paired === true && !JSON.stringify(paired.settings).includes(store.config.deployment.host.token));

  const [cookie] = await session.defaultSession.cookies.get({ url, name: 'space_device' });
  check('the credential is an HttpOnly, Secure cookie for the server only', !!cookie && cookie.httpOnly && cookie.secure, cookie);

  const health = await net.fetch(`${url}/api/health`, { headers: { 'x-space-device': store.hostCredential() } }).then((r) => r.status, (e) => e.message);
  check('the main process reaches the server through the pinned certificate', health === 200, health);

  // Another machine answering at the server's address, with a key of its own —
  // what a spoofed address or a machine in the middle looks like.
  const { createGatewayIdentity } = require('../../server/cert');
  const impostorKeys = createGatewayIdentity({ dns: ['localhost'], ips: ['127.0.0.1'] });
  const impostor = require('node:https').createServer({ key: impostorKeys.keyPem, cert: impostorKeys.certPem }, (_q, r) => r.end('impostor'));
  await new Promise((resolve) => impostor.listen(0, new URL(url).hostname, () => resolve(undefined)));
  const impostorUrl = `https://${new URL(url).hostname}:${/** @type {import('node:net').AddressInfo} */ (impostor.address()).port}/`;
  const refused = await net.fetch(impostorUrl).then((r) => `answered ${r.status}`, () => 'refused');
  impostor.close();
  check('another machine at the server’s address, with another key, is refused', refused === 'refused', refused);

  const lab = await dashboardUrl();
  if (lab) await checkLabWindow(lab, check, login, 'the laboratory server on the network');
}

// Every window closed is not a reason to stop: the connector lives in the tray.
app.on('window-all-closed', () => undefined);

app.on('before-quit', () => {
  quitting = true;
  connector?.stop();
  offline?.close();
});
