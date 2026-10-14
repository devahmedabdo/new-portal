import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';

import { PriceTemplateRow, priceTemplateBody, priceTemplateHeaderRow, readPriceTemplate, ParsedPriceFile } from './price-template';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * The price spreadsheet's file half: a workbook written, a workbook read.
 *
 * Deliberately thin, and deliberately not the shared `ExportRenderer`. That one
 * writes a REPORT — a title row, the applied filters, and a totals row at the
 * end — and every one of those would come back as a row this file could not
 * understand, the totals row worst of all: a number in the price column with no
 * test beside it. A file that is going to be read again is a plain grid: one
 * header row, one row per test, nothing else.
 *
 * What a row MEANS lives in `price-template.ts`, which is pure and tested. This
 * class is only exceljs and a download link.
 */
@Injectable({ providedIn: 'root' })
export class PriceWorkbook {
  private readonly document = inject(DOCUMENT);

  /** Writes the template and hands it to the browser to save. */
  async download(rows: PriceTemplateRow[], lang: 'ar' | 'en', fileName: string): Promise<void> {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(lang === 'ar' ? 'الأسعار' : 'Prices');

    const headers = priceTemplateHeaderRow(lang);
    const headerRow = sheet.addRow(headers);
    headerRow.font = { bold: true };

    for (const row of priceTemplateBody(rows, lang)) sheet.addRow(row);

    // Widths by eye: a name needs room, an id is fixed, a price is short.
    sheet.columns = [{ width: 14 }, { width: 42 }, { width: 12 }, { width: 14 }, { width: 28 }];
    // The price column is the one being edited, so it is the one that is open:
    // the sheet is protected with only those cells unlocked, which stops an id
    // being overtyped by a stray paste. Excel asks for no password to edit
    // them, because none is set.
    sheet.getColumn(3).eachCell((cell) => (cell.protection = { locked: false }));
    await sheet.protect('', { selectLockedCells: true, selectUnlockedCells: true });

    const buffer = await workbook.xlsx.writeBuffer();
    this.save(new Blob([buffer], { type: MIME_XLSX }), `${fileName}.xlsx`);
  }

  /** Reads an edited file back — every sheet in it, since people duplicate tabs. */
  async read(file: File): Promise<ParsedPriceFile> {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());

    const grid: unknown[][] = [];
    workbook.eachSheet((sheet) => {
      sheet.eachRow((row) => {
        // `values` is 1-based with a hole at 0; the cell object of a formula or
        // a hyperlink carries its `result`/`text` rather than being one.
        const values = (row.values as unknown[]).slice(1);
        grid.push(values.map((cell) => plainCell(cell)));
      });
    });

    return readPriceTemplate(grid);
  }

  private save(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = this.document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    this.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

/** A cell as a plain value, whatever exceljs wrapped it in. */
function plainCell(cell: unknown): unknown {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'object') {
    const rich = cell as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (rich.result !== undefined) return rich.result;
    if (rich.richText) return rich.richText.map((part) => part.text).join('');
    if (rich.text !== undefined) return rich.text;
    return '';
  }
  return cell;
}
