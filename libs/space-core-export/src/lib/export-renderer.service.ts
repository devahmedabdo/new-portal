import { DOCUMENT } from '@angular/common';
import {
  ApplicationRef,
  EnvironmentInjector,
  Injectable,
  createComponent,
  inject,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

import { LangService } from '@space-core-translate';
import { PrintService } from '@space-core-print';
import { ExportEnvelope, ExportFormat } from './export-envelope';
import { ExportPrintTemplate } from './export-print-template';

/**
 * Per-render overrides. `summable` forces which columns the totals row sums —
 * by header index OR by (localized) header text; omit it to auto-detect
 * (every numeric column). `fileName` overrides the downloaded file's base name.
 */
export interface ExportRenderOptions {
  summable?: (number | string)[];
  fileName?: string;
}

const MIME_XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const BRAND = 'FF1F6FEB';
const HEADER_FILL = 'FF1F6FEB';
const TOTALS_FILL = 'FFEEF4FF';

/**
 * Turns a parsed {@link ExportEnvelope} into a downloadable file (CSV/Excel)
 * or a browser print job (PDF/Print). Always appends a TOTALS row that sums
 * the summable columns; the first totals cell carries the localized "Total"
 * label and non-summed cells stay blank.
 *
 * The active language (LangService) selects ar/en of the report name and
 * headers — what the user sees on screen is what they export.
 *
 * The report header's org name/logo come from {@link EXPORT_BRANDING}
 * (see `export-branding.ts`) — this service and `ExportPrintTemplate` never
 * touch tenant/auth services directly, so it works unchanged in apps that
 * have no tenant concept at all.
 */
@Injectable({ providedIn: 'root' })
export class ExportRenderer {
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);
  private readonly print = inject(PrintService);
  private readonly appRef = inject(ApplicationRef);
  private readonly envInjector = inject(EnvironmentInjector);
  private readonly document = inject(DOCUMENT);

  /**
   * Resolves only when the output is ready — synchronous for CSV/Print, but
   * awaited for the heavy paths (Excel builds a workbook; PDF rasterizes the
   * report), so callers can keep an "exporting…" state until generation ends.
   */
  async render(
    envelope: ExportEnvelope,
    format: ExportFormat,
    opts: ExportRenderOptions = {},
  ): Promise<void> {
    const active = this.lang.lang();
    const headers = envelope.headers.map((h) => (active === 'ar' ? h.ar : h.en));
    const name = active === 'ar' ? envelope.name.ar : envelope.name.en;
    const rows = envelope.rows;
    const summable = this.resolveSummable(headers, rows, opts.summable);
    const totals = this.buildTotals(headers, rows, summable);
    const fileName = opts.fileName || name || 'report';

    switch (format) {
      case 'csv':
        this.renderCsv(name, envelope, headers, rows, totals, fileName);
        break;
      case 'xlsx':
        await this.renderXlsx(name, envelope, headers, rows, totals, fileName);
        break;
      case 'print':
        this.renderPrint(envelope, totals, name);
        break;
      case 'pdf':
        await this.renderPdf(envelope, totals, fileName);
        break;
    }
  }

  // ----- totals ------------------------------------------------------------

  /**
   * The set of summable column indices. `override` wins: numbers are taken
   * as indices, strings matched against header text. Otherwise auto-detect —
   * a column is summable when EVERY data cell parses as a finite number.
   */
  private resolveSummable(
    headers: string[],
    rows: (string | number)[][],
    override?: (number | string)[],
  ): Set<number> {
    if (override?.length) {
      const indices = new Set<number>();
      for (const ref of override) {
        if (typeof ref === 'number') {
          if (ref >= 0 && ref < headers.length) indices.add(ref);
        } else {
          const i = headers.findIndex((h) => h === ref);
          if (i >= 0) indices.add(i);
        }
      }
      return indices;
    }

    const indices = new Set<number>();
    for (let col = 0; col < headers.length; col++) {
      if (rows.length > 0 && rows.every((row) => isFiniteNumber(row[col]))) indices.add(col);
    }
    return indices;
  }

  /** A row parallel to `headers`: sums in summable columns, blanks elsewhere,
   *  the localized "Total" label in the first cell. */
  private buildTotals(
    headers: string[],
    rows: (string | number)[][],
    summable: Set<number>,
  ): (string | number)[] | null {
    if (summable.size === 0) return null;
    const totals: (string | number)[] = headers.map(() => '');
    for (const col of summable) {
      totals[col] = rows.reduce((sum, row) => sum + toNumber(row[col]), 0);
    }
    totals[0] = summable.has(0) ? totals[0] : this.transloco.translate('report.total');
    return totals;
  }

  // ----- CSV ---------------------------------------------------------------

  private renderCsv(
    name: string,
    envelope: ExportEnvelope,
    headers: string[],
    rows: (string | number)[][],
    totals: (string | number)[] | null,
    fileName: string,
  ): void {
    const lines: string[] = [csvRow([name])];
    const caption = this.filterCaption(envelope);
    if (caption) lines.push(csvRow([caption]));
    lines.push(csvRow(headers));
    for (const row of rows) lines.push(csvRow(row));
    if (totals) lines.push(csvRow(totals));

    // BOM so Excel reads UTF-8 (Arabic) correctly.
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    this.download(blob, `${fileName}.csv`);
  }

  // ----- Excel -------------------------------------------------------------

  private async renderXlsx(
    name: string,
    envelope: ExportEnvelope,
    headers: string[],
    rows: (string | number)[][],
    totals: (string | number)[] | null,
    fileName: string,
  ): Promise<void> {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(truncateSheetName(name));
    const colCount = Math.max(headers.length, 1);

    // Brand-colored bold title row, merged across the table width.
    const titleRow = sheet.addRow([name]);
    sheet.mergeCells(titleRow.number, 1, titleRow.number, colCount);
    titleRow.font = { bold: true, size: 14, color: { argb: BRAND } };

    // Applied filters as a small label/value block (caption + one row each),
    // mirroring the chips in the PDF/print template.
    const filterPairs = this.filterPairs(envelope);
    if (filterPairs.length) {
      const capRow = sheet.addRow([this.transloco.translate('table.filters')]);
      sheet.mergeCells(capRow.number, 1, capRow.number, colCount);
      capRow.font = { bold: true, size: 10, color: { argb: 'FF6B7280' } };

      for (const { label, value } of filterPairs) {
        const row = sheet.addRow(label ? [label, value] : [value]);
        if (label) {
          row.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF6B7280' } };
          const valueCell = row.getCell(2);
          valueCell.font = { bold: true, size: 10, color: { argb: BRAND } };
          valueCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTALS_FILL } };
          if (colCount > 2) sheet.mergeCells(row.number, 2, row.number, colCount);
        } else {
          sheet.mergeCells(row.number, 1, row.number, colCount);
          row.getCell(1).font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
        }
      }
      sheet.addRow([]); // spacer before the data header
    }

    // Bold header row with brand fill.
    const headerRow = sheet.addRow(headers);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    });

    for (const row of rows) sheet.addRow(row);

    if (totals) {
      const totalsRow = sheet.addRow(totals);
      totalsRow.font = { bold: true };
      totalsRow.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTALS_FILL } };
      });
    }

    autofitColumns(sheet, headers, rows);

    const buffer = await workbook.xlsx.writeBuffer();
    this.download(new Blob([buffer], { type: MIME_XLSX }), `${fileName}.xlsx`);
  }

  // ----- PDF / Print -------------------------------------------------------

  private renderPrint(
    envelope: ExportEnvelope,
    totals: (string | number)[] | null,
    title: string,
  ): void {
    // The app's print pipeline owns the whole lifecycle: it mounts the
    // template into the print host, flushes change detection so the table is
    // actually rendered (the previous manual clone printed a blank page), runs
    // the dialog, then destroys the view once printing settles.
    this.print.printComponent(ExportPrintTemplate, {
      inputs: { envelope, totals },
      title,
    });
  }

  /**
   * Real downloadable PDF: render the branded report template off-screen,
   * snapshot it with html2canvas-pro (which, unlike classic html2canvas,
   * handles the app's oklch design tokens) and lay the image across A4 pages
   * via jsPDF. Image-based so Arabic/RTL render exactly as on screen. Both
   * libraries are lazy-loaded — they stay out of the main bundle.
   */
  private async renderPdf(
    envelope: ExportEnvelope,
    totals: (string | number)[] | null,
    fileName: string,
  ): Promise<void> {
    const ref = createComponent(ExportPrintTemplate, {
      environmentInjector: this.envInjector,
    });
    ref.setInput('envelope', envelope);
    ref.setInput('totals', totals);

    // Off-screen at a fixed A4-ish width so the capture has a real layout.
    // An explicit hex `color` here breaks any inherited oklch token chain
    // before it can reach the captured subtree.
    const holder = this.document.createElement('div');
    holder.style.cssText =
      'position:fixed;top:0;left:-99999px;width:794px;background:#ffffff;color:#1a1a1a;';
    holder.appendChild(ref.location.nativeElement);
    this.document.body.appendChild(holder);
    this.appRef.attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();

    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf'),
      ]);

      const canvas = await html2canvas(ref.location.nativeElement as HTMLElement, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true, // allow the tenant logo (remote URL) into the snapshot
      });

      const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgW = pageW;
      const imgH = (canvas.height * imgW) / canvas.width;
      const imgData = canvas.toDataURL('image/png');

      // One image, shifted up a page-height each time, paints successive slices.
      let heightLeft = imgH;
      let position = 0;
      pdf.addImage(imgData, 'PNG', 0, position, imgW, imgH);
      heightLeft -= pageH;
      while (heightLeft > 0) {
        position -= pageH;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, imgW, imgH);
        heightLeft -= pageH;
      }

      pdf.save(`${fileName}.pdf`);
    } finally {
      this.appRef.detachView(ref.hostView);
      ref.destroy();
      holder.remove();
    }
  }

  // ----- helpers -----------------------------------------------------------

  /** "label: value  •  …" — the single-line caption used by CSV. */
  private filterCaption(envelope: ExportEnvelope): string {
    return this.filterPairs(envelope)
      .map(({ label, value }) => (label ? `${label}: ${value}` : value))
      .join('  •  ');
  }

  /** Applied filters as label/value pairs (empty label = a bare caption). */
  private filterPairs(envelope: ExportEnvelope): { label: string; value: string }[] {
    const filters = envelope.filters;
    if (!filters) return [];
    return Object.entries(filters)
      .map(([label, value]) => ({ label, value: String(value).trim() }))
      .filter((entry) => entry.value);
  }

  /** Trigger a browser download of `blob` as `fileName`. */
  download(blob: Blob, fileName: string): void {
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

// ----- module helpers ------------------------------------------------------

function isFiniteNumber(value: string | number | undefined): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (typeof value === 'number') return Number.isFinite(value);
  return Number.isFinite(Number(String(value).replace(/,/g, '')));
}

function toNumber(value: string | number | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const parsed = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** RFC 4180 CSV: quote a field that contains a quote, comma or newline. */
function csvRow(cells: readonly (string | number)[]): string {
  return cells.map(csvCell).join(',');
}

function csvCell(value: string | number): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Excel sheet names cap at 31 chars and forbid a handful of symbols. */
function truncateSheetName(name: string): string {
  const safe = (name || 'Report').replace(/[\\/?*[\]:]/g, ' ').trim();
  return safe.slice(0, 31) || 'Report';
}

/** Rough autofit: each column as wide as its longest cell (capped). */
function autofitColumns(
  sheet: { columns: { width?: number }[] },
  headers: string[],
  rows: (string | number)[][],
): void {
  const columns = sheet.columns ?? [];
  for (let i = 0; i < headers.length; i++) {
    let max = String(headers[i] ?? '').length;
    for (const row of rows) max = Math.max(max, String(row[i] ?? '').length);
    const column = columns[i];
    if (column) column.width = Math.min(60, Math.max(10, max + 2));
  }
}