import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PriceTemplateRow } from './price-template';
import { PriceWorkbook } from './price-workbook';

/**
 * The file itself, written and read back.
 *
 * `price-template.spec.ts` covers what a ROW means; this covers the exceljs
 * bridge between that and an actual .xlsx — the header row, the 1-based
 * `row.values` with its hole at index 0, and the cell objects a formula or
 * styled text arrives in. A mistake in any of those makes a file that opens
 * perfectly well in Excel and imports as nothing.
 */

/**
 * exceljs is a big dynamic import, and the first test to touch it pays for
 * loading it — past the 5s default on a cold machine, which would fail a
 * perfectly good test the second run passes.
 */
const LOADING_EXCELJS = 30_000;

const CBC = '65b0f4a9c1e2d3b4a5f60718';
const GLU = '65b0f4a9c1e2d3b4a5f60719';

const rows: PriceTemplateRow[] = [
  { testId: CBC, code: 'CBC', name: 'صورة دم كاملة', price: 250, onList: true },
  { testId: GLU, code: 'GLU', name: 'Random Glucose', price: 60, onList: false },
];

let saved: Blob | null = null;
const realCreate = URL.createObjectURL;
const realRevoke = URL.revokeObjectURL;

beforeEach(() => {
  saved = null;
  // jsdom has no object URLs; this also hands us the file that was downloaded.
  URL.createObjectURL = ((blob: Blob) => {
    saved = blob;
    return 'blob:price-sheet';
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] as never[] });
});

afterEach(() => {
  URL.createObjectURL = realCreate;
  URL.revokeObjectURL = realRevoke;
});

/** The downloaded workbook, as a file the import would be handed. */
async function downloaded(lang: 'ar' | 'en' = 'ar'): Promise<File> {
  await TestBed.inject(PriceWorkbook).download(rows, lang, 'price-list');
  expect(saved).not.toBeNull();
  return new File([await saved!.arrayBuffer()], 'price-list.xlsx');
}

describe('the price spreadsheet', () => {
  it('writes a file the import reads back as the prices it was given', async () => {
    const parsed = await TestBed.inject(PriceWorkbook).read(await downloaded());

    expect(parsed.items).toEqual([
      { testId: CBC, price: 250 },
      { testId: GLU, price: 60 },
    ]);
    // The header row named no test, and nothing else was written: no totals
    // row, no title, no filter block — the things that make a report readable
    // and a round trip impossible.
    expect(parsed.ignored).toBe(1);
    expect(parsed.blank).toBe(0);
  }, LOADING_EXCELJS);

  it('carries the prices back changed, which is the whole point of the trip', async () => {
    const file = await downloaded('en');
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());

    // Retype the prices, as a laboratory would.
    const sheet = workbook.worksheets[0];
    sheet.getRow(2).getCell(3).value = 275;
    sheet.getRow(3).getCell(3).value = 65;
    const buffer = await workbook.xlsx.writeBuffer();

    const parsed = await TestBed.inject(PriceWorkbook).read(
      new File([buffer], 'edited.xlsx'),
    );
    expect(parsed.items).toEqual([
      { testId: CBC, price: 275 },
      { testId: GLU, price: 65 },
    ]);
  }, LOADING_EXCELJS);

  it('reads a row whose price cell holds a formula, by its result', async () => {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Prices');
    sheet.addRow(['Code', 'Test', 'Price', 'On the list', 'Test id — do not edit']);
    const row = sheet.addRow(['CBC', 'Complete Blood Count', null, 'Yes', CBC]);
    // What "= 250 * 1.1" leaves in the file: the formula and its last result.
    row.getCell(3).value = { formula: 'B2*1.1', result: 275 } as never;
    const buffer = await workbook.xlsx.writeBuffer();

    const parsed = await TestBed.inject(PriceWorkbook).read(new File([buffer], 'formula.xlsx'));
    expect(parsed.items).toEqual([{ testId: CBC, price: 275 }]);
  }, LOADING_EXCELJS);
});
