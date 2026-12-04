// @ts-check
'use strict';

/**
 * The window that shows a Space Link code (D38): its QR, the address and the
 * code, for the person at the server PC to scan with a phone or read out.
 *
 * Its own small window, not the lab page: a link code is a secret the page
 * never holds (D21), and a message box cannot draw a QR large enough to scan.
 * The page is built here — no script, nothing it may load (CSP `default-src
 * 'none'`), the QR a path the server drew with the API's own encoder
 * (server/qr-path.js) — and shown from a `data:` URL in a window with no
 * bridge, no navigation and no popups (main.js `showLinkCode`).
 *
 * Nothing here needs Electron, so it is tested on its own (test/space-link.test.js).
 */

const escapeHtml = (/** @type {string} */ text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/**
 * @param {{ language: 'ar' | 'en', address: string, code: string, qr: { size: number, path: string } | null }} input
 */
function linkCodePage({ language, address, code, qr }) {
  const ar = language !== 'en';
  const text = ar
    ? {
        title: 'ربط جهاز بالمعمل',
        scan: 'امسح الكود بكاميرا الموبايل: تفتح صفحة الربط والرمز مكتوب فيها، فاضغط «اربط هذا الجهاز».',
        orType: 'أو افتح هذا العنوان على الجهاز واكتب الرمز:',
        valid: 'صالح عشر دقائق، لجهاز واحد مرة واحدة. بعد الربط يسجّل صاحب الجهاز الدخول بحسابه كالمعتاد.',
      }
    : {
        title: 'Link a device to the laboratory',
        scan: 'Scan the code with the phone’s camera: the link page opens with the code filled in — press “Link this device”.',
        orType: 'Or open this address on the device and type the code:',
        valid: 'Good for ten minutes, for one device, once. Once linked, its owner signs in with their own account as usual.',
      };
  const svg = qr
    ? `<svg class="qr" viewBox="0 0 ${Number(qr.size)} ${Number(qr.size)}" role="img" aria-label="QR" shape-rendering="crispEdges">` +
      `<rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="${escapeHtml(qr.path)}"/></svg>`
    : '';
  return `<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Space Lab</title>
<style>
*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111827;font-family:"Segoe UI",Tahoma,sans-serif}
main{padding:20px 24px;display:grid;gap:12px;justify-items:center;text-align:center}
h1{font-size:18px;margin:0}p{margin:0;color:#4b5563;line-height:1.6;font-size:13px}
.qr{width:240px;height:240px;border:1px solid #e5e7eb;border-radius:8px}
.address{direction:ltr;font-family:Consolas,monospace;font-size:13px;background:#f3f4f6;border-radius:6px;padding:6px 10px;user-select:all}
.code{direction:ltr;font-family:Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:.08em;user-select:all}
</style></head><body><main>
<h1>${text.title}</h1>
${svg ? `${svg}<p>${text.scan}</p>` : ''}
<p>${text.orType}</p>
<div class="address">${escapeHtml(address)}</div>
<div class="code">${escapeHtml(code)}</div>
<p>${text.valid}</p>
</main></body></html>`;
}

module.exports = { linkCodePage };
