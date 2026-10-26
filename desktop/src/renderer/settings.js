'use strict';

/**
 * The shell's own window, for what has to work before — or without — a
 * laboratory page: the first run (what this PC is), installing the laboratory
 * server, pairing with one, and pointing at another laboratory when the one
 * set cannot be reached. Plus a summary of the connector and the server.
 *
 * Everything else about this PC — the analysers, the connector's server and
 * key, the laboratory server's accounts, the paired PCs, how the app starts —
 * is in the lab app, under This PC (D21).
 *
 * Everything it shows is written with textContent — a value from anywhere
 * else is never read as markup.
 */

const WORDS = {
  ar: {
    laboratory: 'المعمل',
    welcomeTitle: "أهلاً — كيف يعمل هذا المعمل؟",
    welcomeHint: "اختر ما يكون هذا الكمبيوتر للمعمل. يمكن تغيير ذلك لاحقاً من الإعدادات.",
    welcomeOnline: "المعمل يعمل أونلاين",
    welcomeOnlineHint: "يفتح البرنامج عنوان المعمل على الإنترنت.",
    welcomeServer: "هذا الكمبيوتر هو سيرفر المعمل",
    welcomeServerHint: "البيانات تُحفظ هنا، دون إنترنت. يمكنه أيضاً خدمة باقي كمبيوترات المعمل على الشبكة.",
    welcomeClient: "الاتصال بسيرفر المعمل",
    welcomeClientHint: "كمبيوتر في معمل له سيرفر على الشبكة الداخلية.",
    installTitle: "تثبيت سيرفر المعمل على هذا الكمبيوتر",
    installHint: "من وسيط التثبيت (مجلد أو فلاشة). يحتاج صلاحيات المسؤول — سيطلبها ويندوز. يأتي MongoDB مع الوسيط؛ الوسائط الأقدم تحتاج MongoDB 8.0 مثبتاً على هذا الكمبيوتر.",
    mediaMongo: " يحمل MongoDB {version} — لا حاجة لتثبيته.",
    chooseMedia: "اختيار مجلد وسيط التثبيت…",
    mediaReady: "سيرفر الإصدار {version} — موقّع. يُفحص كل ملف منه قبل تثبيت أي شيء.",
    mediaUnsigned: "سيرفر الإصدار {version} — غير موقّع (للتجربة فقط).",
    mediaNoWinsw: " ينقصه برنامج الخدمة (SpaceLabServer-WinSW.exe) على الوسيط.",
    mediaFailed: {"no-bundle":"لا يوجد سيرفر في هذا المجلد.","refused":"السيرفر على هذا الوسيط مرفوض ({why}): قد يكون تالفاً أو معدّلاً.","cancelled":""},
    setupKey: "مفتاح إعداد المعمل",
    setupKeyHint: "من المورّد: يحدد المعمل (كوده واسمه ومعرّفه).",
    setupKeyLab: "المعمل: {name} ({code})",
    ownerUsername: "اسم مستخدم مدير المعمل",
    ownerPassword: "كلمة مرور المدير (8 أحرف على الأقل)",
    ownerPasswordAgain: "كلمة مرور المدير مرة أخرى",
    backupAdminHint: "مدير احتياطي: طريق ثانٍ للدخول إذا فُقدت كلمة مرور المدير. احفظ بياناته بعيدًا عن بيانات المدير.",
    backupUsername: "اسم مستخدم المدير الاحتياطي",
    backupPassword: "كلمة مرور المدير الاحتياطي (8 أحرف على الأقل)",
    backupPasswordAgain: "كلمة مرور المدير الاحتياطي مرة أخرى",
    passphraseWarning: "عبارة الاسترداد تفتح النسخ الاحتياطية. اكتبها واحفظها في مكان آمن: بدونها لا يمكن استعادة أي نسخة، ولا يمكن لأحد استرجاعها.",
    passphrase: "عبارة الاسترداد (12 حرفاً على الأقل)",
    passphraseAgain: "عبارة الاسترداد مرة أخرى",
    mongod: "MongoDB على هذا الكمبيوتر",
    mongodHint: "يُفضّل الإصدار 8.0.",
    mongodNone: "لم يُعثر على MongoDB — ثبّته أولاً",
    installLan: "يخدم باقي كمبيوترات المعمل على الشبكة",
    installCatalogue: "البدء بدليل التحاليل القياسي",
    install: "تثبيت",
    installing: "جارٍ التثبيت… قد يستغرق عدة دقائق.",
    installed: "تم التثبيت (الإصدار {version}).",
    installFailed: {"installed":"سيرفر المعمل مثبت على هذا الكمبيوتر بالفعل.","no-media":"اختر مجلد وسيط التثبيت أولاً.","no-winsw":"الوسيط ينقصه برنامج الخدمة (SpaceLabServer-WinSW.exe).","invalid":"راجع الحقول المعلّمة.","cancelled":"لم يتم التثبيت: رُفض طلب صلاحيات المسؤول.","failed":"فشل التثبيت: {why}","refused":"لم يُثبَّت شيء: ملفات السيرفر على الوسيط لا تطابق ما وُقّع ({why}) — قد يكون الوسيط تالفاً أو معدّلاً."},
    installProblems: {"setupKey":"مفتاح الإعداد غير صحيح","username":"اسم المستخدم: 3 أحرف على الأقل، بالإنجليزية","ownerPassword":"كلمة المرور قصيرة","ownerPasswordAgain":"كلمتا المرور غير متطابقتين","backupUsername":"اسم المدير الاحتياطي: 3 أحرف على الأقل، بالإنجليزية، وغير اسم المدير","backupPassword":"كلمة مرور المدير الاحتياطي قصيرة","backupPasswordAgain":"كلمتا مرور المدير الاحتياطي غير متطابقتين","passphrase":"العبارة قصيرة","passphraseAgain":"العبارتان غير متطابقتين","mongod":"اختر MongoDB"},
    title: 'إعداد هذا الكمبيوتر',
    subtitle: 'ما يكون هذا الكمبيوتر للمعمل، وتثبيت سيرفر المعمل',
    elsewhere: 'الأجهزة وبرنامج الربط وسيرفر المعمل والأجهزة المربوطة في برنامج المعمل نفسه: «هذا الجهاز» في قائمته، أو في شاشة تسجيل الدخول.',
    openLab: 'فتح المعمل',
    openLogs: 'مجلد السجلات',
    server: 'سيرفر المعمل',
    waiting: 'نتائج في الانتظار',
    waitingHint: 'نتائج الأجهزة المحفوظة على هذا الكمبيوتر حتى يستلمها السيرفر',
    settings: 'الإعدادات',
    mode: 'طريقة العمل',
    modeOnline: 'أونلاين — يفتح عنوان المعمل',
    modeOffline: 'أوفلاين — سيرفر على هذا الكمبيوتر',
    modeOnlineHint: 'النافذة تفتح عنوان المعمل على الإنترنت أو على الشبكة.',
    modeOfflineHint: 'النافذة تفتح نسخة المعمل المحفوظة داخل البرنامج، وتتصل بالسيرفر المثبت على هذا الكمبيوتر (http://127.0.0.1:5000).',
    appUrl: 'عنوان المعمل',
    appUrlHint: 'العنوان الذي يفتح به الموظفون المعمل في المتصفح.',
    save: 'حفظ',
    saved: 'تم الحفظ',
    never: 'لم يتصل بعد',
    states: {
      online: 'برنامج الربط متصل',
      offline: 'برنامج الربط لا يصل للسيرفر',
      unauthorized: 'مفتاح الربط مرفوض',
      unpaid: 'ربط الأجهزة غير مفعّل في الباقة',
      'not-configured': 'لم يُضبط بعد',
      starting: 'يبدأ…',
      stopped: 'متوقف',
    },
    notConfigured: 'يُضبط برنامج الربط من برنامج المعمل: «هذا الجهاز» ← برنامج الربط.',
    deploymentCancelled: 'لم تتغير طريقة العمل.',
    modeHost: 'سيرفر المعمل لأجهزة الشبكة — هذا الكمبيوتر هو السيرفر',
    modeClient: 'متصل بسيرفر المعمل على الشبكة',
    modeHostHint: 'هذا الكمبيوتر يشغّل سيرفر المعمل ويخدم أجهزة المعمل الأخرى على الشبكة. تُربط الأجهزة من «هذا الجهاز» في برنامج المعمل.',
    modeClientHint: 'النافذة تفتح سيرفر المعمل على الشبكة. اربط هذا الكمبيوتر به مرة واحدة برمز من مسؤول السيرفر.',
    hostAddress: 'عنوان سيرفر المعمل',
    pairingCode: 'رمز الربط',
    pairingCodeHint: 'رمز لمرة واحدة يظهر على السيرفر عند "ربط جهاز جديد"، صالح عشر دقائق.',
    pair: 'ربط هذا الكمبيوتر',
    pairing: 'جارٍ الربط…',
    paired: 'مربوط بـ {url}',
    pairFailed: {
      'wrong-code': 'الرمز غير صحيح أو انتهت صلاحيته',
      'no-code': 'لا يوجد رمز ربط صالح على السيرفر — اطلب رمزاً جديداً',
      'host-not-proved': 'هذا العنوان لم يُثبت أنه سيرفر المعمل — لم يُحفظ شيء',
      'device-limit': 'السيرفر وصل إلى أقصى عدد من الأجهزة المسموح بها',
      'too-many-attempts': 'محاولات كثيرة — انتظر دقيقة ثم حاول',
      'https-required': 'العنوان يجب أن يبدأ بـ https://',
      cancelled: 'لم يتغير شيء',
      unreachable: 'تعذّر الوصول إلى السيرفر: {why}',
    },
    serverMissing: 'غير مثبت على هذا الكمبيوتر',
    serverStates: { running: 'يعمل', degraded: 'يعمل بمشكلة', starting: 'يبدأ…', stopping: 'يتوقف…' },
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
      'connector.serverUrl': 'عنوان سيرفر برنامج الربط',
    },
    recovery: {
      backup: 'تعذّرت قراءة ملف الإعدادات، فاستُعيدت آخر نسخة سليمة منه. راجع الإعدادات واحفظ.',
      reset: 'تعذّرت قراءة ملف الإعدادات، فبدأ البرنامج كأنه جديد. نسخة من الملف التالف محفوظة بجواره في مجلد البرنامج.',
    },
  },
  en: {
    laboratory: 'Laboratory',
    welcomeTitle: "Welcome — how does this laboratory work?",
    welcomeHint: "Choose what this PC is to the laboratory. You can change it later in the settings.",
    welcomeOnline: "The laboratory works online",
    welcomeOnlineHint: "The app opens the laboratory’s address on the internet.",
    welcomeServer: "This PC is the laboratory’s server",
    welcomeServerHint: "The records are kept here, with no internet. It can also serve the laboratory’s other PCs on the network.",
    welcomeClient: "Connect to the laboratory’s server",
    welcomeClientHint: "A PC in a laboratory that has a server on its own network.",
    installTitle: "Install the laboratory server on this PC",
    installHint: "From the installation media (a folder or a USB stick). Needs administrator rights — Windows will ask. MongoDB comes with the media; older media need MongoDB 8.0 installed on this PC.",
    mediaMongo: " It carries MongoDB {version}: nothing to install first.",
    chooseMedia: "Choose the installation media folder…",
    mediaReady: "Server version {version} — signed. Every file of it is checked before anything is installed.",
    mediaUnsigned: "Server version {version} — UNSIGNED (for testing only).",
    mediaNoWinsw: " The service program (SpaceLabServer-WinSW.exe) is missing from the media.",
    mediaFailed: {"no-bundle":"There is no server in this folder.","refused":"The server on this media is refused ({why}): it may be damaged or altered.","cancelled":""},
    setupKey: "Laboratory setup key",
    setupKeyHint: "From your supplier: it names the laboratory (its code, name and id).",
    setupKeyLab: "Laboratory: {name} ({code})",
    ownerUsername: "The laboratory administrator’s username",
    ownerPassword: "Administrator’s password (at least 8)",
    ownerPasswordAgain: "Administrator’s password again",
    backupAdminHint: "A backup administrator: a second way in if the administrator’s password is lost. Keep its details apart from the administrator’s.",
    backupUsername: "Backup administrator’s username",
    backupPassword: "Backup administrator’s password (at least 8)",
    backupPasswordAgain: "Backup administrator’s password again",
    passphraseWarning: "The recovery passphrase opens the backups. Write it down and keep it safe: without it no backup can ever be restored, and nobody can recover it.",
    passphrase: "Recovery passphrase (at least 12)",
    passphraseAgain: "Recovery passphrase again",
    mongod: "MongoDB on this PC",
    mongodHint: "Version 8.0 is recommended.",
    mongodNone: "No MongoDB found — install it first",
    installLan: "Serve the laboratory’s other PCs on the network",
    installCatalogue: "Start with the standard test catalogue",
    install: "Install",
    installing: "Installing… this can take several minutes.",
    installed: "Installed (version {version}).",
    installFailed: {"installed":"The laboratory server is already installed on this PC.","no-media":"Choose the installation media folder first.","no-winsw":"The media is missing the service program (SpaceLabServer-WinSW.exe).","invalid":"Check the fields marked.","cancelled":"Not installed: administrator rights were refused.","failed":"The installation failed: {why}","refused":"Nothing was installed: the server’s files on the media do not match what was signed ({why}) — the media may be damaged or altered."},
    installProblems: {"setupKey":"The setup key is not right","username":"Username: at least 3 letters, in English","ownerPassword":"The password is too short","ownerPasswordAgain":"The passwords do not match","backupUsername":"Backup username: at least 3 letters, in English, not the administrator’s","backupPassword":"The backup administrator’s password is too short","backupPasswordAgain":"The backup administrator’s passwords do not match","passphrase":"The passphrase is too short","passphraseAgain":"The passphrases do not match","mongod":"Choose MongoDB"},
    title: 'Setting up this PC',
    subtitle: 'What this PC is to the laboratory, and installing its server',
    elsewhere: 'The analysers, the connector, the laboratory server and the paired PCs are in the laboratory app itself: This PC in its menu, or on its sign-in screen.',
    openLab: 'Open the lab',
    openLogs: 'Log folder',
    server: 'Laboratory server',
    waiting: 'Results waiting',
    waitingHint: 'Analyser results kept on this PC until the server takes them',
    settings: 'Settings',
    mode: 'How it runs',
    modeOnline: 'Online — opens the lab’s address',
    modeOffline: 'Offline — a server on this PC',
    modeOnlineHint: 'The window opens the lab’s address, on the internet or the local network.',
    modeOfflineHint: 'The window opens the lab build inside this app, talking to the server installed on this PC (http://127.0.0.1:5000).',
    appUrl: 'Lab address',
    appUrlHint: 'The address staff open the lab at in a browser.',
    save: 'Save',
    saved: 'Saved',
    never: 'Not yet',
    states: {
      online: 'Connector connected',
      offline: 'Connector: server unreachable',
      unauthorized: 'Connector key refused',
      unpaid: 'Analysers not in the plan',
      'not-configured': 'Not set up',
      starting: 'Starting…',
      stopped: 'Stopped',
    },
    notConfigured: 'The connector is set up in the laboratory app: This PC → Analyser connector.',
    deploymentCancelled: 'How it runs was not changed.',
    modeHost: 'Laboratory server for the network — this PC is the server',
    modeClient: 'Connected to the laboratory server on the network',
    modeHostHint: 'This PC runs the laboratory server and serves the lab’s other PCs on the network. PCs are paired from This PC in the laboratory app.',
    modeClientHint: 'The window opens the laboratory server on the network. Pair this PC with it once, with a code from the server’s administrator.',
    hostAddress: 'Laboratory server address',
    pairingCode: 'Pairing code',
    pairingCodeHint: 'A one-time code shown on the server under "Pair a new PC", valid ten minutes.',
    pair: 'Pair this PC',
    pairing: 'Pairing…',
    paired: 'Paired with {url}',
    pairFailed: {
      'wrong-code': 'The code is wrong or has expired',
      'no-code': 'The server has no valid pairing code — ask for a new one',
      'host-not-proved': 'This address did not prove it is the laboratory server — nothing was saved',
      'device-limit': 'The server already has as many PCs as it may',
      'too-many-attempts': 'Too many attempts — wait a minute and try again',
      'https-required': 'The address must start with https://',
      cancelled: 'Nothing was changed',
      unreachable: 'Could not reach the server: {why}',
    },
    serverMissing: 'Not installed on this PC',
    serverStates: { running: 'Running', degraded: 'Running, with a problem', starting: 'Starting…', stopping: 'Stopping…' },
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
      'connector.serverUrl': 'The connector’s server address',
    },
    recovery: {
      backup: 'The settings file could not be read, so the last good copy was restored. Check the settings and save.',
      reset: 'The settings file could not be read, so the app started as a fresh install. A copy of the damaged file is kept beside it in the app’s folder.',
    },
  },
};

