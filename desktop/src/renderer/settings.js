'use strict';

/**
 * The connector's window: how it is doing, which analysers it holds, and its
 * settings. Everything it shows is written with textContent — a value an
 * analyser sent is never read as markup.
 */

const WORDS = {
  ar: {
    title: 'برنامج الربط',
    subtitle: 'يستقبل نتائج أجهزة التحاليل ويرسلها للسيستم',
    openLab: 'فتح المعمل',
    openLogs: 'مجلد السجلات',
    server: 'السيرفر',
    lastSync: 'آخر اتصال',
    waiting: 'في الانتظار',
    waitingHint: 'نتائج محفوظة على هذا الكمبيوتر حتى يستلمها السيرفر',
    sent: 'أُرسلت',
    dropped: 'رفضها السيرفر: {n}',
    analysers: 'الأجهزة',
    analysersHint: 'الأجهزة المربوطة ببرنامج الربط هذا — تُضاف وتُعدّل من شاشة أجهزة التحاليل في المعمل.',
    name: 'الجهاز',
    line: 'التوصيل',
    protocol: 'البروتوكول',
    state: 'الحالة',
    lastMessage: 'آخر رسالة',
    noAnalysers: 'لا توجد أجهزة على برنامج الربط هذا بعد. اختره في إعدادات الجهاز من شاشة أجهزة التحاليل.',
    settings: 'الإعدادات',
    mode: 'طريقة العمل',
    modeOnline: 'أونلاين — يفتح عنوان المعمل',
    modeOffline: 'أوفلاين — سيرفر على هذا الكمبيوتر',
    modeOnlineHint: 'النافذة تفتح عنوان المعمل على الإنترنت أو على الشبكة.',
    modeOfflineHint: 'النافذة تفتح نسخة المعمل المحفوظة داخل البرنامج، وتتصل بالسيرفر المثبت على هذا الكمبيوتر (http://127.0.0.1:5000).',
    appUrl: 'عنوان المعمل',
    appUrlHint: 'العنوان الذي يفتح به الموظفون المعمل في المتصفح.',
    serverUrl: 'عنوان السيرفر',
    serverUrlHint: 'كما يظهر في نافذة مفتاح الربط في المعمل. فارغ = يُستنتج من عنوان المعمل.',
    suggest: 'من عنوان المعمل',
    key: 'مفتاح الربط',
    keySaved: 'مفتاح محفوظ ينتهي بـ {hint}. اتركه فارغاً للإبقاء عليه.',
    keyNone: 'من شاشة برامج الربط في المعمل: إضافة برنامج ربط ← نسخ المفتاح.',
    openAtLogin: 'يبدأ مع تشغيل ويندوز',
    startHidden: 'يبدأ مصغّراً بجوار الساعة',
    save: 'حفظ',
    test: 'تجربة الاتصال',
    saved: 'تم الحفظ',
    testing: 'جارٍ التجربة…',
    testOk: 'الاتصال ناجح: {name} — {n} جهاز',
    testUnauthorized: 'المفتاح غير صحيح أو تم استبداله',
    testUnpaid: 'ربط الأجهزة غير مفعّل في باقة المعمل، أو الاشتراك منتهٍ',
    testFailed: 'تعذّر الاتصال: {why}',
    testMissing: 'اكتب عنوان السيرفر والمفتاح أولاً',
    ports: 'منافذ السيريال على هذا الكمبيوتر',
    portsHint: 'اكتب اسم المنفذ (مثل COM3) في إعدادات الجهاز إذا كان موصلاً بكابل سيريال.',
    noPorts: 'لا توجد منافذ سيريال.',
    refresh: 'تحديث',
    activity: 'النشاط',
    never: 'لم يتصل بعد',
    states: {
      online: 'متصل بالسيرفر',
      offline: 'لا يصل للسيرفر',
      unauthorized: 'المفتاح مرفوض',
      unpaid: 'غير مفعّل في الباقة',
      'not-configured': 'لم يُضبط بعد',
      starting: 'يبدأ…',
      stopped: 'متوقف',
    },
    lineStates: {
      unknown: 'غير معروف',
      connected: 'متصل',
      listening: 'في انتظار الجهاز',
      disconnected: 'غير متصل',
      error: 'خطأ',
    },
    notConfigured: 'اكتب عنوان السيرفر ومفتاح الربط ثم احفظ.',
    deploymentCancelled: 'لم تتغير طريقة العمل.',
    serverTitle: 'سيرفر المعمل على هذا الكمبيوتر',
    serverHint: 'يعمل كخدمة في ويندوز، حتى والبرنامج مغلق. يأخذ نسخة احتياطية مشفّرة كل ليلة.',
    lastBackup: 'آخر نسخة احتياطية',
    diskFree: 'المساحة الفارغة',
    serverMissing: 'غير مثبت على هذا الكمبيوتر',
    serverStates: { running: 'يعمل', degraded: 'يعمل بمشكلة', starting: 'يبدأ…', stopping: 'يتوقف…' },
    restarts: 'أُعيد تشغيله {n} مرة',
    backupFailed: 'فشلت: {why}',
    diskLow: 'المساحة قليلة',
    problems: {
      required: 'مطلوب',
      'invalid-url': 'العنوان غير صحيح',
      'unsupported-scheme': 'العنوان يجب أن يبدأ بـ https://',
      'https-required': 'العنوان يجب أن يبدأ بـ https:// — الاتصال غير المشفّر مسموح فقط على هذا الكمبيوتر نفسه',
      'credentials-in-url': 'لا تكتب اسم مستخدم أو كلمة مرور داخل العنوان',
      'profile-unavailable': 'طريقة العمل هذه غير متاحة في هذا الإصدار',
      'unknown-profile': 'طريقة عمل غير معروفة',
      invalid: 'قيمة غير صحيحة',
    },
    fields: {
      'deployment.profile': 'طريقة العمل',
      'deployment.cloudUrl': 'عنوان المعمل',
      'connector.serverUrl': 'عنوان السيرفر',
    },
    recovery: {
      backup: 'تعذّرت قراءة ملف الإعدادات، فاستُعيدت آخر نسخة سليمة منه. راجع الإعدادات واحفظ.',
      reset: 'تعذّرت قراءة ملف الإعدادات، فبدأ البرنامج كأنه جديد. نسخة من الملف التالف محفوظة بجواره في مجلد البرنامج.',
    },
  },
  en: {
    title: 'Analyser connector',
    subtitle: 'Receives the analysers’ results and sends them to the lab',
    openLab: 'Open the lab',
    openLogs: 'Log folder',
    server: 'Server',
    lastSync: 'Last contact',
    waiting: 'Waiting',
    waitingHint: 'Results kept on this PC until the server takes them',
    sent: 'Sent',
    dropped: 'Refused by the server: {n}',
    analysers: 'Analysers',
    analysersHint: 'The analysers on this connector — added and edited on the lab’s Analysers screen.',
    name: 'Analyser',
    line: 'Line',
    protocol: 'Protocol',
    state: 'State',
    lastMessage: 'Last message',
    noAnalysers: 'No analysers on this connector yet. Pick it in an analyser’s settings on the Analysers screen.',
    settings: 'Settings',
    mode: 'How it runs',
    modeOnline: 'Online — opens the lab’s address',
    modeOffline: 'Offline — a server on this PC',
    modeOnlineHint: 'The window opens the lab’s address, on the internet or the local network.',
    modeOfflineHint: 'The window opens the lab build inside this app, talking to the server installed on this PC (http://127.0.0.1:5000).',
    appUrl: 'Lab address',
    appUrlHint: 'The address staff open the lab at in a browser.',
    serverUrl: 'Server address',
    serverUrlHint: 'As shown in the lab’s connector-key window. Blank = worked out from the lab address.',
    suggest: 'From the lab address',
    key: 'Connector key',
    keySaved: 'A key ending in {hint} is saved. Leave blank to keep it.',
    keyNone: 'From the lab’s Connectors screen: Add connector → copy the key.',
    openAtLogin: 'Start with Windows',
    startHidden: 'Start minimised to the tray',
    save: 'Save',
    test: 'Test the connection',
    saved: 'Saved',
    testing: 'Testing…',
    testOk: 'Connected: {name} — {n} analyser(s)',
    testUnauthorized: 'The key is wrong or was replaced',
    testUnpaid: 'Analyser connection is not in the lab’s plan, or the subscription has lapsed',
    testFailed: 'Could not connect: {why}',
    testMissing: 'Enter the server address and the key first',
    ports: 'Serial ports on this PC',
    portsHint: 'Enter the port’s name (such as COM3) in an analyser’s settings when it is on a serial cable.',
    noPorts: 'No serial ports.',
    refresh: 'Refresh',
    activity: 'Activity',
    never: 'Not yet',
    states: {
      online: 'Connected',
      offline: 'Server unreachable',
      unauthorized: 'Key refused',
      unpaid: 'Not in the plan',
      'not-configured': 'Not set up',
      starting: 'Starting…',
      stopped: 'Stopped',
    },
    lineStates: {
      unknown: 'Unknown',
      connected: 'Connected',
      listening: 'Waiting for the analyser',
      disconnected: 'Disconnected',
      error: 'Error',
    },
    notConfigured: 'Enter the server address and connector key, then save.',
    deploymentCancelled: 'How it runs was not changed.',
    serverTitle: 'The laboratory server on this PC',
    serverHint: 'Runs as a Windows service, even with this app closed. Takes an encrypted backup every night.',
    lastBackup: 'Last backup',
    diskFree: 'Free disk space',
    serverMissing: 'Not installed on this PC',
    serverStates: { running: 'Running', degraded: 'Running, with a problem', starting: 'Starting…', stopping: 'Stopping…' },
    restarts: 'Restarted {n} time(s)',
    backupFailed: 'Failed: {why}',
    diskLow: 'Low on space',
    problems: {
      required: 'Required',
      'invalid-url': 'Not a valid address',
      'unsupported-scheme': 'The address must start with https://',
      'https-required': 'The address must start with https:// — an unencrypted connection is only allowed to this PC itself',
      'credentials-in-url': 'Do not put a user name or password in the address',
      'profile-unavailable': 'This way of running is not available in this version',
      'unknown-profile': 'Unknown way of running',
      invalid: 'Invalid value',
    },
    fields: {
      'deployment.profile': 'How it runs',
      'deployment.cloudUrl': 'Lab address',
      'connector.serverUrl': 'Server address',
    },
    recovery: {
      backup: 'The settings file could not be read, so the last good copy was restored. Check the settings and save.',
      reset: 'The settings file could not be read, so the app started as a fresh install. A copy of the damaged file is kept beside it in the app’s folder.',
    },
  },
};

