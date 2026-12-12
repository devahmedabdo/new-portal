/*
 * Space Lab for Android — the app's own screens: find the server, type the
 * code, connecting, "cannot reach the server", settings. Talks to the app
 * through SpaceLabNative.post(json); the app answers through spaceLab.receive().
 * Plain ES2015, no inline script or style (the page's CSP refuses both).
 */
(function () {
  'use strict';

  var ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  var CODE_LENGTH = 12;

  // ── icons: the lab app's sprite (Hugeicons stroke-rounded), and a few drawn alike ──
  var P = {
    server: '<path d="M19 4H5c-.93 0-1.4 0-1.77.15a2 2 0 0 0-1.08 1.08C2 5.6 2 6.07 2 7s0 1.4.15 1.77a2 2 0 0 0 1.08 1.08C3.6 10 4.07 10 5 10h14c.93 0 1.4 0 1.77-.15a2 2 0 0 0 1.08-1.08C22 8.4 22 7.93 22 7s0-1.4-.15-1.77a2 2 0 0 0-1.08-1.08C20.4 4 19.93 4 19 4Z"/><path d="M19 14H5c-.93 0-1.4 0-1.77.15a2 2 0 0 0-1.08 1.08C2 15.6 2 16.07 2 17s0 1.4.15 1.77a2 2 0 0 0 1.08 1.08C3.6 20 4.07 20 5 20h14c.93 0 1.4 0 1.77-.15a2 2 0 0 0 1.08-1.08C22 18.4 22 17.93 22 17s0-1.4-.15-1.77a2 2 0 0 0-1.08-1.08C20.4 14 19.93 14 19 14Z"/><path d="M6 7h.01M6 17h.01M10 7h4M10 17h4"/>',
    link: '<path d="M9.5 14.5l5-5"/><path d="M16.85 14.61L19.46 12a5.17 5.17 0 0 0-7.31-7.31L9.39 7.15M14.61 16.85L12 19.46A5.17 5.17 0 0 1 4.54 12l2.61-2.61"/>',
    unlink: '<path d="M16.85 14.61L19.46 12a5.17 5.17 0 0 0-7.31-7.31L9.39 7.15M14.61 16.85L12 19.46A5.17 5.17 0 0 1 4.54 12l2.61-2.61"/><path d="M3 3l18 18"/>',
    reload: '<path d="M14.5 2l1 2.55A8.5 8.5 0 0 0 4.5 17"/><path d="M8.5 22l-1-2.55A8.5 8.5 0 0 0 18.5 7"/>',
    check: '<path d="M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0Z"/><path d="M8 12.5l2.5 2.5L16 9"/>',
    warning: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 15.75h.01"/>',
    lock: '<path d="M16.5 9V6.5a4.5 4.5 0 0 0-9 0V9"/><path d="M13.5 9h-3c-2.33 0-3.5 0-4.39.47A3.5 3.5 0 0 0 4.47 11.1C4 12 4 13.17 4 15.5s0 3.5.47 4.39a3.5 3.5 0 0 0 1.64 1.64C7 22 8.16 22 10.5 22h3c2.33 0 3.5 0 4.39-.47a3.5 3.5 0 0 0 1.64-1.64C20 19 20 17.83 20 15.5s0-3.5-.47-4.39a3.5 3.5 0 0 0-1.64-1.64C17 9 15.83 9 13.5 9Z"/><circle cx="12" cy="15.5" r="2"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4.5"/><path d="M12 8.01V8"/>',
    edit: '<path d="M16.42 4.6l.99-.99a2.1 2.1 0 0 1 2.97 2.97l-.99.99M16.42 4.6L9.77 11.26a3.5 3.5 0 0 0-.92 1.62L8 16l3.12-.85a3.5 3.5 0 0 0 1.62-.92l6.66-6.66M16.42 4.6l2.97 2.97"/><path d="M19 13.5c0 3.29 0 4.93-.91 6.04a4 4 0 0 1-.55.55C16.43 21 14.79 21 11.5 21H11c-3.77 0-5.66 0-6.83-1.17S3 16.77 3 13v-.5c0-3.29 0-4.93.91-6.04a4 4 0 0 1 .55-.55C5.57 5 7.21 5 10.5 5"/>',
    wifi: '<path d="M12 18.5h.01"/><path d="M8.6 15.3a5 5 0 0 1 6.8 0"/><path d="M5.5 12.2a9.5 9.5 0 0 1 13 0"/><path d="M2.5 9a14 14 0 0 1 19 0"/>',
    wifiOff: '<path d="M12 18.5h.01"/><path d="M8.6 15.3a5 5 0 0 1 6.8 0"/><path d="M5.5 12.2a9.5 9.5 0 0 1 13 0"/><path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M4 3.5l16.5 16.5"/>',
    user: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20c.6-3.4 3.4-5.5 7-5.5s6.4 2.1 7 5.5"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    tablet: '<rect x="4" y="2.5" width="16" height="19" rx="3"/><path d="M11 18.5h2"/>'
  };
  function icon(name, cls) {
    return '<svg class="icon' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + P[name] + '</svg>';
  }

  // ── words ──────────────────────────────────────────────────────────────
  var T = {
    ar: {
      tagline: 'معملك على هذا الجهاز',
      brandTagline: 'معملك كله على هذا الجهاز',
      f1t: 'على شبكة المعمل', f1d: 'يعمل دون إنترنت، مثل كمبيوترات المعمل.',
      f2t: 'مرتبط بسيرفر معملك وحده', f2d: 'يحفظ بصمة السيرفر ولا يفتح غيره.',
      f3t: 'بحسابك المعتاد', f3d: 'تدخل باسمك وصلاحياتك كما على الكمبيوتر.',
      langToggle: 'English',
      foot: 'Space Lab للأندرويد · الإصدار {v}',

      searchTitle: 'اربط هذا الجهاز بالمعمل',
      searching: 'نبحث عن سيرفر المعمل على الشبكة',
      foundOne: 'وجدنا سيرفر المعمل',
      foundMany: 'وجدنا أكثر من سيرفر — اختر سيرفر معملك',
      serverTitle: 'سيرفر Space Lab',
      version: 'الإصدار {v}',
      typeAddress: 'اكتب عنوان السيرفر بنفسك',
      noneTitle: 'لم نجد سيرفر المعمل على هذه الشبكة',
      noneLead: 'تأكد من هذه الأشياء، ثم ابحث مرة أخرى:',
      check1: 'الجهاز متصل بشبكة الواي فاي نفسها التي عليها كمبيوتر السيرفر.',
      check2: 'كمبيوتر السيرفر يعمل، وهو سيرفر لأجهزة المعمل («هذا الكمبيوتر ← الأجهزة المربوطة»).',
      check3: 'شبكة كمبيوتر السيرفر «خاصة» في إعدادات ويندوز.',
      thisDevice: 'عنوان هذا الجهاز: {a}',
      searchAgain: 'ابحث مرة أخرى',
      noNetTitle: 'الجهاز غير متصل بشبكة',
      noNetLead: 'وصّل الجهاز بشبكة الواي فاي الخاصة بالمعمل، ثم ابحث مرة أخرى.',
      backToLab: 'العودة إلى المعمل',

      addressTitle: 'عنوان سيرفر المعمل',
      addressLead: 'تجده على كمبيوتر السيرفر في «هذا الكمبيوتر ← الأجهزة المربوطة»، تحت «العناوين».',
      addressLabel: 'العنوان',
      continue: 'متابعة',
      checking: 'جارٍ التحقق…',
      invalidAddress: 'اكتب عنوانًا مثل 192.168.1.10',
      noServerThere: 'لا يجيب سيرفر Space Lab على هذا العنوان.',
      backToSearch: 'رجوع إلى البحث',

      codeTitle: 'اكتب رمز الربط',
      codeLead: 'رمز من 12 حرفًا يظهر على كمبيوتر السيرفر، صالح عشر دقائق.',
      howTo: 'على كمبيوتر السيرفر افتح {path} واضغط {button}.',
      howToPath: 'هذا الكمبيوتر ← الأجهزة المربوطة',
      howToButton: '«ربط جهاز جديد»',
      change: 'تغيير',
      namedAs: 'سيظهر على السيرفر باسم {n}',
      rename: 'تعديل',
      deviceName: 'اسم هذا الجهاز',
      pair: 'ربط الجهاز',
      pairing: 'جارٍ الربط…',

      'err.wrong-code': 'الرمز غير صحيح أو انتهت صلاحيته.',
      'err.no-code': 'لا يوجد رمز ربط صالح على السيرفر — اطلب رمزًا جديدًا.',
      'err.host-not-proved': 'هذا العنوان لم يُثبت أنه سيرفر المعمل — لم يُحفظ شيء.',
      'err.device-limit': 'وصل السيرفر إلى أقصى عدد من الأجهزة يسمح به ترخيصه.',
      'err.too-many-attempts': 'محاولات كثيرة — انتظر دقيقة ثم حاول.',
      'err.unreachable': 'تعذّر الوصول إلى السيرفر. تأكد أن الجهاز على شبكة المعمل.',
      'err.not-a-server': 'هذا العنوان ليس سيرفر Space Lab.',
      'err.bad-request': 'رفض السيرفر الطلب. حدّث برنامج Space Lab على كمبيوتر السيرفر.',
      errGeneric: 'تعذّر الربط ({r}).',

      pairedTitle: 'تم ربط الجهاز بالمعمل',
      pairedLead: 'من الآن يفتح هذا الجهاز المعمل مباشرة. ادخل بحسابك كالمعتاد.',
      fpLabel: 'بصمة السيرفر',
      fpNote: 'هي نفسها التي ظهرت مع الرمز على كمبيوتر السيرفر.',
      openLab: 'افتح المعمل',

      opening: 'جارٍ فتح المعمل',
      searchingMoved: 'السيرفر ليس على عنوانه المعتاد — نبحث عنه على الشبكة',

      offTitle: 'تعذّر الوصول إلى سيرفر المعمل',
      offLead: 'قد يكون السبب:',
      off1: 'كمبيوتر السيرفر مغلق أو في وضع السكون.',
      off2: 'هذا الجهاز على شبكة غير شبكة المعمل.',
      off3: 'الشبكة نفسها متوقفة (الراوتر).',
      retry: 'حاول مرة أخرى',
      retryIn: 'حاول مرة أخرى ({s})',
      settings: 'إعدادات الربط',

      removedTitle: 'أُزيل هذا الجهاز من السيرفر',
      removedLead: 'أزاله مسؤول السيرفر من «الأجهزة المربوطة». اربطه من جديد برمز جديد من كمبيوتر السيرفر.',
      pairAgain: 'اربطه من جديد',

      changedTitle: 'تغيّرت بصمة السيرفر',
      changedLead: 'على عنوان المعمل سيرفر بمفتاح غير الذي رُبط به هذا الجهاز، فلم يُفتح. إن أُعيد تثبيت السيرفر فاربط الجهاز من جديد، وإلا فأخبر مسؤول المعمل أولًا.',
      newFp: 'البصمة الآن',
      savedFp: 'البصمة المحفوظة',

      settingsTitle: 'إعدادات الربط',
      server: 'السيرفر',
      serverVersion: 'إصدار السيرفر',
      fingerprint: 'بصمة السيرفر',
      device: 'اسم الجهاز',
      pairedAt: 'تاريخ الربط',
      pairOther: 'اربط بسيرفر آخر',
      unpair: 'إلغاء الربط',
      unpairTitle: 'إلغاء ربط هذا الجهاز؟',
      unpairLead: 'سينسى هذا الجهاز سيرفر المعمل. لإزالته من السيرفر أيضًا: «هذا الكمبيوتر ← الأجهزة المربوطة ← إزالة».',
      cancel: 'تراجع'
    },
    en: {
      tagline: 'Your laboratory on this device',
      brandTagline: 'Your whole laboratory on this device',
      f1t: 'On the laboratory’s network', f1d: 'Works without internet, like the lab’s PCs.',
      f2t: 'Bound to your laboratory’s server', f2d: 'It keeps the server’s fingerprint and opens no other.',
      f3t: 'With your usual account', f3d: 'Sign in with your name and permissions, as on a PC.',
      langToggle: 'العربية',
      foot: 'Space Lab for Android · version {v}',

      searchTitle: 'Connect this device to the laboratory',
      searching: 'Looking for the laboratory server on the network',
      foundOne: 'Found the laboratory server',
      foundMany: 'More than one server found — choose your laboratory’s',
      serverTitle: 'Space Lab server',
      version: 'Version {v}',
      typeAddress: 'Type the server’s address yourself',
      noneTitle: 'No laboratory server on this network',
      noneLead: 'Check these, then search again:',
      check1: 'This device is on the same Wi-Fi as the server PC.',
      check2: 'The server PC is on, and serves the laboratory’s devices (This PC → Paired PCs).',
      check3: 'The server PC’s network is “Private” in Windows settings.',
      thisDevice: 'This device’s address: {a}',
      searchAgain: 'Search again',
      noNetTitle: 'This device is on no network',
      noNetLead: 'Connect it to the laboratory’s Wi-Fi, then search again.',
      backToLab: 'Back to the laboratory',

      addressTitle: 'The laboratory server’s address',
      addressLead: 'Shown on the server PC under This PC → Paired PCs, in “Addresses”.',
      addressLabel: 'Address',
      continue: 'Continue',
      checking: 'Checking…',
      invalidAddress: 'Type an address like 192.168.1.10',
      noServerThere: 'No Space Lab server answers at this address.',
      backToSearch: 'Back to searching',

      codeTitle: 'Enter the pairing code',
      codeLead: 'A 12-character code shown on the server PC, good for ten minutes.',
      howTo: 'On the server PC open {path} and press {button}.',
      howToPath: 'This PC → Paired PCs',
      howToButton: '“Pair a new PC”',
      change: 'Change',
      namedAs: 'Listed on the server as {n}',
      rename: 'Rename',
      deviceName: 'This device’s name',
      pair: 'Pair this device',
      pairing: 'Pairing…',

      'err.wrong-code': 'The code is wrong or has expired.',
      'err.no-code': 'The server has no valid pairing code — ask for a new one.',
      'err.host-not-proved': 'This address did not prove it is the laboratory server — nothing was saved.',
      'err.device-limit': 'The server already has as many devices as its licence allows.',
      'err.too-many-attempts': 'Too many attempts — wait a minute and try again.',
      'err.unreachable': 'Could not reach the server. Make sure this device is on the laboratory’s network.',
      'err.not-a-server': 'This address is not a Space Lab server.',
      'err.bad-request': 'The server refused the request. Update Space Lab on the server PC.',
      errGeneric: 'Could not pair ({r}).',

      pairedTitle: 'This device is paired',
      pairedLead: 'From now on it opens the laboratory directly. Sign in with your usual account.',
      fpLabel: 'Server fingerprint',
      fpNote: 'The same one shown with the code on the server PC.',
      openLab: 'Open the laboratory',

      opening: 'Opening the laboratory',
      searchingMoved: 'The server is not at its usual address — looking for it on the network',

      offTitle: 'Can’t reach the laboratory server',
      offLead: 'Perhaps:',
      off1: 'The server PC is off or asleep.',
      off2: 'This device is on another network.',
      off3: 'The network itself is down (the router).',
      retry: 'Try again',
      retryIn: 'Try again ({s})',
      settings: 'Pairing settings',

      removedTitle: 'This device was removed from the server',
      removedLead: 'The server’s administrator removed it from Paired PCs. Pair it again with a new code from the server PC.',
      pairAgain: 'Pair it again',

      changedTitle: 'The server’s fingerprint changed',
      changedLead: 'A server with another key answers at the laboratory’s address, so it was not opened. If the server was reinstalled, pair this device again; otherwise tell the laboratory’s administrator first.',
      newFp: 'Fingerprint now',
      savedFp: 'Saved fingerprint',

      settingsTitle: 'Pairing settings',
      server: 'Server',
      serverVersion: 'Server version',
      fingerprint: 'Server fingerprint',
      device: 'Device name',
      pairedAt: 'Paired on',
      pairOther: 'Pair with another server',
      unpair: 'Unpair',
      unpairTitle: 'Unpair this device?',
      unpairLead: 'It will forget the laboratory server. To remove it from the server too: This PC → Paired PCs → Remove.',
      cancel: 'Cancel'
    }
  };

  var lang = (function () {
    try {
      var saved = localStorage.getItem('lang');
      if (saved === 'ar' || saved === 'en') return saved;
    } catch (e) { /* storage off */ }
    return /^ar\b/i.test(navigator.language || '') ? 'ar' : (/^en\b/i.test(navigator.language || '') ? 'en' : 'ar');
  })();

  function t(key, vars) {
    var text = T[lang][key];
    if (text === undefined) text = T.en[key];
    if (text === undefined) return key;
    if (vars) Object.keys(vars).forEach(function (k) { text = text.split('{' + k + '}').join(vars[k]); });
    return text;
  }
  function esc(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ltr(value) { return '<bdi class="ltr">' + esc(value) + '</bdi>'; }
  function send(cmd, data) {
    var message = data || {};
    message.cmd = cmd;
    if (window.SpaceLabNative) window.SpaceLabNative.post(JSON.stringify(message));
  }

  // ── state ──────────────────────────────────────────────────────────────
  var S = {
    screen: '',
    state: { appVersion: '', deviceName: '', paired: null, labLoaded: false },
    history: [],
    servers: [],
    scan: 'idle',          // idle | running | done
    scanCount: 0,
    addresses: [],
    touched: false,        // the person chose something on this search
    selected: null,        // { origin, address, version }
    address: '',
    addressError: '',
    probing: false,
    code: '',
    focused: false,
    deviceName: '',
    renaming: false,
    busy: false,
    error: '',
    fingerprint: '',
    changedFp: '',
    searching: false,
    prefillCode: '',
    confirm: false
  };
  // The field the keyboard was last opened on: the app may ask for it again ('refocus'),
  // when it had to take the view's focus first and the WebView moved the page's with it.
  var keyboardField = null;
  function typeInto(field) {
    if (!field || !document.contains(field)) return;
    keyboardField = field;
    field.focus();
    send('keyboard');
  }

  var timers = {};
  function clearTimer(name) {
    if (timers[name]) { clearInterval(timers[name]); clearTimeout(timers[name]); delete timers[name]; }
  }

  var $screen = document.getElementById('screen');

  // ── the frame: brand panel, header, footer ─────────────────────────────
  function renderChrome() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.getElementById('tagline').textContent = t('tagline');
    document.getElementById('lang').textContent = t('langToggle');
    document.getElementById('foot').textContent = S.state.appVersion ? t('foot', { v: S.state.appVersion }) : '';
    document.getElementById('brand').innerHTML =
      '<img class="logo" src="logo.png" alt="">' +
      '<h2><span dir="ltr">Space Lab</span></h2>' +
      '<p class="tagline">' + esc(t('brandTagline')) + '</p>' +
      '<ul class="features">' +
      feature('wifi', 'f1t', 'f1d') + feature('lock', 'f2t', 'f2d') + feature('user', 'f3t', 'f3d') +
      '</ul>' +
      '<div class="domain">spacea.dev</div>';
  }
  function feature(name, title, detail) {
    return '<li><span class="bullet">' + icon(name) + '</span><div><b>' + esc(t(title)) + '</b><span>' + esc(t(detail)) + '</span></div></li>';
  }

  document.getElementById('lang').addEventListener('click', function () {
    lang = lang === 'ar' ? 'en' : 'ar';
    try { localStorage.setItem('lang', lang); } catch (e) { /* storage off */ }
    renderChrome();
    render(false);
  });

  // ── screens ────────────────────────────────────────────────────────────
  var VIEWS = {};
  var AFTER = {};

  function go(screen, push) {
    if (push && S.screen && S.screen !== screen) S.history.push(S.screen);
    leave(S.screen);
    S.screen = screen;
    render(true);
    enter(screen);
  }

  function render(animate) {
    var view = VIEWS[S.screen];
    $screen.innerHTML = view ? view() : '';
    var card = $screen.firstElementChild;
    if (animate && card) card.classList.add('enter');
    if (AFTER[S.screen]) AFTER[S.screen]();
    renderOverlay();
  }

  function enter(screen) {
    if (screen === 'search') {
      S.servers = [];
      S.touched = false;
      S.scan = 'running';
      render(false);
      send('scan');
    }
    if (screen === 'offline') startRetry();
    if (screen === 'success') startOpen();
  }

  function leave(screen) {
    if (screen === 'offline') clearTimer('retry');
    if (screen === 'success') clearTimer('open');
    if (screen === 'search') send('stopScan');
  }

  function on(selector, event, handler) {
    var all = $screen.querySelectorAll(selector);
    for (var i = 0; i < all.length; i++) all[i].addEventListener(event, handler);
  }

  // search ───────────────────────────────────────────────────────────────
  VIEWS.search = function () {
    var found = S.servers.length;
    var running = S.scan === 'running';
    var none = S.scan === 'done' && found === 0;
    var noNet = none && S.scanCount < 0;
    var html = '<div class="card">';
    if (none) {
      html += '<div class="badge ' + (noNet ? 'warn' : 'muted') + '">' + icon(noNet ? 'wifiOff' : 'server') + '</div>';
      html += '<h1 class="center">' + esc(t(noNet ? 'noNetTitle' : 'noneTitle')) + '</h1>';
      if (noNet) {
        html += '<p class="lead center">' + esc(t('noNetLead')) + '</p>';
      } else {
        html += '<p class="lead center">' + esc(t('noneLead')) + '</p>';
        html += '<ul class="checks"><li>' + esc(t('check1')) + '</li><li>' + esc(t('check2')) + '</li><li>' + esc(t('check3')) + '</li></ul>';
        if (S.addresses.length) html += '<p class="here">' + t('thisDevice', { a: ltr(S.addresses.join(' · ')) }) + '</p>';
      }
      html += '<div class="actions">' +
        '<button class="btn primary" data-act="rescan" type="button">' + icon('reload') + '<span>' + esc(t('searchAgain')) + '</span></button>' +
        '<button class="btn ghost" data-act="address" type="button"><span>' + esc(t('typeAddress')) + '</span></button>' +
        '</div>';
    } else {
      html += '<h1 class="center">' + esc(t('searchTitle')) + '</h1>';
      html += '<div class="radar' + (running ? '' : ' idle') + '"><div class="ring"></div><div class="ring"></div><div class="ring"></div><div class="sweep"></div><div class="core">' + icon(found ? 'server' : 'wifi') + '</div></div>';
      if (running && !found) {
        html += '<div class="status"><span>' + esc(t('searching')) + '</span><span class="dots"><span></span><span></span><span></span></span></div>';
      } else if (found) {
        html += '<div class="status">' + esc(t(found > 1 ? 'foundMany' : 'foundOne')) + (running ? ' <span class="dots"><span></span><span></span><span></span></span>' : '') + '</div>';
      }
      if (found) {
        html += '<ul class="servers">' + S.servers.map(function (server, i) {
          return '<li><button class="server" data-server="' + i + '" type="button">' +
            '<span class="tile">' + icon('server') + '</span>' +
            '<span><span class="title">' + esc(t('serverTitle')) + '</span><br><span class="meta">' + ltr(server.address) +
            (server.version ? ' · ' + esc(t('version', { v: server.version })) : '') + '</span></span>' +
            icon('chevron', 'chev') + '</button></li>';
        }).join('') + '</ul>';
      }
      html += '<div class="actions"><button class="btn text" data-act="address" type="button">' + esc(t('typeAddress')) + '</button></div>';
    }
    if (S.state.paired && S.state.labLoaded) {
      html += '<div class="actions"><button class="btn text" data-act="close" type="button">' + esc(t('backToLab')) + '</button></div>';
    }
    return html + '</div>';
  };
  AFTER.search = function () {
    on('[data-server]', 'click', function (event) {
      S.touched = true;
      choose(S.servers[Number(event.currentTarget.getAttribute('data-server'))]);
    });
    on('[data-act="rescan"]', 'click', function () { go('search', false); });
    on('[data-act="address"]', 'click', function () { S.touched = true; S.addressError = ''; go('address', true); });
    on('[data-act="close"]', 'click', function () { send('close'); });
  };

  function choose(server) {
    if (!server) return;
    S.selected = server;
    S.code = S.prefillCode || '';
    S.prefillCode = '';
    S.error = '';
    S.busy = false;
    S.renaming = false;
    if (!S.deviceName) S.deviceName = (S.state.paired && S.state.paired.deviceName) || S.state.deviceName || '';
    go('code', true);
  }

  // address ──────────────────────────────────────────────────────────────
  VIEWS.address = function () {
    return '<div class="card">' +
      '<div class="badge">' + icon('server') + '</div>' +
      '<h1 class="center">' + esc(t('addressTitle')) + '</h1>' +
      '<p class="lead center">' + esc(t('addressLead')) + '</p>' +
      '<form id="address-form" novalidate>' +
      '<div class="field"><label for="address">' + esc(t('addressLabel')) + '</label>' +
      '<input class="input ltr-input' + (S.addressError ? ' bad' : '') + '" id="address" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="192.168.1.10" value="' + esc(S.address) + '"></div>' +
      '<div class="error-text">' + esc(S.addressError) + '</div>' +
      '<div class="actions"><button class="btn primary" type="submit"' + (S.probing ? ' disabled' : '') + '>' +
      (S.probing ? '<span class="spinner"></span><span>' + esc(t('checking')) + '</span>' : '<span>' + esc(t('continue')) + '</span>') + '</button>' +
      '<button class="btn text" data-act="back" type="button">' + esc(t('backToSearch')) + '</button></div>' +
      '</form></div>';
  };
  AFTER.address = function () {
    var input = document.getElementById('address');
    if (!S.probing) setTimeout(function () { typeInto(input); }, 60);
    input.addEventListener('input', function () { S.address = input.value; if (S.addressError) { S.addressError = ''; input.classList.remove('bad'); $screen.querySelector('.error-text').textContent = ''; } });
    document.getElementById('address-form').addEventListener('submit', function (event) {
      event.preventDefault();
      probe();
    });
    on('[data-act="back"]', 'click', function () { back(); });
  };
  function probe() {
    var text = (S.address || '').trim();
    if (!/^(https?:\/\/)?[A-Za-z0-9.-]+(:\d{1,5})?\/?$/.test(text)) {
      S.addressError = t('invalidAddress');
      render(false);
      return;
    }
    S.probing = true;
    S.addressError = '';
    render(false);
    send('probe', { address: text });
  }

  // code ─────────────────────────────────────────────────────────────────
  VIEWS.code = function () {
    var server = S.selected || {};
    var boxes = '';
    for (var g = 0; g < 3; g++) {
      if (g) boxes += '<span class="dash"></span>';
      boxes += '<span class="group">';
      for (var i = g * 4; i < g * 4 + 4; i++) boxes += '<span class="box" data-box="' + i + '"></span>';
      boxes += '</span>';
    }
    var name = S.deviceName || S.state.deviceName;
    return '<div class="card">' +
      '<div class="center"><span class="chip"><span class="dot"></span><span>' + esc(t('serverTitle')) + ' · ' + ltr(server.address) + '</span>' +
      '<button type="button" data-act="change">' + esc(t('change')) + '</button></span></div>' +
      '<h1 class="center">' + esc(t('codeTitle')) + '</h1>' +
      '<p class="lead center">' + esc(t('codeLead')) + '</p>' +
      '<div class="code-wrap"><div class="code" id="code">' + boxes + '</div>' +
      '<input class="code-input" id="code-input" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="20" enterkeyhint="go" aria-label="' + esc(t('codeTitle')) + '"></div>' +
      '<div class="error-text" id="code-error"></div>' +
      (S.renaming
        ? '<div class="field"><label for="device-name">' + esc(t('deviceName')) + '</label><input class="input" id="device-name" maxlength="80" autocomplete="off" value="' + esc(name) + '"></div>'
        : '<div class="name-row"><span>' + t('namedAs', { n: '<b>' + esc(name) + '</b>' }) + '</span><button type="button" data-act="rename">' + esc(t('rename')) + '</button></div>') +
      '<div class="actions"><button class="btn primary" id="pair" type="button"></button></div>' +
      '<div class="hint">' + icon('info') + '<span>' + t('howTo', { path: '<b class="path">' + esc(t('howToPath')) + '</b>', button: '<b>' + esc(t('howToButton')) + '</b>' }) + '</span></div>' +
      '</div>';
  };
  AFTER.code = function () {
    var input = document.getElementById('code-input');
    input.value = S.code;
    input.addEventListener('focus', function () { S.focused = true; drawCode(); });
    input.addEventListener('blur', function () { S.focused = false; drawCode(); });
    input.addEventListener('input', function (event) {
      var clean = normalize(input.value);
      if (!event.isComposing && input.value !== clean) input.value = clean;
      S.code = clean;
      S.error = '';
      drawCode();
      if (S.code.length === CODE_LENGTH && !S.busy) pair();
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && S.code.length === CODE_LENGTH && !S.busy) pair();
    });
    document.getElementById('pair').addEventListener('click', function () {
      if (S.code.length === CODE_LENGTH) pair(); else input.focus();
    });
    on('[data-act="change"]', 'click', function () { back(); });
    on('[data-act="rename"]', 'click', function () {
      S.renaming = true;
      render(false);
      var field = document.getElementById('device-name');
      field.focus();
      field.select();
    });
    var nameField = document.getElementById('device-name');
    if (nameField) nameField.addEventListener('input', function () { S.deviceName = nameField.value; });
    drawCode();
    if (!S.renaming) setTimeout(function () { typeInto(input); }, 80);
    if (S.code.length === CODE_LENGTH && !S.busy && !S.error) pair();
  };

  function normalize(text) {
    var upper = String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    var out = '';
    for (var i = 0; i < upper.length && out.length < CODE_LENGTH; i++) if (ALPHABET.indexOf(upper[i]) >= 0) out += upper[i];
    return out;
  }

  function drawCode() {
    var code = document.getElementById('code');
    if (!code) return;
    var boxes = code.querySelectorAll('.box');
    var caret = Math.min(S.code.length, CODE_LENGTH - 1);
    var typing = S.focused && !S.busy && S.code.length < CODE_LENGTH;
    for (var i = 0; i < boxes.length; i++) {
      boxes[i].textContent = S.code[i] || '';
      boxes[i].classList.toggle('filled', !!S.code[i]);
      boxes[i].classList.toggle('caret', typing && i === caret);
    }
    var groups = code.querySelectorAll('.group');
    for (var g = 0; g < groups.length; g++) {
      groups[g].classList.toggle('full', S.code.length >= (g + 1) * 4);
      groups[g].classList.toggle('active', typing && caret >= g * 4 && caret < (g + 1) * 4);
    }
    code.classList.toggle('busy', S.busy);
    code.classList.toggle('bad', !!S.error);
    document.getElementById('code-error').textContent = S.error;
    var input = document.getElementById('code-input');
    input.disabled = S.busy;
    var button = document.getElementById('pair');
    button.disabled = S.busy || S.code.length !== CODE_LENGTH;
    button.innerHTML = S.busy ? '<span class="spinner"></span><span>' + esc(t('pairing')) + '</span>' : icon('link') + '<span>' + esc(t('pair')) + '</span>';
  }

  function pair() {
    if (!S.selected) return;
    var field = document.getElementById('device-name');
    if (field) S.deviceName = field.value;
    S.busy = true;
    S.error = '';
    drawCode();
    send('pair', {
      origin: S.selected.origin,
      code: S.code,
      deviceName: (S.deviceName || S.state.deviceName || '').trim(),
      version: S.selected.version || ''
    });
  }

  // success ──────────────────────────────────────────────────────────────
  VIEWS.success = function () {
    return '<div class="card center">' +
      '<svg class="tick" viewBox="0 0 96 96" aria-hidden="true"><circle class="disc" cx="48" cy="48" r="44"/><circle class="circle" cx="48" cy="48" r="40"/><path class="mark" d="M32 49l11 11 22-24"/></svg>' +
      '<h1>' + esc(t('pairedTitle')) + '</h1>' +
      '<p class="lead">' + esc(t('pairedLead')) + '</p>' +
      '<div class="fp"><span class="label">' + esc(t('fpLabel')) + '</span><span class="value">' + esc(S.fingerprint) + '</span><span class="note">' + esc(t('fpNote')) + '</span></div>' +
      '<div class="actions"><button class="btn primary" data-act="open" type="button"><span class="fill" id="open-fill"></span>' + icon('check') + '<span>' + esc(t('openLab')) + '</span></button></div>' +
      '</div>';
  };
  AFTER.success = function () {
    on('[data-act="open"]', 'click', function () { clearTimer('open'); send('open'); });
  };
  function startOpen() {
    var fill = document.getElementById('open-fill');
    var wait = 4500;
    if (fill) { fill.style.animationDuration = wait + 'ms'; fill.classList.add('run'); }
    clearTimer('open');
    timers.open = setTimeout(function () { delete timers.open; send('open'); }, wait);
  }

  // connecting ───────────────────────────────────────────────────────────
  VIEWS.connecting = function () {
    var paired = S.state.paired;
    return '<div class="connecting enter">' +
      '<div class="pulse"><span class="halo"></span><span class="halo"></span><img src="logo.png" alt=""></div>' +
      '<h1>' + esc(t('opening')) + '</h1>' +
      '<p class="lead">' + (S.searching ? esc(t('searchingMoved')) : (paired ? ltr(paired.address) : '')) + '</p>' +
      '<div class="bar"></div>' +
      '</div>';
  };

  // offline ──────────────────────────────────────────────────────────────
  VIEWS.offline = function () {
    return '<div class="card">' +
      '<div class="badge warn">' + icon('wifiOff') + '</div>' +
      '<h1 class="center">' + esc(t('offTitle')) + '</h1>' +
      '<p class="lead center">' + esc(t('offLead')) + '</p>' +
      '<ul class="checks"><li>' + esc(t('off1')) + '</li><li>' + esc(t('off2')) + '</li><li>' + esc(t('off3')) + '</li></ul>' +
      (S.addresses.length ? '<p class="here">' + t('thisDevice', { a: ltr(S.addresses.join(' · ')) }) + '</p>' : '') +
      '<div class="actions">' +
      '<button class="btn primary" data-act="retry" type="button">' + icon('reload') + '<span id="retry-label">' + esc(t('retry')) + '</span></button>' +
      '<button class="btn ghost" data-act="settings" type="button"><span>' + esc(t('settings')) + '</span></button>' +
      '</div></div>';
  };
  AFTER.offline = function () {
    on('[data-act="retry"]', 'click', function () { clearTimer('retry'); send('retry'); });
    on('[data-act="settings"]', 'click', function () { clearTimer('retry'); go('settings', true); });
  };
  function startRetry() {
    var left = 15;
    var label = function () { var el = document.getElementById('retry-label'); if (el) el.textContent = t('retryIn', { s: left }); };
    clearTimer('retry');
    label();
    timers.retry = setInterval(function () {
      left--;
      if (left <= 0) { clearTimer('retry'); send('retry'); return; }
      label();
    }, 1000);
  }

  // removed / changed ────────────────────────────────────────────────────
  VIEWS.removed = function () {
    return '<div class="card center">' +
      '<div class="badge error">' + icon('unlink') + '</div>' +
      '<h1>' + esc(t('removedTitle')) + '</h1>' +
      '<p class="lead">' + esc(t('removedLead')) + '</p>' +
      '<div class="actions"><button class="btn primary" data-act="again" type="button">' + icon('link') + '<span>' + esc(t('pairAgain')) + '</span></button></div>' +
      '</div>';
  };
  // The same address first: the app answers with the code screen of the server there,
  // and with a search when nothing answers.
  function pairAgain(event) { event.currentTarget.disabled = true; send('repair'); }
  AFTER.removed = function () { on('[data-act="again"]', 'click', pairAgain); };

  VIEWS.changed = function () {
    var paired = S.state.paired || {};
    return '<div class="card center">' +
      '<div class="badge error">' + icon('lock') + '</div>' +
      '<h1>' + esc(t('changedTitle')) + '</h1>' +
      '<p class="lead">' + esc(t('changedLead')) + '</p>' +
      '<div class="fp warn"><span class="label">' + esc(t('newFp')) + '</span><span class="value">' + esc(S.changedFp) + '</span></div>' +
      '<div class="fp"><span class="label">' + esc(t('savedFp')) + '</span><span class="value">' + esc(paired.fingerprint) + '</span></div>' +
      '<div class="actions">' +
      '<button class="btn primary" data-act="again" type="button">' + icon('link') + '<span>' + esc(t('pairAgain')) + '</span></button>' +
      '<button class="btn ghost" data-act="retry" type="button">' + icon('reload') + '<span>' + esc(t('retry')) + '</span></button>' +
      '</div></div>';
  };
  AFTER.changed = function () {
    on('[data-act="again"]', 'click', pairAgain);
    on('[data-act="retry"]', 'click', function () { send('retry'); });
  };

  // settings ─────────────────────────────────────────────────────────────
  VIEWS.settings = function () {
    var p = S.state.paired;
    if (!p) return '';
    var date = '';
    try {
      date = new Date(p.pairedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (e) { date = ''; }
    var row = function (key, value, mono) {
      return '<div class="row"><span class="k">' + esc(t(key)) + '</span><span class="v' + (mono ? ' mono' : '') + '">' + value + '</span></div>';
    };
    return '<div class="card">' +
      '<div class="badge">' + icon('link') + '</div>' +
      '<h1 class="center">' + esc(t('settingsTitle')) + '</h1>' +
      '<div class="rows">' +
      row('server', ltr(p.address)) +
      (p.version ? row('serverVersion', ltr(p.version)) : '') +
      row('fingerprint', esc(p.fingerprint), true) +
      row('device', esc(p.deviceName)) +
      (date ? row('pairedAt', esc(date)) : '') +
      '</div>' +
      '<div class="actions">' +
      '<button class="btn primary" data-act="lab" type="button"><span>' + esc(t(S.state.labLoaded ? 'backToLab' : 'openLab')) + '</span></button>' +
      '<button class="btn ghost" data-act="other" type="button"><span>' + esc(t('pairOther')) + '</span></button>' +
      '<button class="btn danger" data-act="unpair" type="button">' + icon('unlink') + '<span>' + esc(t('unpair')) + '</span></button>' +
      '</div></div>';
  };
  AFTER.settings = function () {
    on('[data-act="lab"]', 'click', function () { send(S.state.labLoaded ? 'close' : 'open'); });
    on('[data-act="other"]', 'click', function () { go('search', true); });
    on('[data-act="unpair"]', 'click', function () { S.confirm = true; renderOverlay(); });
  };

  function renderOverlay() {
    var overlay = document.getElementById('overlay');
    if (!S.confirm) { overlay.innerHTML = ''; return; }
    overlay.innerHTML = '<div class="sheet-back" data-act="dismiss"><div class="sheet" data-sheet>' +
      '<div class="badge error">' + icon('unlink') + '</div>' +
      '<h1 class="center">' + esc(t('unpairTitle')) + '</h1>' +
      '<p class="lead center">' + esc(t('unpairLead')) + '</p>' +
      '<div class="actions"><button class="btn danger" data-act="confirm" type="button"><span>' + esc(t('unpair')) + '</span></button>' +
      '<button class="btn ghost" data-act="cancel" type="button"><span>' + esc(t('cancel')) + '</span></button></div>' +
      '</div></div>';
    overlay.querySelector('[data-act="confirm"]').addEventListener('click', function () { S.confirm = false; renderOverlay(); send('forget'); });
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', function () { S.confirm = false; renderOverlay(); });
    overlay.querySelector('[data-act="dismiss"]').addEventListener('click', function (event) {
      if (event.target === event.currentTarget) { S.confirm = false; renderOverlay(); }
    });
  }

  // ── from the app ───────────────────────────────────────────────────────
  function receive(message) {
    if (!message || !message.type) return;
    if (message.state) {
      S.state = message.state;
      renderChrome();
    }
    switch (message.type) {
      case 'screen':
        S.history = [];
        S.searching = false;
        S.confirm = false;
        if (message.addresses) S.addresses = message.addresses;
        if (message.fingerprint) S.changedFp = message.fingerprint;
        if (message.prefillCode) S.prefillCode = normalize(message.prefillCode);
        if (message.server) {
          // Straight to the code for this server; back still leads to the search.
          S.servers = [message.server];
          S.screen = 'search';
          choose(message.server);
          return;
        }
        if (message.prefillAddress) {
          S.address = message.prefillAddress;
          go('address', false);
          probe();
          return;
        }
        go(message.screen, false);
        break;
      case 'found':
        if (!S.servers.some(function (s) { return s.origin === message.server.origin; })) S.servers.push(message.server);
        if (S.screen === 'search') render(false);
        break;
      case 'scanDone':
        S.scan = 'done';
        S.scanCount = message.count;
        S.addresses = message.addresses || [];
        if (S.screen !== 'search') break;
        render(false);
        // One server, nothing chosen yet: go on to the code by itself.
        if (S.servers.length === 1 && !S.touched) {
          clearTimer('auto');
          timers.auto = setTimeout(function () {
            delete timers.auto;
            if (S.screen === 'search' && !S.touched) choose(S.servers[0]);
          }, 700);
        }
        break;
      case 'probe':
        S.probing = false;
        if (message.ok) {
          choose(message.server);
        } else {
          S.addressError = t(message.reason === 'invalid' ? 'invalidAddress' : 'noServerThere');
          if (S.screen === 'address') render(false);
        }
        break;
      case 'paired':
        S.busy = false;
        S.fingerprint = message.fingerprint;
        S.history = [];
        go('success', false);
        break;
      case 'pairFailed':
        S.busy = false;
        var key = 'err.' + message.reason;
        S.error = T[lang][key] ? t(key) : t('errGeneric', { r: message.reason });
        if (message.reason === 'wrong-code' || message.reason === 'no-code') {
          S.code = '';
          var input = document.getElementById('code-input');
          if (input) input.value = '';
        }
        drawCode();
        var code = document.getElementById('code');
        if (code) {
          code.classList.remove('shake');
          void code.offsetWidth;
          code.classList.add('shake');
        }
        var field = document.getElementById('code-input');
        if (field && !S.renaming) field.focus();
        break;
      case 'refocus':
        if (keyboardField && document.contains(keyboardField)) typeInto(keyboardField);
        break;
      case 'searching':
        S.searching = true;
        if (S.screen === 'connecting') render(false);
        break;
    }
  }

  /** The system's back button: true when the page stepped back itself. */
  function back() {
    if (S.confirm) { S.confirm = false; renderOverlay(); return true; }
    if ((S.screen === 'address' || S.screen === 'code') && !S.busy) {
      var previous = S.history.pop() || 'search';
      leave(S.screen);
      S.screen = previous;
      render(true);
      if (previous === 'search' && S.scan !== 'running' && S.servers.length === 0) enter('search');
      return true;
    }
    if (S.screen === 'search' && S.history.length) {
      go(S.history.pop(), false);
      return true;
    }
    return false;
  }

  window.spaceLab = { receive: receive, back: back };
  renderChrome();
  send('init');
})();
