/**
 * Spreadsheet exports.
 *
 * The previous app exported with SheetJS by flattening each patient object and
 * deleting `tests` — so the sheet's columns were whatever keys happened to be
 * on the object, in insertion order, with Arabic headers nowhere in sight.
 * These sheets are built from an explicit column list with translated headers,
 * a title row naming the convoy, and a totals row, so the file can be handed
 * to an accountant as it comes out.
 *
 * ExcelJS is imported dynamically: it is by far the heaviest dependency here
 * and nothing in the day-to-day flow of registering patients needs it.
 */
import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

import { Convoy, Visit } from '../data/models';
import { convoyTotals, testBreakdown, visitTotals } from '../data/money';
import { todayIso } from '../data/convoys.store';
import { saveFile } from '../utils/save-file';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HEADER_FILL = 'FF007AFF';
const TOTALS_FILL = 'FFE6F2FF';

type Cell = string | number;

@Injectable({ providedIn: 'root' })
export class ExcelService {
  private readonly transloco = inject(TranslocoService);

  /** One row per visit, with the money already worked out. */
  async exportVisits(visits: readonly Visit[], convoy: Convoy | null): Promise<void> {
    const t = (key: string): string => this.transloco.translate(key);

    const headers = [
      t('cv.visits.fields.code'),
      t('cv.register.name'),
      t('cv.register.age'),
      t('cv.register.phone'),
      t('cv.register.doctor'),
      t('cv.visits.fields.tests'),
      t('cv.register.totals.gross'),
      t('cv.register.totals.discount'),
      t('cv.register.totals.net'),
      t('cv.register.totals.paid'),
      t('cv.register.totals.due'),
      t('cv.visits.fields.payment'),
      t('cv.visits.fields.delivery'),
      t('cv.visits.fields.date'),
    ];

    const rows: Cell[][] = visits.map((visit) => {
      const totals = visitTotals(visit);
      return [
        visit.code,
        visit.name,
        visit.age,
        visit.phone,
        visit.doctor,
        visit.tests.map((test) => test.name).join(' + '),
        totals.gross,
        totals.discount,
        totals.net,
        totals.paid,
        totals.due,
        t(`cv.visits.payment.${totals.state}`),
        t(visit.delivered ? 'cv.visits.delivery.delivered' : 'cv.visits.delivery.pending'),
        new Date(visit.createdAt).toLocaleString(),
      ];
    });

    const totals = convoyTotals(visits);
    const totalsRow: Cell[] = [
      t('report.total'),
      '',
      '',
      '',
      '',
      totals.tests,
      totals.billed + totals.discounts,
      totals.discounts,
      totals.billed,
      totals.collected,
      totals.due,
      '',
      '',
      '',
    ];

    await this.write(
      `${t('cv.visits.title')} — ${convoy?.name ?? ''}`,
      [{ name: t('cv.visits.title'), headers, rows, totals: totalsRow }],
      `visits-${convoy?.date ?? todayIso()}`,
    );
  }

  /** The books: a summary sheet, the debtors, and the test mix. */
  async exportAccounts(visits: readonly Visit[], convoy: Convoy | null): Promise<void> {
    const t = (key: string): string => this.transloco.translate(key);
    const totals = convoyTotals(visits);

    const summary = {
      name: t('cv.accounts.summary'),
      headers: [t('common.status'), t('report.total')],
      rows: [
        [t('cv.home.visits'), totals.visits],
        [t('cv.home.billed'), totals.billed],
        [t('cv.home.collected'), totals.collected],
        [t('cv.home.due'), totals.due],
        [t('cv.home.discounts'), totals.discounts],
        [t('cv.home.team'), totals.team],
        [t('cv.home.lab'), totals.lab],
      ] as Cell[][],
      totals: null,
    };

    const debtors = visits
      .map((visit) => ({ visit, totals: visitTotals(visit) }))
      .filter((row) => row.totals.due > 0)
      .sort((a, b) => b.totals.due - a.totals.due);

    const debts = {
      name: t('cv.accounts.debts'),
      headers: [
        t('cv.visits.fields.code'),
        t('cv.register.name'),
        t('cv.register.phone'),
        t('cv.register.totals.net'),
        t('cv.register.totals.paid'),
        t('cv.register.totals.due'),
      ],
      rows: debtors.map(({ visit, totals: row }) => [
        visit.code,
        visit.name,
        visit.phone,
        row.net,
        row.paid,
        row.due,
      ]) as Cell[][],
      totals: [t('report.total'), '', '', '', '', totals.due] as Cell[],
    };

    const breakdown = testBreakdown(visits);
    const byTest = {
      name: t('cv.accounts.byTest'),
      headers: [
        t('cv.priceList.fields.code'),
        t('cv.receipt.test'),
        t('cv.accounts.count'),
        t('report.total'),
        t('cv.priceList.fields.team'),
      ],
      rows: breakdown.map((row) => [row.code, row.name, row.count, row.gross, row.team]) as Cell[][],
      totals: null,
    };

    await this.write(
      `${t('cv.accounts.title')} — ${convoy?.name ?? ''}`,
      [summary, debts, byTest],
      `accounts-${convoy?.date ?? todayIso()}`,
    );
  }

  private async write(
    title: string,
    sheets: { name: string; headers: string[]; rows: Cell[][]; totals: Cell[] | null }[],
    fileName: string,
  ): Promise<void> {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();

    for (const spec of sheets) {
      // Excel refuses sheet names over 31 characters, and a convoy name can
      // easily be longer than that on its own.
      const sheet = workbook.addWorksheet(spec.name.slice(0, 31));
      const width = Math.max(spec.headers.length, 1);

      const titleRow = sheet.addRow([title]);
      sheet.mergeCells(titleRow.number, 1, titleRow.number, width);
      titleRow.font = { bold: true, size: 14, color: { argb: HEADER_FILL } };
      sheet.addRow([]);

      const headerRow = sheet.addRow(spec.headers);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
      });

      for (const row of spec.rows) sheet.addRow(row);

      if (spec.totals) {
        const totalsRow = sheet.addRow(spec.totals);
        totalsRow.font = { bold: true };
        totalsRow.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTALS_FILL } };
        });
      }

      // Widths from the longest cell in each column, so nothing opens as ####.
      spec.headers.forEach((header, index) => {
        const longest = spec.rows.reduce(
          (max, row) => Math.max(max, String(row[index] ?? '').length),
          header.length,
        );
        sheet.getColumn(index + 1).width = Math.min(Math.max(longest + 2, 10), 48);
      });

      sheet.views = [{ rightToLeft: this.transloco.getActiveLang() === 'ar' }];
    }

    const buffer = await workbook.xlsx.writeBuffer();
    saveFile(new Blob([buffer], { type: MIME_XLSX }), `${fileName}.xlsx`);
  }
}
