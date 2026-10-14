// @ts-check
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, safeStorage, shell } = require('electron');

const { ConnectorService } = require('../connector/service');
const { GatewayClient } = require('../connector/gateway-client');
const { listSerialPorts } = require('../connector/link');
const { serveBuild } = require('./offline-server');
const { SettingsStore, apiFromAppUrl } = require('./settings-store');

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
const SETTINGS_PAGE = path.join(__dirname, '..', 'renderer', 'settings.html');

/** `electron . --self-test`: checks the shell with hidden windows and throwaway settings, then exits. */
const SELF_TEST = process.argv.includes('--self-test');
if (SELF_TEST) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-self-test-')));

if (!SELF_TEST && !app.requestSingleInstanceLock()) {
  // A second copy would fight the first over the analysers' ports.
  app.quit();
}

const store = new SettingsStore(app.getPath('userData'), safeStorage);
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

const t = (/** @type {string} */ ar, /** @type {string} */ en) => (store.settings.language === 'en' ? en : ar);

// ── the connector ───────────────────────────────────────────────────────────

function startConnector() {
  connector?.stop();
  connector = null;
  const s = store.settings;
  const serverUrl = s.serverUrl || (s.mode === 'offline' ? 'http://127.0.0.1:5000' : apiFromAppUrl(s.appUrl));
  connector = new ConnectorService({
    serverUrl,
    key: s.connectorKey,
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

async function dashboardUrl() {
  const s = store.settings;
  if (s.mode === 'offline') {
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
  return s.appUrl || null;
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
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
      // The lab's own pages (a printed report, a file) open in the app; the
      // rest of the web in the browser. The origin is read now, not at
      // creation: switching online/offline reloads this same window.
      const current = mainWindow?.webContents.getURL() ?? '';
      const origin = current.startsWith('http') ? new URL(current).origin : '';
      if ((origin && target.startsWith(origin)) || target.startsWith('blob:') || target === 'about:blank') return { action: 'allow' };
      void shell.openExternal(target);
      return { action: 'deny' };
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
    mainWindow.webContents.on('did-fail-load', (_event, code, description, failedUrl) => {
      if (code === -3) return; // aborted by a navigation
      void mainWindow?.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(unreachablePage(failedUrl, description))}`);
    });
  }
  try {
    await mainWindow.loadURL(url);
  } catch {
    // `did-fail-load` has already put up the page that says so.
  }
  mainWindow.show();
}

/** @param {string} url @param {string} why */
function unreachablePage(url, why) {
  const ar = store.settings.language !== 'en';
  return `<!doctype html><html dir="${ar ? 'rtl' : 'ltr'}"><meta charset="utf-8"><title>Space Lab</title>
<body style="font-family:Segoe UI,Tahoma,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f6f7f9;color:#1f2937">
<div style="max-width:520px;text-align:center;padding:24px">
<h2>${ar ? 'تعذّر فتح المعمل' : 'The lab could not be opened'}</h2>
<p>${ar ? 'العنوان' : 'Address'}: <bdi>${escapeHtml(url)}</bdi></p>
<p style="color:#6b7280">${escapeHtml(why)}</p>
<p style="color:#6b7280">${ar ? 'برنامج الربط ما زال يعمل ويحفظ نتائج الأجهزة حتى يعود الاتصال.' : 'The connector is still running and keeps analyser results until the connection is back.'}</p>
<button onclick="location.href='${escapeHtml(url)}'" style="padding:8px 20px;font-size:15px">${ar ? 'إعادة المحاولة' : 'Try again'}</button>
</div></body></html>`;
}

/** @param {string} value */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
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
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'settings-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  void settingsWindow.loadFile(SETTINGS_PAGE);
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
        submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }],
      },
    ]),
  );
}

// ── what the settings window may ask ────────────────────────────────────────

ipcMain.handle('settings:get', () => ({ ...store.public(), suggestedServer: apiFromAppUrl(store.settings.appUrl) }));

ipcMain.handle('settings:save', async (_event, input) => {
  const before = { ...store.settings };
  /** @type {Partial<import('./settings-store').Settings>} */
  const changes = {
    mode: input.mode === 'offline' ? 'offline' : 'online',
    appUrl: cleanUrl(input.appUrl),
    serverUrl: cleanUrl(input.serverUrl),
    language: input.language === 'en' ? 'en' : 'ar',
    openAtLogin: !!input.openAtLogin,
    startHidden: !!input.startHidden,
  };
  // A blank key field keeps the saved key: it is never sent to the window.
  if (typeof input.connectorKey === 'string' && input.connectorKey.trim()) changes.connectorKey = input.connectorKey.trim();
  const saved = store.save(changes);

  app.setLoginItemSettings({ openAtLogin: saved.openAtLogin, args: saved.startHidden ? ['--hidden'] : [] });
  if (saved.serverUrl !== before.serverUrl || saved.connectorKey !== before.connectorKey || saved.mode !== before.mode || saved.appUrl !== before.appUrl) {
    startConnector();
  }
  if (saved.mode !== before.mode || saved.appUrl !== before.appUrl) {
    if (saved.mode !== 'offline') {
      offline?.close();
      offline = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      const url = await dashboardUrl().catch(() => null);
      if (url) await mainWindow.loadURL(url).catch(() => undefined);
    }
  }
  if (saved.language !== before.language) {
    createMenu();
    updateTray();
  }
  return { ...store.public(), suggestedServer: apiFromAppUrl(saved.appUrl) };
});

ipcMain.handle('connector:status', () => connector?.status() ?? null);

/** Tries a server address and key without saving them. */
ipcMain.handle('connector:test', async (_event, input) => {
  const serverUrl = cleanUrl(input?.serverUrl) || connector?.client.serverUrl || '';
  const key = (typeof input?.key === 'string' && input.key.trim()) || store.settings.connectorKey;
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

ipcMain.handle('connector:ports', () => listSerialPorts());
ipcMain.handle('app:open-logs', () => shell.openPath(path.join(app.getPath('userData'), 'connector', 'logs')));
ipcMain.handle('app:open-lab', () => openDashboard());

/** @param {unknown} value */
function cleanUrl(value) {
  const text = String(value ?? '').trim().replace(/\/+$/, '');
  if (!text) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
    return url.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

// ── the app ─────────────────────────────────────────────────────────────────

app.on('second-instance', () => void openDashboard());

app.whenReady().then(async () => {
  store.load();
  createMenu();
  createTray();
  startConnector();
  if (SELF_TEST) return selfTest();
  if (process.argv.includes('--hidden') && store.settings.startHidden) return;
  await openDashboard();
});

async function selfTest() {
  /** @type {string[]} */
  const lines = [];
  const check = (/** @type {string} */ label, /** @type {boolean} */ ok, /** @type {unknown} */ detail = '') =>
    lines.push(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === '' ? '' : ` — ${JSON.stringify(detail)}`}`);
  try {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { preload: path.join(__dirname, '..', 'preload', 'settings-preload.js'), contextIsolation: true, sandbox: true },
    });
    settingsWindow = win;
    await win.loadFile(SETTINGS_PAGE);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const js = (/** @type {string} */ code) => win.webContents.executeJavaScript(code);

    const title = await js("document.querySelector('h1').textContent");
    check('the settings page renders, in Arabic, right to left', title === 'برنامج الربط' && (await js('document.dir')) === 'rtl', title);
    check('it reaches the main process through its bridge only', (await js('typeof window.desktop.saveSettings')) === 'function' && (await js('typeof require')) === 'undefined');
    check('a fresh install says it is not set up', (await js("document.querySelector('#state').textContent")) === 'لم يُضبط بعد');

    const saved = await js(
      "window.desktop.saveSettings({ mode: 'online', appUrl: 'https://lab.example.com/', serverUrl: '', connectorKey: 'lck_selftest_abcd', language: 'ar' })",
    );
    check('a saved key is never sent back to a window', !JSON.stringify(saved).includes('lck_selftest') && saved.keyHint === 'abcd', saved);
    check('the server is worked out from the lab address', saved.suggestedServer === 'https://lab.example.com/api', saved.suggestedServer);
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

    store.save({ mode: 'offline' });
    const url = await dashboardUrl();
    if (url) {
      const page = await (await fetch(url)).text();
      check('offline mode serves the bundled lab build', page.includes('<app-root'), page.slice(0, 80));
      const deep = await (await fetch(`${url}results/verification`)).text();
      check('a deep link is answered with the app', deep.includes('<app-root'));
      const outside = await fetch(`${url}..%2F..%2Fpackage.json`);
      check('nothing outside the build is served', !(await outside.text()).includes('"electron"'));
    } else {
      check('offline mode finds a lab build (run `npx ng build lab`)', false, 'none found');
    }
  } catch (error) {
    check('self-test ran to the end', false, /** @type {Error} */ (error).message);
  }
  console.log(lines.join('\n'));
  connector?.stop();
  offline?.close();
  app.exit(lines.some((line) => line.startsWith('FAIL')) ? 1 : 0);
}

// Every window closed is not a reason to stop: the connector lives in the tray.
app.on('window-all-closed', () => undefined);

app.on('before-quit', () => {
  quitting = true;
  connector?.stop();
  offline?.close();
});