const STATE_TONE = { online: 'success', offline: 'warning', unauthorized: 'error', unpaid: 'error', 'not-configured': 'warning' };
const LINE_TONE = { connected: 'success', listening: 'success', disconnected: 'warning', error: 'error' };

let language = 'ar';
let settings = null;
let lastStatus = null;

const $ = (selector) => document.querySelector(selector);
const words = () => WORDS[language];
const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));

function when(iso) {
  if (!iso) return words().never;
  return new Date(iso).toLocaleString(language === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'short', timeStyle: 'medium' });
}

function applyLanguage() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  for (const element of document.querySelectorAll('[data-t]')) element.textContent = words()[element.dataset.t] ?? '';
  $('#language').textContent = language === 'ar' ? 'English' : 'العربية';
  document.title = words().title;
  renderForm();
  if (lastStatus) renderStatus(lastStatus);
  if (lastServer !== undefined) renderServer(lastServer);
}

function renderForm() {
  if (!settings) return;
  const form = $('#settings');
  // A fresh install has no profile yet; the form offers online first, as before.
  form.profile.value = settings.profile ?? 'online';
  form.openAtLogin.checked = !!settings.openAtLogin;
  form.startHidden.checked = !!settings.startHidden;
  $('#key-hint').textContent = settings.hasKey ? fill(words().keySaved, { hint: settings.keyHint }) : words().keyNone;
  renderMode();
  renderNotice();
}

