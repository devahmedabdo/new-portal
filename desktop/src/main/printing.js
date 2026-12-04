// @ts-check
'use strict';

/**
 * Printing straight to a printer chosen on this PC (D31) — the job the lab page
 * laid out, sent with no print dialog.
 *
 * A browser cannot do this: it always asks. The desktop app's lab window can,
 * through `webContents.print({ silent, deviceName })`, so this PC keeps one
 * printer per KIND of job — the results report on A4 paper, the tube labels on
 * a label printer, the client's invoice on a receipt printer — in its own settings (`preferences.printers`), and the lab
 * app's `PRINT_DISPATCHER` (`@space/core-print`) hands each job here by kind.
 * A kind with no printer chosen ('') opens the dialog as before, and so does a
 * printer chosen that is no longer installed: the page is told why.
 *
 * Nothing here needs Electron, so it is tested on its own (test/printing.test.js).
 */

/** The jobs a printer can be chosen for. A new one is added here and in the lab page. */
const PRINT_KINDS = /** @type {const} */ (['report', 'labels', 'invoice']);

/** @typedef {typeof PRINT_KINDS[number]} PrintKind */
/** @typedef {Record<PrintKind, string>} Printers */

/** A printer name as Windows gives it is never this long; anything longer is not one. */
const MAX_NAME = 256;

/** @returns {Printers} No printer chosen for anything: every job asks, as in a browser. */
function noPrinters() {
  return { report: '', labels: '', invoice: '' };
}

/**
 * The printers a page asked to save, cleaned: the known kinds only, each a
 * printer's name or '' for "ask every time". Anything else is ''.
 *
 * @param {unknown} input
 * @returns {Printers}
 */
function cleanPrinters(input) {
  const source = input && typeof input === 'object' ? /** @type {Record<string, unknown>} */ (input) : {};
  const printers = noPrinters();
  for (const kind of PRINT_KINDS) {
    const value = source[kind];
    printers[kind] = typeof value === 'string' ? value.trim() : '';
  }
  return printers;
}

/**
 * What is wrong with saved printers, as `{ path, code }`; empty when sound.
 *
 * @param {unknown} printers
 * @returns {{ path: string, code: string }[]}
 */
function printerProblems(printers) {
  if (!printers || typeof printers !== 'object') return [{ path: 'preferences.printers', code: 'invalid' }];
  const source = /** @type {Record<string, unknown>} */ (printers);
  return PRINT_KINDS.flatMap((kind) => {
    const value = source[kind];
    // A control character never belongs in a printer's name, and would reach the spooler.
    const bad = typeof value !== 'string' || value.length > MAX_NAME || /[\u0000-\u001f]/.test(value);
    return bad ? [{ path: `preferences.printers.${kind}`, code: 'invalid' }] : [];
  });
}

/**
 * The printers Electron reports, as the lab page may see them: the name the
 * spooler knows (what is saved and printed to) and the name people know.
 *
 * @param {{ name: string, displayName?: string, description?: string }[]} list
 * @returns {{ name: string, displayName: string, description: string }[]}
 */
function describePrinters(list) {
  return (Array.isArray(list) ? list : [])
    .filter((printer) => printer && typeof printer.name === 'string' && printer.name)
    .map((printer) => ({ name: printer.name, displayName: printer.displayName || printer.name, description: printer.description || '' }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/** The named sizes Electron prints at, by the CSS name a job's `@page` uses. */
const NAMED_SIZES = { A3: 'A3', A4: 'A4', A5: 'A5', A6: 'A6', LETTER: 'Letter', LEGAL: 'Legal', TABLOID: 'Tabloid' };
const MICRONS = { mm: 1000, cm: 10000, in: 25400 };

/**
 * A job's paper as Electron takes it: a named size, or `{ width, height }` in
 * microns for an explicit one (`50mm 25mm`, a tube label). Unreadable → null,
 * and the printer's own paper is used.
 *
 * @param {unknown} size
 * @returns {string | { width: number, height: number } | null}
 */
function pageSize(size) {
  if (typeof size !== 'string') return null;
  const text = size.trim();
  const named = NAMED_SIZES[/** @type {keyof typeof NAMED_SIZES} */ (text.toUpperCase())];
  if (named) return named;
  const match = text.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|in)\s+(\d+(?:\.\d+)?)\s*(mm|cm|in)$/i);
  if (!match) return null;
  const width = Math.round(Number(match[1]) * MICRONS[/** @type {'mm'} */ (match[2].toLowerCase())]);
  const height = Math.round(Number(match[3]) * MICRONS[/** @type {'mm'} */ (match[4].toLowerCase())]);
  // Chromium refuses a page under 352 microns on a side.
  return width >= 352 && height >= 352 ? { width, height } : null;
}

/**
 * Electron's options to print a job on a printer with no dialog: its paper
 * and orientation as the job asked (the `@page` rule lays it out; the printer
 * must be fed the same size, or it prints on its default paper), and its
 * backgrounds — the report's coloured flags are backgrounds.
 *
 * @param {string} deviceName
 * @param {{ size?: unknown, orientation?: unknown } | undefined} page
 */
function printOptions(deviceName, page) {
  /** @type {{ silent: true, deviceName: string, printBackground: true, pageSize?: string | { width: number, height: number }, landscape?: true }} */
  const options = { silent: true, deviceName, printBackground: true };
  const size = pageSize(page?.size);
  if (size) options.pageSize = size;
  if (page?.orientation === 'landscape') options.landscape = true;
  return options;
}

/**
 * Where a job of this kind goes: the printer to send it to, or why it goes to
 * the dialog instead — `ask` (none chosen), `unknown-kind`, or `missing` (the
 * printer chosen is not installed on this PC any more).
 *
 * @param {Printers} printers this PC's choice
 * @param {unknown} kind
 * @param {{ name: string }[]} installed what Electron reports now
 * @returns {{ printer: string } | { reason: 'ask' | 'unknown-kind' | 'missing', printer?: string }}
 */
function route(printers, kind, installed) {
  if (typeof kind !== 'string' || !PRINT_KINDS.includes(/** @type {PrintKind} */ (kind))) return { reason: 'unknown-kind' };
  const printer = printers?.[/** @type {PrintKind} */ (kind)] ?? '';
  if (!printer) return { reason: 'ask' };
  if (!installed.some((p) => p.name === printer)) return { reason: 'missing', printer };
  return { printer };
}

module.exports = { PRINT_KINDS, noPrinters, cleanPrinters, printerProblems, describePrinters, pageSize, printOptions, route };
