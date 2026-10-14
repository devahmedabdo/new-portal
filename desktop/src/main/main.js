// @ts-check
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, safeStorage, session, shell } = require('electron');

const { ConnectorService } = require('../connector/service');
const { GatewayClient } = require('../connector/gateway-client');
const { listSerialPorts } = require('../connector/link');
const { serveBuild } = require('./offline-server');
const { ConfigStore } = require('./config/store');
const { ConfigError, LOCAL_API, PROFILES, apiFromAppUrl, normalizeUrl } = require('./config/schema');
const { guardContents, hardenSession, isFromPage, webPreferences } = require('./security/harden');
const { originOf } = require('./security/url-policy');
const { dataUrl, unreachablePage } = require('./pages');
const { appPageUrl, registerAppScheme, serveAppPages } = require('./app-protocol');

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
// The settings page is served from the app's own scheme, not file:// — see app-protocol.js.
const RENDERER = path.join(__dirname, '..', 'renderer');
const SETTINGS_URL = appPageUrl('settings.html');
registerAppScheme();
const SETTINGS_PRELOAD = path.join(__dirname, '..', 'preload', 'settings-preload.js');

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
let quitting = false;
let toldAboutTray = false;

const PACKAGED = app.isPackaged;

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
  if (deployment.profile === 'standalone') return LOCAL_API;
  if (deployment.profile === 'online' && !broken('deployment.cloudUrl')) return apiFromAppUrl(deployment.cloudUrl);
  return '';
}

function startConnector() {
  connector?.stop();
  connector = null;
  connector = new ConnectorService({
    serverUrl: connectorServer(),
    key: store.config.connector.key,
    dataDir: path.join(app.getPath('userData'), 'connector'),
    version: app.getVersion(),
  });
  connector.on('status', pushStatus);
  connector.on('log', pushStatus);
  connector.start();
}

/** The settings window follows the connector live — a few times a second at most. */
let statusTimer = /** @type {NodeJS.Timeout | null} */ (null);
function pushStatus() {
  if (statusTimer) return;
  statusTimer = setTimeout(() => {
    statusTimer = null;
    const status = connector?.status();
    if (settingsWindow && !settingsWindow.isDestroyed() && status) settingsWindow.webContents.send('connector:status', status);
    updateTray();
  }, 250);
}

// ── the dashboard window ────────────────────────────────────────────────────

/**
 * What the window opens, or null when the configuration does not say — a
 * fresh install, or a deployment with a problem. Null opens the settings; it
 * never falls back to some other laboratory.
 */
async function dashboardUrl() {
  const { profile, cloudUrl } = store.config.deployment;
  if (store.problems().some((problem) => problem.path.startsWith('deployment.'))) return null;
  if (profile === 'standalone') {
    if (!offline) {
      const candidates = app.isPackaged
        ? [path.join(process.resourcesPath, 'lab')]
        : [path.join(__dirname, '..', '..', 'app-bundle', 'lab'), path.join(__dirname, '..', '..', '..', 'dist', 'lab', 'browser')];
      const root = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
      if (!root) return null;
      offline = await serveBuild(root);
    }
    return offline.url;
  }
  if (profile === 'online') return cloudUrl;
  return null;
}

/**
 * The one origin the lab window may show: the cloud address's, or the bundled
 * build's on this PC. Null when the configuration names none — then the window
 * may go nowhere at all.
 */
function appOrigin() {
  const { profile, cloudUrl } = store.config.deployment;
  if (store.problems().some((problem) => problem.path.startsWith('deployment.'))) return null;
  if (profile === 'standalone') return offline ? originOf(offline.url) : null;
  if (profile === 'online') return originOf(cloudUrl);
  return null;
}