const STATE_TONE = { online: 'success', offline: 'warning', unauthorized: 'error', unpaid: 'error', 'not-configured': 'warning' };

let language = 'ar';
let settings = null;
let lastStatus = null;

const $ = (selector) => document.querySelector(selector);
const words = () => WORDS[language];
const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));

function applyLanguage() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  for (const element of document.querySelectorAll('[data-t]')) element.textContent = words()[element.dataset.t] ?? '';
  $('#language').textContent = language === 'ar' ? 'English' : 'العربية';
  document.title = words().title;
  renderForm();
  if (lastStatus) renderStatus(lastStatus);
  if (lastServer !== undefined) renderServer(lastServer);
  if (lastConnection) renderConnection(lastConnection);
}

function renderForm() {
  if (!settings) return;
  // A fresh install has no profile yet; the form offers online first, as before.
  $('#settings').profile.value = settings.profile ?? 'online';
  renderMode();
  renderNotice();
}

function renderMode() {
  const chosen = $('#settings').profile.value;
  $('#app-url-field').hidden = chosen !== 'online';
  $('#client-fields').hidden = chosen !== 'client';
  const hints = { online: words().modeOnlineHint, standalone: words().modeOfflineHint, host: words().modeHostHint, client: words().modeClientHint };
  $('#mode-hint').textContent = hints[chosen] ?? '';
  $('#server-card').hidden = !['standalone', 'host'].includes(settings?.profile);
  $('#client-paired').textContent = settings?.host?.paired ? fill(words().paired, { url: settings.host.url }) : '';
  if (!$('#settings').hostUrl.value && settings?.host?.url) $('#settings').hostUrl.value = settings.host.url;
  // A fresh install asks first what this PC is; choosing a server where none is installed offers to install one.
  $('#welcome').hidden = settings?.profile !== null;
  $('#install-panel').hidden = !(['standalone', 'host'].includes(chosen) && installInfo && !installInfo.installed);
}

