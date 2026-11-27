import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';
import { ReportSheetMode } from './report-sheet';

/** The sheet's body area and its signature block, for the block above. */
function renderSheet(mode: ReportSheetMode, template?: PartialTemplate) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', sampleReport());
  fixture.componentRef.setInput('mode', mode);
  if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  return {
    sheet: host.firstElementChild as HTMLElement,
    body: host.querySelector('[data-report-part="body"]') as HTMLElement,
    signatures: host.querySelector('[data-report-signatures]') as HTMLElement | null,
  };
}

function render(mode: ReportSheetMode, paper = false, template?: PartialTemplate) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', sampleReport());
  fixture.componentRef.setInput('mode', mode);
  fixture.componentRef.setInput('paper', paper);
  if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  return {
    sheet: host.firstElementChild as HTMLElement,
    table: host.querySelector('table') as HTMLElement,
    bodyCell: host.querySelector('[data-report-part="body"]')!.closest('td') as HTMLElement,
  };
}

/**
 * The signatures and the stamp sit at the foot too — above the letterhead's
 * footer, and out of the results' way.
 *
 * They used to follow the last analysis, so on a short report they sat in the
 * middle of the page and their height came off the space the results had. The
 * fix is the SAME mechanism the footer uses and not `position: absolute`: the
 * body cell already takes the page's slack, so making it a column and giving
 * the block `mt-auto` drops it to the bottom of that cell. An absolutely
 * positioned block would print on the first page of a two-page report and would
 * be sliced out of the PDF capture, which paginates this very div.
 */
describe('where the signatures print', () => {
  it('gives them a row of their own under the results on a stretched sheet', () => {
    const { body, signatures, sheet } = renderSheet('print');

    expect(signatures).not.toBeNull();
    // OUT of the results cell, so the cell that takes the page's slack pushes
    // this row to the foot — and so the block adds only its own height.
    expect(body.contains(signatures)).toBe(false);

    // The SHEET's own table: every analysis renders a table of its own inside
    // the body, and those rows are not what this is about.
    const outer = sheet.querySelector('table') as HTMLTableElement;
    const rows = Array.from(outer.tBodies[0].rows);
    expect(rows).toHaveLength(2);
    expect(rows[0].contains(body)).toBe(true);
    expect(rows[1].contains(signatures)).toBe(true);
    // Above the letterhead's footer, which is the `tfoot` after both.
    expect(sheet.querySelector('tfoot')?.compareDocumentPosition(signatures!)).toBe(
      Node.DOCUMENT_POSITION_PRECEDING,
    );
  });

  it('adds no height of its own to the results cell', () => {
    // The bug this replaced: the block was pushed down inside a body stretched
    // to `height: 100%`, which overflowed an A4 CBC by a hair and printed a
    // second page carrying nothing but the signature.
    const { body } = renderSheet('print');
    expect(body.style.height).toBe('');
    expect(body.className).not.toContain('h-full');
  });

  it('keeps them inside the body for the PDF capture', () => {
    // `exportPagedPdf` paginates that div and reads nothing outside it, so on
    // this path the block travels in the flow after the last analysis.
    const { body, signatures } = renderSheet('pdf');

    expect(signatures).not.toBeNull();
    expect(body.contains(signatures)).toBe(true);
    const outer = body.closest('table') as HTMLTableElement;
    expect(Array.from(outer.tBodies[0].rows)).toHaveLength(1);
  });

  it('draws nothing at all when the template asks for neither', () => {
    const { signatures } = renderSheet('print', { body: { showSignatures: false, showStamp: false } });
    expect(signatures).toBeNull();
  });
});

/**
 * The footer sits at the FOOT of the page, not wherever the results end.
 *
 * A `tfoot` prints at the bottom of the table's fragment on each sheet: on a
 * full page that is the bottom of the page, on a half-empty one it is the
 * middle. So the sheet is stretched to a whole page and the results row takes
 * the slack, which puts the footer on the last line of the paper.
 *
 * Measured in Chrome before it was written this way: short report, footer 47mm
 * under the header; stretched, 256mm — the foot of the page.
 */