function renderMode() {
  const offline = $('#settings').profile.value === 'standalone';
  $('#app-url-field').hidden = offline;
  $('#mode-hint').textContent = offline ? words().modeOfflineHint : words().modeOnlineHint;
  $('#server-panel').hidden = settings?.profile !== 'standalone';
}

let lastServer;
/** The laboratory server's own report (status.json), shown in the standalone profile only. */
function renderServer(status) {
  lastServer = status;
  const set = (id, text) => ($(id).textContent = text);
  if (!status) {
    set('#server-state', words().serverMissing);
    for (const id of ['#server-restarts', '#server-backup', '#server-backup-detail', '#server-disk']) set(id, '');
    return;
  }
  set('#server-state', words().serverStates[status.state] ?? status.state);
  const restarts = (status.api?.restarts ?? 0) + (status.mongo?.restarts ?? 0);
  set('#server-restarts', restarts ? fill(words().restarts, { n: restarts }) : '');
  const last = status.backup?.last;
  set('#server-backup', last ? when(last.at) : words().never);
  set('#server-backup-detail', last && !last.ok ? fill(words().backupFailed, { why: last.error ?? '' }) : '');
  const free = status.disk?.freeBytes;
  set('#server-disk', typeof free === 'number' ? `${(free / 1024 ** 3).toFixed(1)} GB${status.disk.low ? ' — ' + words().diskLow : ''}` : '—');
}