let lastConnection = null;

/** The laboratory as this PC reaches it, worded by the main process in both languages. */
function renderConnection(connection) {
  lastConnection = connection;
  const element = $('#lab-connection');
  element.textContent = connection?.label?.[language] ?? '—';
  element.classList.toggle('error-text', !!connection && connection.state !== 'connected' && connection.state !== 'not-set-up');
}

/** Whether this PC has the laboratory server, the media chosen, the MongoDB servers found. */
let installInfo = null;

async function loadInstallInfo() {
  installInfo = await window.desktop.serverInstallInfo();
  const select = $('#install-form').mongod;
  select.replaceChildren(
    ...(installInfo.mongods.length
      ? installInfo.mongods.map((found) => Object.assign(document.createElement('option'), { value: found.binary, textContent: `MongoDB ${found.version} — ${found.binary}` }))
      : [Object.assign(document.createElement('option'), { value: '', textContent: words().mongodNone })]),
  );
  $('#mongod-field').hidden = !!installInfo.media?.mongodb;
  renderMode();
}

/** The first run's three answers. */
function welcome(choice) {
  const form = $('#settings');
  form.profile.value = choice === 'server' ? 'standalone' : choice;
  renderMode();
  const target = choice === 'online' ? form.cloudUrl : choice === 'client' ? form.hostUrl : $('#install-panel').hidden ? form : $('#choose-media');
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.focus?.();
}

