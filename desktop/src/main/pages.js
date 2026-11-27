// @ts-check
'use strict';

const { originOf } = require('./security/url-policy');

/**
 * Pages the main process writes itself. They carry no script at all — their
 * policy forbids it — so nothing put into them (an address, an error message)
 * can ever run.
 */

const POLICY = "default-src 'none'; style-src 'unsafe-inline'";

/** @param {unknown} value */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/**
 * The page shown when the laboratory could not be opened. "Try again" is a
 * plain link, and only to an http(s) address.
 *
 *   unreachable  the address did not answer
 *   redirected   it answered by sending the window to another site
 *   server-down  the laboratory server on this PC is not running
 *   port-busy    another program holds the port the bundled lab is served on
 *
 * @param {{ url: string, why: string, ar: boolean, reason?: 'unreachable' | 'redirected' | 'server-down' | 'port-busy' }} options
 */
function unreachablePage({ url, why, ar, reason = 'unreachable' }) {
  // The parsed address, percent-encoded: no quote, bracket or space reaches the attribute.
  const retry = originOf(url) && (reason === 'unreachable' || reason === 'server-down') ? new URL(url).href : '';
  const words = {
    unreachable: {
      title: ['تعذّر فتح المعمل', 'The lab could not be opened'],
      hint: ['برنامج الربط ما زال يعمل ويحفظ نتائج الأجهزة حتى يعود الاتصال.', 'The connector is still running and keeps analyser results until the connection is back.'],
    },
    redirected: {
      title: ['عنوان المعمل يحوّل إلى موقع آخر', 'The lab address redirects to another site'],
      hint: ['لم يُفتح الموقع الآخر. اكتب العنوان النهائي للمعمل في الإعدادات.', 'The other site was not opened. Enter the lab’s final address in the settings.'],
    },
    'server-down': {
      title: ['سيرفر المعمل على هذا الكمبيوتر لا يعمل', 'The laboratory server on this PC is not running'],
      hint: [
        'شغّل خدمة "Space Lab Server" من خدمات ويندوز، أو أعد تشغيل الكمبيوتر. البيانات محفوظة كما هي.',
        'Start the "Space Lab Server" service in Windows Services, or restart the PC. The data is untouched.',
      ],
    },
    'port-busy': {
      title: ['برنامج آخر يستخدم منفذ المعمل', 'Another program is using the lab’s port'],
      hint: [
        'المنفذ 4310 على هذا الكمبيوتر مشغول. أغلق البرنامج الذي يستخدمه ثم افتح المعمل من جديد.',
        'Port 4310 on this PC is taken. Close the program using it, then open the lab again.',
      ],
    },
  }[reason];
  const title = words.title[ar ? 0 : 1];
  const hint = words.hint[ar ? 0 : 1];
  return `<!doctype html><html dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}"><title>Space Lab</title></head>
<body style="font-family:Segoe UI,Tahoma,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f6f7f9;color:#1f2937">
<div style="max-width:520px;text-align:center;padding:24px">
<h2>${escapeHtml(title)}</h2>
<p>${ar ? 'العنوان' : 'Address'}: <bdi>${escapeHtml(url)}</bdi></p>
<p style="color:#6b7280">${escapeHtml(why)}</p>
<p style="color:#6b7280">${escapeHtml(hint)}</p>
${retry ? `<a href="${escapeHtml(retry)}" style="display:inline-block;padding:8px 20px;font-size:15px;border:1px solid #9ca3af;border-radius:6px;color:inherit;text-decoration:none">${ar ? 'إعادة المحاولة' : 'Try again'}</a>` : ''}
</div></body></html>`;
}

/**
 * Shown on a server PC while the laboratory server starts (D25) — the app
 * started it, or Windows is still starting it after the PC came up — until
 * it answers and the laboratory opens in its place.
 *
 * @param {{ ar: boolean }} options
 */
function startingPage({ ar }) {
  const title = ar ? 'جارٍ تشغيل سيرفر المعمل…' : 'Starting the laboratory server…';
  const hint = ar
    ? 'يفتح المعمل وحده حين يجهز السيرفر — عادة خلال دقيقة بعد تشغيل الكمبيوتر.'
    : 'The laboratory opens by itself when its server is ready — usually within a minute of the PC starting.';
  return `<!doctype html><html dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}"><title>Space Lab</title></head>
<body style="font-family:Segoe UI,Tahoma,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f6f7f9;color:#1f2937">
<div style="max-width:520px;text-align:center;padding:24px">
<h2>${escapeHtml(title)}</h2>
<p style="color:#6b7280">${escapeHtml(hint)}</p>
</div></body></html>`;
}

/**
 * Shown on the server PC while its laboratory server is updated (D29), in place
 * of the laboratory — whose server stops for a moment in the middle of it —
 * until the update ends and the laboratory opens again, on its new screens.
 *
 * @param {{ ar: boolean, from: string, to: string }} options
 */
function updatingServerPage({ ar, from, to }) {
  const title = ar ? 'جارٍ تحديث سيرفر المعمل…' : 'Updating the laboratory server…';
  const versions = ar ? `من الإصدار ${from} إلى ${to}` : `From version ${from} to ${to}`;
  const hint = ar
    ? 'يستغرق بضع دقائق: نسخة احتياطية أولًا، ثم يتوقف السيرفر دقيقة تقريبًا ويعود بالإصدار الجديد. إن لم يعمل الإصدار الجديد يعود السابق وحده. لا تُطفئ الكمبيوتر — يفتح المعمل وحده عند الانتهاء.'
    : 'This takes a few minutes: a backup first, then the server stops for about a minute and comes back on the new version. If the new version does not start, the previous one comes back by itself. Do not turn this PC off — the laboratory opens by itself when it is done.';
  return `<!doctype html><html dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}"><title>Space Lab</title>
<style>@keyframes s{to{transform:rotate(360deg)}}.s{width:28px;height:28px;margin:0 auto 12px;border:3px solid #d1d5db;border-top-color:#2563eb;border-radius:50%;animation:s 1s linear infinite}</style></head>
<body style="font-family:Segoe UI,Tahoma,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f6f7f9;color:#1f2937">
<div style="max-width:560px;text-align:center;padding:24px">
<div class="s"></div>
<h2>${escapeHtml(title)}</h2>
<p><bdi>${escapeHtml(versions)}</bdi></p>
<p style="color:#6b7280">${escapeHtml(hint)}</p>
</div></body></html>`;
}

/** @param {string} html */
const dataUrl = (html) => `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;

module.exports = { unreachablePage, startingPage, updatingServerPage, dataUrl, escapeHtml, POLICY };