async function pollServer() {
  if (settings?.profile !== 'standalone') return;
  renderServer(await window.desktop.serverStatus());
}

/** Problems with the configuration in use, and a file that had to be recovered. */
function renderNotice() {
  const lines = [];
  if (settings.recovery) lines.push(words().recovery[settings.recovery] ?? settings.recovery);
  lines.push(...describeProblems(settings.problems ?? []));
  const notice = $('#config-notice');
  notice.hidden = !lines.length;
  notice.textContent = lines.join('\n');
}

/** @param {{ path: string, code: string }[]} problems */
function describeProblems(problems) {
  return problems.map(({ path, code }) => `${words().fields[path] ?? path}: ${words().problems[code] ?? code}`);
}

function renderStatus(status) {
  lastStatus = status;
  const pill = $('#state');
  pill.textContent = words().states[status.state] ?? status.state;
  pill.className = `pill ${STATE_TONE[status.state] ?? ''}`;

  const detail = $('#state-detail');
  const message = status.state === 'not-configured' ? words().notConfigured : status.state === 'online' ? '' : status.error;
  detail.hidden = !message;
  detail.textContent = message || '';

  $('#server').textContent = status.serverUrl || '—';
  $('#connector-name').textContent = status.connector?.name ?? '';
  $('#last-sync').textContent = when(status.lastSyncAt);
  $('#queue').textContent = String(status.queue);
  $('#sent').textContent = String(status.stats.sent);
  $('#dropped').textContent = status.stats.dropped ? fill(words().dropped, { n: status.stats.dropped }) : '';

  const body = $('#instruments');
  body.replaceChildren(
    ...status.instruments.map((instrument) => {
      const row = document.createElement('tr');
      const cell = (text, className) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (className) td.className = className;
        row.append(td);
        return td;
      };
      cell(instrument.name);
      const line = cell(instrument.line, 'mono');
      line.dir = 'ltr';
      cell(`${String(instrument.protocol).toUpperCase()} · ${instrument.transport === 'serial' ? 'RS-232' : 'TCP'}`);
      const state = cell('');
      const badge = document.createElement('span');
      badge.className = `pill ${LINE_TONE[instrument.state] ?? ''}`;
      badge.textContent = words().lineStates[instrument.state] ?? instrument.state;
      state.append(badge);
      if (instrument.error) {
        const error = document.createElement('span');
        error.className = 'error-text';
        error.textContent = instrument.error;
        state.append(error);
      }
      cell(when(instrument.lastMessageAt));
      return row;
    }),
  );
  $('#no-instruments').hidden = status.instruments.length > 0;

  const log = $('#log');
  log.replaceChildren(
    ...status.recent
      .slice()
      .reverse()
      .map((entry) => {
        const item = document.createElement('li');
        item.className = entry.level;
        item.textContent = `${entry.at.slice(11, 19)}  ${entry.line}`;
        return item;
      }),
  );
}