/** Shows which laboratory a setup key names, as it is typed. */
function showSetupKey() {
  const text = $('#install-form').setupKey.value.trim();
  let lab = null;
  try {
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    lab = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    lab = null;
  }
  $('#setup-key-lab').textContent = lab?.code ? fill(words().setupKeyLab, { name: (language === 'ar' ? lab.name?.ar : lab.name?.en) || lab.code, code: lab.code }) : '';
}

async function chooseMedia() {
  const status = $('#media-status');
  const result = await window.desktop.chooseMedia();
  if (result.ok) {
    status.textContent =
      fill(result.signed ? words().mediaReady : words().mediaUnsigned, { version: result.version }) +
      (result.mongodb ? fill(words().mediaMongo, { version: result.mongodb }) : '') +
      (result.winsw ? '' : words().mediaNoWinsw);
  } else {
    status.textContent = fill(words().mediaFailed[result.reason] ?? result.reason, { why: result.detail ?? '' });
  }
  installInfo = await window.desktop.serverInstallInfo();
  // Media that carries MongoDB asks nothing about it.
  $('#mongod-field').hidden = !!installInfo.media?.mongodb;
}

/** Installs the server; Windows asks for administrator rights. Shows the installer's progress meanwhile. */
async function installServer(event) {
  event.preventDefault();
  const form = $('#install-form');
  const message = $('#install-message');
  for (const field of form.querySelectorAll('[aria-invalid]')) field.removeAttribute('aria-invalid');
  message.textContent = words().installing;
  $('#install-button').disabled = true;
  const progress = setInterval(async () => {
    const lines = await window.desktop.installLog();
    $('#install-log').replaceChildren(...lines.map((line) => Object.assign(document.createElement('li'), { textContent: line })));
  }, 1500);
  try {
    const result = await window.desktop.installServer({
      setupKey: form.setupKey.value,
      username: form.username.value,
      ownerPassword: form.ownerPassword.value,
      ownerPasswordAgain: form.ownerPasswordAgain.value,
      backupUsername: form.backupUsername.value,
      backupPassword: form.backupPassword.value,
      backupPasswordAgain: form.backupPasswordAgain.value,
      passphrase: form.passphrase.value,
      passphraseAgain: form.passphraseAgain.value,
      mongod: form.mongod.value,
      lan: form.lan.checked,
      catalogue: form.catalogue.checked,
    });
    if (result.ok) {
      for (const name of ['ownerPassword', 'ownerPasswordAgain', 'backupPassword', 'backupPasswordAgain', 'passphrase', 'passphraseAgain']) form[name].value = '';
      message.textContent = fill(words().installed, { version: result.version });
      settings = result.settings;
      await loadInstallInfo();
      renderForm();
      void pollServer();
      return;
    }
    if (result.problems) {
      for (const name of Object.keys(result.problems)) form[name]?.setAttribute('aria-invalid', 'true');
    }
    const problems = result.problems ? Object.keys(result.problems).map((name) => words().installProblems[name] ?? name).join(' · ') : '';
    message.textContent = fill(words().installFailed[result.reason] ?? words().installFailed.failed, { why: result.message ?? result.reason }) + (problems ? ` ${problems}` : '');
  } finally {
    clearInterval(progress);
    $('#install-button').disabled = false;
  }
}

