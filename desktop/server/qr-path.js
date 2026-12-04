// @ts-check
'use strict';

const path = require('node:path');

/**
 * A QR code as one SVG path — the lab API's own way of drawing one (the
 * patient's link on the report: backend `apps/lab/src/modules/patient-access/
 * patient-qr.ts`, which this MIRRORS: change both). Rows of dark modules as
 * rectangles, `QUIET` modules of white margin counted in `size`, drawn in
 * `viewBox="0 0 size size"`.
 *
 * The encoder is the API's `qrcode` package, which every server bundle
 * carries in `api\node_modules` (and the load guard knows): nothing new ships
 * for it. Where it cannot be loaded (a repository without the API's modules)
 * there is no QR, and the code is shown alone, as before.
 */

const QUIET = 2;

/**
 * @param {string} text
 * @param {{ create: (text: string, options: object) => { modules: { size: number, get: (row: number, col: number) => boolean | number } } }} QRCode
 * @returns {{ size: number, path: string }}
 */
function qrPath(text, QRCode) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  let d = '';
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (!modules.get(y, x)) {
        x++;
        continue;
      }
      const start = x;
      while (x < n && modules.get(y, x)) x++;
      d += `M${start + QUIET} ${y + QUIET}h${x - start}v1h-${x - start}z`;
    }
  }
  return { size: n + QUIET * 2, path: d };
}

/**
 * The QR for `text` with the server's own encoder, or null when it has none.
 * @param {string} serverRoot  the lab API's folder in the bundle (server.json `serverRoot`)
 * @param {string} text
 */
function serverQr(serverRoot, text) {
  try {
    return qrPath(text, require(path.join(serverRoot, 'node_modules', 'qrcode')));
  } catch {
    return null;
  }
}

module.exports = { qrPath, serverQr };