async function loadPorts() {
  const ports = await window.desktop.ports();
  const list = $('#ports');
  if (!ports.length) {
    const item = document.createElement('li');
    item.textContent = words().noPorts;
    list.replaceChildren(item);
    return;
  }
  list.replaceChildren(
    ...ports.map((port) => {
      const item = document.createElement('li');
      item.textContent = port.name ? `${port.path} — ${port.name}` : port.path;
      return item;
    }),
  );
}

function formValue() {
  const form = $('#settings');
  return {
    profile: form.profile.value || null,
    cloudUrl: form.cloudUrl.value,
    serverUrl: form.serverUrl.value,
    connectorKey: form.connectorKey.value,
    language,
    openAtLogin: form.openAtLogin.checked,
    startHidden: form.startHidden.checked,
  };
}

async function save(event) {
  event.preventDefault();
  const button = event.submitter ?? $('#settings button[type=submit]');
  button.disabled = true;
  try {
    const result = await window.desktop.saveSettings(formValue());
    settings = result;
    const form = $('#settings');
    form.connectorKey.value = '';
    // Show what was actually kept, not what was typed: a refused address stays visible in the notice.
    form.cloudUrl.value = settings.cloudUrl ?? '';
    form.serverUrl.value = settings.serverUrl ?? '';
    renderForm();
    const refused = describeProblems(result.saveProblems ?? []);
    const lines = refused.length ? refused : [words().saved];
    if (result.deployment === 'cancelled') lines.push(words().deploymentCancelled);
    $('#form-message').textContent = lines.join(' · ');
  } finally {
    button.disabled = false;
  }
}

async function test() {
  const form = $('#settings');
  const message = $('#form-message');
  message.textContent = words().testing;
  const serverUrl = form.serverUrl.value || (form.profile.value === 'standalone' ? 'http://127.0.0.1:5000' : settings?.suggestedServer);
  const result = await window.desktop.test(serverUrl, form.connectorKey.value);
  if (result.ok) message.textContent = fill(words().testOk, { name: result.connector, n: result.instruments });
  else if (result.message === 'missing') message.textContent = words().testMissing;
  else if (result.status === 401) message.textContent = words().testUnauthorized;
  else if (result.status === 402 || result.status === 403) message.textContent = words().testUnpaid;
  else message.textContent = fill(words().testFailed, { why: result.message || result.status });
}

async function start() {
  settings = await window.desktop.getSettings();
  language = settings.language === 'en' ? 'en' : 'ar';
  const form = $('#settings');
  form.cloudUrl.value = settings.cloudUrl ?? '';
  form.serverUrl.value = settings.serverUrl ?? '';
  form.serverUrl.placeholder = settings.suggestedServer || form.serverUrl.placeholder;
  applyLanguage();

  form.addEventListener('submit', save);
  for (const radio of form.profile) radio.addEventListener('change', renderMode);
  form.cloudUrl.addEventListener('input', () => {
    form.serverUrl.placeholder = suggestFrom(form.cloudUrl.value) || 'https://lab.example.com/api';
  });
  $('#suggest').addEventListener('click', () => {
    form.serverUrl.value = form.profile.value === 'standalone' ? 'http://127.0.0.1:5000' : suggestFrom(form.cloudUrl.value);
  });
  $('#test').addEventListener('click', () => void test());
  $('#language').addEventListener('click', () => {
    language = language === 'ar' ? 'en' : 'ar';
    applyLanguage();
  });
  $('#open-lab').addEventListener('click', () => window.desktop.openLab());
  $('#open-logs').addEventListener('click', () => window.desktop.openLogs());
  $('#refresh-ports').addEventListener('click', () => void loadPorts());

  window.desktop.onStatus(renderStatus);
  const status = await window.desktop.status();
  if (status) renderStatus(status);
  void loadPorts();
  void pollServer();
  setInterval(() => void pollServer(), 10_000);
}

/** The same rule the main process and the lab app use. An address typed without a scheme means HTTPS. */
function suggestFrom(appUrl) {
  try {
    const url = new URL(/^https?:\/\//i.test(appUrl) ? appUrl : `https://${appUrl}`);
    return url.protocol === 'https:' ? `https://${url.hostname}/api` : `http://${url.hostname}:5000`;
  } catch {
    return '';
  }
}

void start();