/** Pairs this PC with the laboratory server; the main process asks before anything changes. */
async function pairThisPc() {
  const form = $('#settings');
  const message = $('#pair-message');
  message.textContent = words().pairing;
  const result = await window.desktop.pair(form.hostUrl.value, form.pairingCode.value);
  form.pairingCode.value = '';
  if (result.ok) {
    settings = result.settings;
    renderForm();
    message.textContent = fill(words().paired, { url: settings.host.url });
    return;
  }
  const text = words().pairFailed[result.reason] ?? words().pairFailed.unreachable;
  message.textContent = fill(text, { why: result.message ?? result.reason });
}

let lastServer;
/** The laboratory server's own state, on a server PC: the one line of it this window keeps. */
function renderServer(status) {
  lastServer = status;
  $('#server-state').textContent = status ? (words().serverStates[status.state] ?? status.state) : words().serverMissing;
}

async function pollServer() {
  if (!['standalone', 'host'].includes(settings?.profile)) return;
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

/** The connector in one line — its state, and the results waiting on this PC. */
function renderStatus(status) {
  lastStatus = status;
  const pill = $('#state');
  pill.textContent = words().states[status.state] ?? status.state;
  pill.className = `pill ${STATE_TONE[status.state] ?? ''}`;

  const detail = $('#state-detail');
  const message = status.state === 'not-configured' ? words().notConfigured : status.state === 'online' ? '' : status.error;
  detail.hidden = !message;
  detail.textContent = message || '';

  $('#queue').textContent = String(status.queue);
}

/** What this window saves: what this PC is, and the language. The connector and how the app starts are the lab app's now. */
function formValue() {
  const form = $('#settings');
  return { profile: form.profile.value || null, cloudUrl: form.cloudUrl.value, language };
}

async function save(event) {
  event.preventDefault();
  const button = event.submitter ?? $('#settings button[type=submit]');
  button.disabled = true;
  try {
    const result = await window.desktop.saveSettings(formValue());
    settings = result;
    // Show what was actually kept, not what was typed: a refused address stays visible in the notice.
    $('#settings').cloudUrl.value = settings.cloudUrl ?? '';
    renderForm();
    const refused = describeProblems(result.saveProblems ?? []);
    const lines = refused.length ? refused : [words().saved];
    if (result.deployment === 'cancelled') lines.push(words().deploymentCancelled);
    $('#form-message').textContent = lines.join(' · ');
  } finally {
    button.disabled = false;
  }
}

async function start() {
  settings = await window.desktop.getSettings();
  language = settings.language === 'en' ? 'en' : 'ar';
  const form = $('#settings');
  form.cloudUrl.value = settings.cloudUrl ?? '';
  applyLanguage();

  form.addEventListener('submit', save);
  for (const radio of form.profile) radio.addEventListener('change', renderMode);
  $('#language').addEventListener('click', () => {
    language = language === 'ar' ? 'en' : 'ar';
    applyLanguage();
  });
  $('#open-lab').addEventListener('click', () => window.desktop.openLab());
  for (const button of document.querySelectorAll('[data-choice]')) button.addEventListener('click', () => welcome(button.dataset.choice));
  $('#choose-media').addEventListener('click', () => void chooseMedia());
  $('#install-form').addEventListener('submit', (event) => void installServer(event));
  $('#install-form').setupKey.addEventListener('input', showSetupKey);
  void loadInstallInfo();
  $('#open-logs').addEventListener('click', () => window.desktop.openLogs());
  $('#pair').addEventListener('click', () => void pairThisPc());

  window.desktop.onStatus(renderStatus);
  window.desktop.onConnection(renderConnection);
  renderConnection(await window.desktop.connection());
  const status = await window.desktop.status();
  if (status) renderStatus(status);
  void pollServer();
  setInterval(() => void pollServer(), 10_000);
}

void start();
