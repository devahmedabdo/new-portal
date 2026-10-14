import { LocalizedText, ObjectId } from '../../../core/models/lis.models';

/**
 * The price spreadsheet a laboratory edits — written here, and read back here.
 *
 * Everything in this file is PURE: a grid of cells in, a grid of cells or a set
 * of prices out. The workbook itself (exceljs, a Blob, a file input) is the
 * caller's business, which keeps the part that decides what a row MEANS
 * testable without a file system.
 *
 * ## Why the id is in the file
 *
 * A laboratory renames a test, and two tests can share a name across
 * categories; a code is unique but gets retyped. The id is the only thing that
 * survives every edit a spreadsheet invites, so it travels in its own column
 * and is what the import matches on. It is the last column for the same
 * reason — the ones people actually read come first.
 */

/** One row of `GET /price-lists/:id/template`. */
export interface PriceTemplateRow {
  testId: ObjectId;
  code: string;
  name: string;
  price: number;
  /** False when the price is the test's own, because this list does not price it. */
  onList: boolean;
  /** On the list but switched off: the price is kept and nothing is charged from it. */
  hidden?: boolean;
}

/** What one price row in an edited file says, once it has been understood. */
export interface ParsedPrice {
  testId: ObjectId;
  price: number;
}

/** What a whole file came to. */
export interface ParsedPriceFile {
  items: ParsedPrice[];
  /** Rows with an id but no usable price — left out rather than priced at zero. */
  blank: number;
  /** Rows that named no test at all: a heading, a note, an empty line. */
  ignored: number;
}

/** The column headings, in both languages, in the order they are written. */
export const PRICE_TEMPLATE_HEADERS: { ar: string; en: string }[] = [
  { ar: 'الكود', en: 'Code' },
  { ar: 'التحليل', en: 'Test' },
  { ar: 'السعر', en: 'Price' },
  { ar: 'على القائمة', en: 'On the list' },
  { ar: 'معرّف التحليل — لا تعدّله', en: 'Test id — do not edit' },
];

const PRICE_HEADERS = ['السعر', 'price', 'سعر'];

/** A Mongo id as a spreadsheet holds it: 24 hex characters and nothing else. */
const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** The header row, in the language the screen is in. */
export function priceTemplateHeaderRow(lang: 'ar' | 'en'): string[] {
  return PRICE_TEMPLATE_HEADERS.map((header) => header[lang]);
}

/**
 * The template's data rows.
 *
 * `onList` is written as a word rather than left out: a laboratory looking at
 * 900 rows needs to see which prices are its own and which are the catalogue's
 * suggestion it has never confirmed. It is a note, never read back — the import
 * takes a price at face value whatever the column says.
 */
export function priceTemplateBody(rows: PriceTemplateRow[], lang: 'ar' | 'en'): (string | number)[][] {
  const yes = lang === 'ar' ? 'نعم' : 'Yes';
  const no = lang === 'ar' ? 'لا' : 'No';
  // A third answer, not a second flag: a hidden row IS on the list — it keeps
  // the price it charged — but nothing is charged from it until it is shown
  // again, and somebody reading 900 rows has to be able to see which those are.
  const hidden = lang === 'ar' ? 'مخفي' : 'Hidden';
  return rows.map((row) => [
    row.code ?? '',
    row.name,
    row.price ?? 0,
    row.hidden ? hidden : row.onList ? yes : no,
    String(row.testId),
  ]);
}

/**
 * The prices out of an edited file.
 *
 * Neither the column order nor the header language is trusted, because the file
 * has been through Excel and a person: a column may have been moved, the file
 * may have been made in Arabic and edited in English, and rows may have been
 * sorted, deleted or added.
 *
 *  - the TEST is whichever cell in the row is a Mongo id. That is why the id is
 *    in the file at all;
 *  - the PRICE is the column the header names, and failing that the one column
 *    whose cells are all numbers. A file whose price column was renamed still
 *    imports;
 *  - a row with an id and no number is counted as BLANK rather than priced at
 *    zero. A blank cell is somebody not having decided, and importing it as
 *    free is the one mistake this file could make that nobody would notice.
 */
export function readPriceTemplate(grid: unknown[][]): ParsedPriceFile {
  const rows = grid.filter((row) => Array.isArray(row));
  const priceColumn = findPriceColumn(rows);

  const items: ParsedPrice[] = [];
  let blank = 0;
  let ignored = 0;

  for (const row of rows) {
    const idIndex = row.findIndex((cell) => OBJECT_ID.test(String(cell ?? '').trim()));
    if (idIndex < 0) {
      ignored++;
      continue;
    }

    const price = numberOf(priceColumn >= 0 ? row[priceColumn] : undefined);
    if (price === null) {
      blank++;
      continue;
    }

    items.push({ testId: String(row[idIndex]).trim(), price });
  }

  return { items, blank, ignored };
}

/** The column the prices are in: the one the header names, else the all-numeric one. */
function findPriceColumn(rows: unknown[][]): number {
  const header = rows.find((row) => row.some((cell) => isPriceHeader(cell)));
  if (header) return header.findIndex((cell) => isPriceHeader(cell));

  const dataRows = rows.filter((row) => row.some((cell) => OBJECT_ID.test(String(cell ?? '').trim())));
  const width = dataRows.reduce((widest, row) => Math.max(widest, row.length), 0);
  for (let column = 0; column < width; column++) {
    const cells = dataRows.map((row) => row[column]);
    const numbers = cells.filter((cell) => numberOf(cell) !== null).length;
    // Every cell that is filled in at all is a number — a price column with a
    // few blanks still qualifies, a column of codes does not.
    const filled = cells.filter((cell) => String(cell ?? '').trim() !== '').length;
    if (filled > 0 && numbers === filled) return column;
  }
  return -1;
}

function isPriceHeader(cell: unknown): boolean {
  const text = String(cell ?? '').trim().toLowerCase();
  return !!text && PRICE_HEADERS.some((header) => text === header || text.startsWith(header));
}

/**
 * A cell as a price, or null when it is not one.
 *
 * Excel hands back numbers, but a cell typed as text ("250", "١٢٠", "250.00 ")
 * is just as common in a file that has been mailed about, and Arabic-Indic
 * digits are what an Arabic keyboard produces. A negative price is not a price.
 */
function numberOf(cell: unknown): number | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number') return Number.isFinite(cell) && cell >= 0 ? cell : null;

  const text = String(cell)
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[,\s]/g, '');
  if (!text) return null;

  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}
