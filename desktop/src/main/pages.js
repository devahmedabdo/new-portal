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
 * @param {{ url: string, why: string, ar: boolean, reason?: 'unreachable' | 'redirected' }} options
 */
function unreachablePage({ url, why, ar, reason = 'unreachable' }) {
  // The parsed address, percent-encoded: no quote, bracket or space reaches the attribute.
  const retry = originOf(url) ? new URL(url).href : '';
  const title =
    reason === 'redirected'
      ? ar
        ? 'عنوان المعمل يحوّل إلى موقع آخر'
        : 'The lab address redirects to another site'
      : ar
        ? 'تعذّر فتح المعمل'
        : 'The lab could not be opened';
  const hint =
    reason === 'redirected'
      ? ar
        ? 'لم يُفتح الموقع الآخر. اكتب العنوان النهائي للمعمل في الإعدادات.'
        : 'The other site was not opened. Enter the lab’s final address in the settings.'
      : ar
        ? 'برنامج الربط ما زال يعمل ويحفظ نتائج الأجهزة حتى يعود الاتصال.'
        : 'The connector is still running and keeps analyser results until the connection is back.';
  return `<!doctype html><html dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}"><title>Space Lab</title></head>
<body style="font-family:Segoe UI,Tahoma,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f6f7f9;color:#1f2937">
<div style="max-width:520px;text-align:center;padding:24px">
<h2>${escapeHtml(title)}</h2>
<p>${ar ? 'العنوان' : 'Address'}: <bdi>${escapeHtml(url)}</bdi></p>
<p style="color:#6b7280">${escapeHtml(why)}</p>
<p style="color:#6b7280">${escapeHtml(hint)}</p>
${retry && reason === 'unreachable' ? `<a href="${escapeHtml(retry)}" style="display:inline-block;padding:8px 20px;font-size:15px;border:1px solid #9ca3af;border-radius:6px;color:inherit;text-decoration:none">${ar ? 'إعادة المحاولة' : 'Try again'}</a>` : ''}
</div></body></html>`;
}

/** @param {string} html */
const dataUrl = (html) => `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;

module.exports = { unreachablePage, dataUrl, escapeHtml, POLICY };