async function openDashboard() {
  const url = await dashboardUrl().catch(() => null);
  if (!url) {
    // Nothing to open yet: the first run starts at the settings.
    openSettings();
    return;
  }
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
      // No preload: the lab's page gets no bridge to this process at all.
      webPreferences: webPreferences({ packaged: PACKAGED }),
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
      void mainWindow?.loadURL(dataUrl(unreachablePage({ url: failedUrl, why: description, ar })));
    });
  }
  try {
    await mainWindow.loadURL(url);
  } catch {
    // `did-fail-load` has already put up the page that says so.
  }
  mainWindow.show();
}

// ── the settings window ─────────────────────────────────────────────────────

function openSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 980,
    height: 760,
    minWidth: 720,
    minHeight: 560,
    icon: ICON,
    title: t('برنامج الربط والإعدادات', 'Connector and settings'),
    autoHideMenuBar: true,
    webPreferences: webPreferences({ packaged: PACKAGED, preload: SETTINGS_PRELOAD }),
  });
  // The settings page is a local file and goes nowhere: no origin is its own.
  guardContents(settingsWindow.webContents, { appOrigin: () => null, openExternal: (target) => openExternal(target), packaged: PACKAGED });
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
  tray.setToolTip(`Space Lab — ${t(words[0], words[1])}${waiting}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('فتح المعمل', 'Open the lab'), click: () => void openDashboard() },
      { label: t('برنامج الربط والإعدادات', 'Connector and settings'), click: openSettings },
      { type: 'separator' },
      { label: `${t('الحالة', 'Status')}: ${t(words[0], words[1])}${waiting}`, enabled: false },
      ...(status?.instruments ?? []).map((i) => ({ label: `${i.name} — ${i.state}`, enabled: false })),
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
          { label: t('برنامج الربط والإعدادات', 'Connector and settings'), accelerator: 'CmdOrCtrl+,', click: openSettings },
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

// ── what the settings window may ask ────────────────────────────────────────

/**
 * Registers an answer for the settings page, and for nothing else: a message
 * from any other frame, window or page is refused before it is read.
 *
 * @param {string} channel
 * @param {(event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown} listener
 */
function answer(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isFromPage(event, settingsWindow, SETTINGS_URL)) throw new Error(`${channel} is not available to this page`);
    return listener(event, ...args);
  });
}

const publicSettings = () => ({ ...store.public(), suggestedServer: apiFromAppUrl(store.config.deployment.cloudUrl) });

answer('settings:get', () => publicSettings());

/**
 * Saves the settings window's form. Preferences and the connector are saved
 * as they come; the deployment (what this PC is, and which laboratory it
 * opens) changes only once the person has confirmed it in a dialog this
 * process shows — a window cannot answer that dialog for them.
 *
 * Returns the settings as saved, the problems that stopped any part from
 * saving, and what became of a deployment change: `unchanged`, `changed` or
 * `cancelled`.
 */
answer('settings:save', async (_event, input) => {
  const before = structuredClone(store.config);
  /** @type {import('./config/schema').Problem[]} */
  const problems = [];
  const attempt = (/** @type {() => unknown} */ save) => {
    try {
      save();
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      problems.push(...error.problems);
    }
  };

  attempt(() =>
    store.savePreferences({ language: input?.language === 'en' ? 'en' : 'ar', openAtLogin: !!input?.openAtLogin, startHidden: !!input?.startHidden }),
  );
  // A blank key field keeps the saved key: it is never sent to the window.
  attempt(() => store.saveConnector({ serverUrl: String(input?.serverUrl ?? ''), key: typeof input?.connectorKey === 'string' ? input.connectorKey : '' }));

  const next = {
    profile: PROFILES.includes(input?.profile) ? input.profile : before.deployment.profile,
    cloudUrl: normalizeUrl(input?.cloudUrl),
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
    if (after.deployment.profile !== 'standalone') {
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
  return { ...publicSettings(), saveProblems: problems, deployment };
});

/**
 * Asks before this PC starts showing a different laboratory's data. The
 * dialog belongs to this process, so nothing in a window can answer it.
 * Replaced in the self-test, which cannot click.
 *
 * @param {import('./config/schema').Deployment} from
 * @param {import('./config/schema').Deployment} to
 */
let confirmDeploymentChange = async (from, to) => {
  const describe = (/** @type {import('./config/schema').Deployment} */ d) =>
    d.profile === 'online'
      ? `${t('أونلاين', 'Online')} — ${d.cloudUrl}`
      : d.profile === 'standalone'
        ? t('أوفلاين — سيرفر على هذا الكمبيوتر', 'Offline — a server on this PC')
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
  const owner = settingsWindow && !settingsWindow.isDestroyed() ? settingsWindow : null;
  const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
  return response === 0;
};

answer('connector:status', () => connector?.status() ?? null);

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
});

answer('connector:ports', () => listSerialPorts());
answer('app:open-logs', () => shell.openPath(path.join(app.getPath('userData'), 'connector', 'logs')));
answer('app:open-lab', () => openDashboard());

// ── the app ─────────────────────────────────────────────────────────────────

app.on('second-instance', () => void openDashboard());

app.whenReady().then(async () => {
  store.load();
  serveAppPages(RENDERER);
  // Permissions are granted to the laboratory's own origin only, as it is now.
  hardenSession(session.defaultSession, (origin) => origin !== null && origin === appOrigin());
  createMenu();
  createTray();
  startConnector();
  if (SELF_TEST) return selfTest();
  if (process.argv.includes('--hidden') && store.config.preferences.startHidden) return;
  await openDashboard();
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
    await new Promise((resolve) => setTimeout(resolve, 600));
    const js = (/** @type {string} */ code) => win.webContents.executeJavaScript(code);

    const title = await js("document.querySelector('h1').textContent");
    check('the settings page renders, in Arabic, right to left', title === 'برنامج الربط' && (await js('document.dir')) === 'rtl', title);
    check('it reaches the main process through its bridge only', (await js('typeof window.desktop.saveSettings')) === 'function' && (await js('typeof require')) === 'undefined');
    check('a fresh install says it is not set up', (await js("document.querySelector('#state').textContent")) === 'لم يُضبط بعد');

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
    await new Promise((resolve) => setTimeout(resolve, 400));
    check('the page follows the connector live', (await js("document.querySelector('#server').textContent")) === 'https://lab.example.com/api');

    await js("document.getElementById('language').click()");
    check('it switches to English, left to right', (await js("document.querySelector('h1').textContent")) === 'Analyser connector' && (await js('document.dir')) === 'ltr');

    store.changeDeployment({ profile: 'standalone' });
    const url = await dashboardUrl();
    if (url) {
      const page = await (await fetch(url)).text();
      check('offline mode serves the bundled lab build', page.includes('<app-root'), page.slice(0, 80));
      const deep = await (await fetch(`${url}results/verification`)).text();
      check('a deep link is answered with the app', deep.includes('<app-root'));
      const outside = await fetch(`${url}..%2F..%2Fpackage.json`);
      check('nothing outside the build is served', !(await outside.text()).includes('"electron"'));
      await checkBoundary(url, check);
    } else {
      check('offline mode finds a lab build (run `npx ng build lab`)', false, 'none found');
    }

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

  const lab = new BrowserWindow({ show: false, webPreferences: webPreferences({ packaged: PACKAGED }) });
  guardContents(lab.webContents, { appOrigin, openExternal: (target) => openExternal(target), packaged: PACKAGED });
  await lab.loadURL(url);
  const inLab = (/** @type {string} */ code) => lab.webContents.executeJavaScript(code);
  const windows = () => BrowserWindow.getAllWindows().length;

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
  lab.destroy();
}

// Every window closed is not a reason to stop: the connector lives in the tray.
app.on('window-all-closed', () => undefined);

app.on('before-quit', () => {
  quitting = true;
  connector?.stop();
  offline?.close();
});
