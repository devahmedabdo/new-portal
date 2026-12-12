import { describe, expect, it } from 'vitest';

import { ReportNoRoomError, ReportSheetMeasure, planReportPages, printedPageEnd } from './report-page-plan';

/**
 * The paged preview's pages. Four pixels to the millimetre, so the numbers read:
 * an A4 inside 10 mm margins is 277 mm = 1108 px tall; the head is 200 px
 * (50 mm) and the footer 80 px (20 mm), which leaves 828 px of results.
 */
const rows = (to: number, every: number) => Array.from({ length: Math.floor(to / every) }, (_, i) => (i + 1) * every);

function sheet(overrides: Partial<ReportSheetMeasure> = {}): ReportSheetMeasure {
  return {
    mmPerPx: 0.25,
    room: 277,
    head: 200,
    foot: 80,
    height: 1500,
    rowBreaks: rows(1500, 30),
    testBreaks: rows(1500, 300),
    forced: [],
    tables: [{ top: 0, headBottom: 40, bottom: 1500 }],
    signatures: null,
    repeat: true,
    ...overrides,
  };
}

describe('the pages of a report, as the PDF cuts them', () => {
  it('cuts at the last row that fits, with the header and footer on every page', () => {
    const pages = planReportPages(sheet(), 'pdf');

    expect(pages.map(({ start, end }) => [start, end])).toEqual([
      [0, 810],
      [810, 1500],
    ]);
    expect(pages.every((page) => page.header && page.footer && page.footerAtFoot)).toBe(true);
    // The PDF repeats no table head, and signs where the results end.
    expect(pages.every((page) => page.tableHead === null && page.signatures === null)).toBe(true);
  });

  it('starts a page where an analysis takes a page of its own', () => {
    const pages = planReportPages(sheet({ height: 600, forced: [300] }), 'pdf');
    expect(pages.map(({ start, end }) => [start, end])).toEqual([
      [0, 300],
      [300, 600],
    ]);
  });
});

describe('the pages of a report, as the printer cuts them', () => {
  it('moves an analysis that does not fit whole to the next page, and repeats its table head there', () => {
    const pages = planReportPages(sheet(), 'print');

    // 828 px of room: the analyses end at 300, 600, 900 — the third does not fit.
    expect(pages.map(({ start, end }) => [start, end])).toEqual([
      [0, 600],
      [600, 1200],
      [1200, 1500],
    ]);
    expect(pages[0].tableHead).toBeNull();
    // The table runs on: its 40 px head is drawn again, and takes its room.
    expect(pages[1].tableHead).toEqual({ top: 0, height: 40 });
    expect(pages[2].tableHead).toEqual({ top: 0, height: 40 });
  });

  it('cuts inside an analysis only when it is taller than a page', () => {
    const pages = planReportPages(sheet({ testBreaks: [1500] }), 'print');
    expect(pages[0].end).toBe(810);
  });

  it('puts the signatures at the foot of a one-page printout, over the footer', () => {
    const [page, ...more] = planReportPages(
      sheet({ height: 500, rowBreaks: rows(500, 30), testBreaks: [300, 400], signatures: { top: 420, bottom: 524 } }),
      'print',
    );

    expect(more).toEqual([]);
    expect(page.end).toBe(420);
    expect(page.signatures).toEqual({ top: 420, height: 104 });
  });

  it('leaves the signatures after the results in the PDF, and on a printout of pages', () => {
    const signatures = { top: 1420, bottom: 1524 };
    expect(planReportPages(sheet({ signatures }), 'pdf').every((page) => page.signatures === null)).toBe(true);
    const printed = planReportPages(sheet({ signatures }), 'print');
    expect(printed.at(-1)!.end).toBe(1500);
    expect(printed.every((page) => page.signatures === null)).toBe(true);
  });

  it('prints a once-only footer after the results of a long report, and the header on the first page only', () => {
    const pages = planReportPages(sheet({ repeat: false }), 'print');

    expect(pages.map((page) => page.header)).toEqual(pages.map((_, index) => index === 0));
    expect(pages.at(-1)!.footer).toBe(true);
    expect(pages.slice(0, -1).some((page) => page.footer)).toBe(false);
    expect(pages.every((page) => !page.footerAtFoot)).toBe(true);
  });

  it('keeps a one-page printout’s once-only footer at the foot, where the stretched sheet puts it', () => {
    const pages = planReportPages(sheet({ repeat: false, height: 500, testBreaks: [300, 500] }), 'print');
    expect(pages).toHaveLength(1);
    expect(pages[0].footer && pages[0].footerAtFoot).toBe(true);
  });

  it('ends at a forced break before anything else', () => {
    expect(printedPageEnd(0, 828, 1500, [300, 600], rows(1500, 30), [450])).toBe(450);
  });
});

describe('any report', () => {
  it('refuses a page the header and footer leave no room on, as the export does', () => {
    expect(() => planReportPages(sheet({ head: 1000 }), 'pdf')).toThrow(ReportNoRoomError);
    expect(() => planReportPages(sheet({ head: 1000 }), 'print')).toThrow(ReportNoRoomError);
  });

  it('draws one page for a report with nothing in its body', () => {
    expect(planReportPages(sheet({ height: 0 }), 'pdf')).toEqual([
      { start: 0, end: 0, header: true, footer: true, footerAtFoot: true, tableHead: null, signatures: null },
    ]);
  });
});