describe('where the footer prints', () => {
  it('stretches a printed sheet to the page, less the margins the printer takes', () => {
    // A4 is 297mm; the default template's margins are 10mm top and bottom.
    const { sheet, table, bodyCell } = render('print');

    expect(sheet.style.minHeight).toBe('277mm');
    expect(sheet.classList.contains('flex')).toBe(true);
    expect(table.style.height).toBe('100%');
    // The results row takes the slack, so the head and foot keep their own size.
    expect(bodyCell.style.height).toBe('100%');
    expect(bodyCell.classList.contains('align-top')).toBe(true);
  });

  it('measures the page the template asks for, not A4', () => {
    const { sheet } = render('print', false, {
      page: { size: 'A5', marginTop: 10, marginBottom: 20 },
    });

    // A5 is 210mm tall.
    expect(sheet.style.minHeight).toBe('180mm');
  });

  it('stretches the paper preview to the whole sheet, margins and all', () => {
    // There the margins are the sheet's own padding, so nothing comes off.
    const { sheet, table } = render('screen', true);

    expect(sheet.style.minHeight).toBe('297mm');
    expect(table.style.height).toBe('100%');
  });

  it('leaves the PDF export alone, which places the footer itself', () => {
    // `report-output` draws the footer at the foot of every page already;
    // stretching the capture would only add blank paper to the last one.
    const { sheet, table, bodyCell } = render('pdf');

    expect(sheet.style.minHeight).toBe('');
    expect(sheet.classList.contains('flex')).toBe(false);
    expect(table.style.height).toBe('');
    expect(bodyCell.style.height).toBe('');
  });

  it('leaves a screen report to its own height', () => {
    const { sheet } = render('screen');
    expect(sheet.style.minHeight).toBe('');
  });
});

/**
 * And on the LAST page of a long report.
 *
 * The stretch above holds for one page: a report longer than that is taller
 * than the page it is stretched to, so its repeated `tfoot` printed straight
 * under the last results, in the middle of the paper. Printing pins a copy to
 * the foot of every sheet (`position: fixed` under `@media print`), and the
 * `tfoot` copy turns invisible on paper so the results still stop above it.
 */
describe('the footer pinned to the foot of every printed page', () => {
  const pinned = (sheet: HTMLElement) => sheet.querySelector<HTMLElement>('[data-report-part="footer-pinned"]');
  const inTable = (sheet: HTMLElement) => sheet.querySelector<HTMLElement>('tfoot [data-report-part="footer"]');

  it('prints a pinned copy, and keeps the table one as invisible room', () => {
    const { sheet } = render('print');
    const copy = pinned(sheet);

    expect(copy).not.toBeNull();
    // Fixed only on paper: on a screen it would stick to the window's foot.
    expect(copy!.className.split(' ')).toEqual(
      expect.arrayContaining(['hidden', 'print:fixed', 'print:bottom-0', 'print:inset-x-0', 'print:block']),
    );
    expect(copy!.className).not.toMatch(/(^|\s)fixed(\s|$)/);
    // Outside the table, so it is not a row that breaks with the results.
    expect(copy!.closest('table')).toBeNull();
    // The same block as the one holding its room, so the two are one height.
    expect(copy!.querySelector('lab-letterhead-block')).not.toBeNull();
    expect(inTable(sheet)!.classList.contains('print:invisible')).toBe(true);
  });

  it('pins nothing where the footer prints once, after the results', () => {
    const { sheet } = render('print', false, { print: { repeatHeader: false } });

    expect(pinned(sheet)).toBeNull();
    expect(inTable(sheet)!.classList.contains('print:invisible')).toBe(false);
  });

  it('pins nothing on letterhead paper, where no footer is drawn', () => {
    const { sheet } = render('print', false, { print: { hideFooter: true, reserveFooterSpace: true } });

    expect(pinned(sheet)).toBeNull();
    expect(sheet.querySelector('[data-report-part="footer-space"]')).not.toBeNull();
  });

  it('leaves the PDF export and the screen alone', () => {
    for (const [mode, paper] of [['pdf', false], ['screen', false], ['screen', true]] as const) {
      const { sheet } = render(mode, paper);
      expect(pinned(sheet)).toBeNull();
      // The PDF capture reads `footer` and draws it on each page; it must stay visible.
      expect(inTable(sheet)!.classList.contains('print:invisible')).toBe(false);
    }
  });
});
