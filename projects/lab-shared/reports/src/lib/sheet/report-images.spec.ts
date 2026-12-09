import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, ReportTest, VisitReport, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * A picture attached to a result — urine sediment, an analyser's histogram.
 *
 * The API embeds it as a `data:` URL rather than a link, because a printed page
 * and a PDF export carry no Authorization header and a laboratory's
 * photographs are not served without one.
 */
const PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function test(images?: { src: string; caption?: string }[], over: Partial<ReportTest> = {}): ReportTest {
  return {
    name: 'Urine Analysis',
    category: 'Urinalysis',
    sampleType: 'urine',
    isAmended: false,
    template: null,
    comment: 'Sediment reviewed.',
    images,
    parameters: [
      { name: 'Colour', value: 'Yellow', unit: '', flag: 'normal' },
      { name: 'pH', value: '6.0', unit: '', flag: 'normal' },
    ],
    ...over,
  } as ReportTest;
}

function render(tests: ReportTest[], template?: PartialTemplate): HTMLElement {
  const report: VisitReport = { ...sampleReport(), tests };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

/** The pictures cell — one per analysis that has any. */
const cells = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLElement>('[data-report-images]'));
const cell = (host: HTMLElement) => cells(host)[0];
/** The pictures inside it, in the order they print. */
const figures = (host: HTMLElement) => Array.from(cell(host).querySelectorAll('[data-report-image]'));
/** The column header row of the first results table. */
const headers = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('[data-report-columns] th')).map((th) => th.textContent!.trim());

/**
 * Pictures print as the LAST COLUMN of the analysis's table, one under the
 * other — not as a row beneath it.
 *
 * A photograph belongs beside the readings it was taken of: a sediment picture
 * against the microscopy rows it explains, a histogram against the count. Under
 * the table it read as an afterthought and pushed the rest of the report down a
 * page.
 */
describe('a picture attached to a result', () => {
  it('prints in a column at the end of the table, not in a row under it', () => {
    const host = render([test([{ src: PIXEL, caption: 'Pus cells, ×400' }])]);

    expect(cells(host)).toHaveLength(1);
    expect(cell(host).tagName).toBe('TD');
    // Last in its row: the column is the table's last.
    expect(cell(host).nextElementSibling).toBeNull();
    expect(headers(host).at(-1)).toBe('Images');
    expect(cell(host).querySelector('img')!.getAttribute('src')).toBe(PIXEL);
    expect(cell(host).textContent).toContain('Pus cells, ×400');
  });

  it('stacks several under one another, in the order given', () => {
    const host = render([
      test([
        { src: PIXEL, caption: 'Field 1' },
        { src: PIXEL, caption: 'Field 2' },
      ]),
    ]);

    // One cell, both pictures inside it — a column of values, not two columns.
    expect(cells(host)).toHaveLength(1);
    expect(figures(host).map((figure) => figure.textContent!.trim())).toEqual(['Field 1', 'Field 2']);
  });

  it('prints one with no caption at all', () => {
    const host = render([test([{ src: PIXEL }])]);

    expect(figures(host)).toHaveLength(1);
    expect(cell(host).textContent!.trim()).toBe('');
  });

  it('spans the analysis’s rows, and the rows under it stop short of the column', () => {
    const host = render([test([{ src: PIXEL }])]);
    const colspan = (selector: string) =>
      host.querySelector(`${selector} td`)!.getAttribute('colspan');

    // Clamped to the row group, so it runs to the end of this analysis.
    expect(Number(cell(host).getAttribute('rowspan'))).toBeGreaterThan(1);
    // Test, result, unit, range, flag = 5, and the pictures column is the sixth.
    expect(headers(host)).toHaveLength(6);
    expect(colspan('[data-report-test-name]')).toBe('5');
    expect(colspan('[data-report-comment]')).toBe('5');
  });

  it('opens on the analysis’s name row, or on its first reading where there is none', () => {
    const named = render([test([{ src: PIXEL }])]);
    expect(cell(named).closest('tr')!.matches('[data-report-test-name]')).toBe(true);

    // A table headed by the analysis prints no name row of its own.
    const headed = render([test([{ src: PIXEL }])], { body: { tableHeading: 'test' } });
    expect(headed.querySelector('[data-report-test-name]')).toBeNull();
    expect(cell(headed).closest('tr')!.matches('[data-report-value]')).toBe(true);
  });

  it('opens the column for a table where only one analysis has pictures', () => {
    // The column belongs to the TABLE, so every analysis in it holds a cell —
    // empty for the ones with no picture, which is what keeps the line under a
    // row running the whole width.
    const host = render([test(), test([{ src: PIXEL }], { name: 'Urine Culture' })]);

    expect(headers(host).at(-1)).toBe('Images');
    expect(cells(host)).toHaveLength(2);
    expect(cells(host)[0].textContent!.trim()).toBe('');
    expect(cells(host)[0].querySelector('img')).toBeNull();
    expect(cells(host)[1].querySelector('img')).not.toBeNull();
    expect(cells(host)[1].closest('tbody')!.textContent).toContain('Urine Culture');
  });

  it('takes its largest height from the template, in millimetres', () => {
    // Millimetres, because the picture is sized against the PAPER rather than
    // against the text around it.
    const host = render([test([{ src: PIXEL }])], { body: { imageMaxHeight: 120 } });
    const style = cell(host).querySelector('img')!.getAttribute('style') ?? '';

    expect(style).toContain('120mm');
  });

  it('is not split across two sheets', () => {
    const host = render([test([{ src: PIXEL }])]);
    expect(figures(host)[0].classList.contains('break-inside-avoid')).toBe(true);
  });

  it('adds nothing at all to a table with no pictures', () => {
    // Which is every result printed before this existed: no column, no header,
    // and every full-width row still crossing the whole table.
    for (const host of [render([test()]), render([test([])])]) {
      expect(cells(host)).toHaveLength(0);
      expect(headers(host)).toHaveLength(5);
      expect(host.querySelector('[data-report-comment] td')!.getAttribute('colspan')).toBe('5');
    }
  });
});

/**
 * Every row of a results table has to fill the table exactly.
 *
 * A pictures column changes what a full-width row spans: the rows under the
 * pictures cell stop one column short, the rows above it still cross the whole
 * table. Get one of those wrong and nothing errors — the table simply prints
 * one cell out of line, or a heading stops halfway across the page. A test can
 * see it only by counting, because jsdom lays out nothing.
 */
function rowWidths(table: Element): number[] {
  const widths: number[] = [];
  // Per row group: a cell can never span past its own `thead`/`tbody`.
  for (const group of Array.from(table.querySelectorAll('thead, tbody'))) {
    const rows = Array.from(group.querySelectorAll(':scope > tr'));
    const carried = new Array<number>(rows.length).fill(0);
    rows.forEach((row, index) => {
      let width = carried[index];
      for (const cell of Array.from(row.children)) {
        const colspan = Number(cell.getAttribute('colspan') ?? 1);
        const rowspan = Math.min(Number(cell.getAttribute('rowspan') ?? 1), rows.length - index);
        width += colspan;
        for (let next = index + 1; next < index + rowspan; next++) carried[next] += colspan;
      }
      widths.push(width);
    });
  }
  return widths;
}

describe('every row of a table with a pictures column', () => {
  const check = (host: HTMLElement) => {
    const tables = Array.from(host.querySelectorAll('[data-report-group] table'));
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      const columns = table.querySelectorAll('[data-report-columns] th').length;
      expect(new Set(rowWidths(table))).toEqual(new Set([columns]));
    }
  };

  it('fills it, with the pictures opening on a name row', () => {
    check(render([test([{ src: PIXEL, caption: 'Field 1' }])]));
  });

  it('fills it where the table is headed by the analysis, so the pictures open on a reading', () => {
    check(render([test([{ src: PIXEL }])], { body: { tableHeading: 'test' } }));
  });

  it('fills it beside section headings, a note and an interpretation', () => {
    const sectioned = test([{ src: PIXEL }], {
      parameters: [
        { name: 'Colour', value: 'Yellow', unit: '', flag: 'normal', section: 'Physical' },
        { name: 'pH', value: '6.0', unit: '', flag: 'normal', section: 'Chemical' },
        { name: 'Pus cells', value: '2-3', unit: '/HPF', flag: 'normal', section: 'Microscopic' },
      ],
      interpretations: [{ title: 'Note', text: 'Sediment unremarkable.' }],
    } as Partial<ReportTest>);
    check(render([sectioned]));
  });

  it('fills it under a sub-category heading, and for the analyses with no picture at all', () => {
    check(
      render([
        test(undefined, { subCategory: 'Physical', name: 'Urine Colour' }),
        test([{ src: PIXEL }], { subCategory: 'Microscopy', name: 'Urine Sediment' }),
      ]),
    );
  });

  it('fills it where the analysis is one row, and where the template hides columns', () => {
    const single = test([{ src: PIXEL }], {
      name: 'HBs Antigen',
      parameters: [{ name: 'HBs Ag', value: 'Negative', unit: '', flag: 'negative' }],
    } as Partial<ReportTest>);
    check(render([single]));
    check(render([single], { body: { showReferenceRange: false, showFlag: false } }));
  });

  it('fills it with no pictures anywhere, which is every report printed before this', () => {
    check(render([test(), test(undefined, { name: 'Urine Culture' })]));
  });
});

/**
 * A photograph cut in half by a page break is worth nothing, and the PDF export
 * slices the page at row edges without reading a CSS `break-inside`. The
 * analysis that carries pictures is therefore marked, and the export breaks at
 * its END rather than between its rows — so it moves to the next page whole.
 */
describe('a page break around an analysis with pictures', () => {
  const tbodies = (host: HTMLElement) => Array.from(host.querySelectorAll('tbody[data-report-pictures]'));

  it('marks the analysis that carries them, and only that one', () => {
    const host = render([test(), test([{ src: PIXEL }], { name: 'Urine Sediment' })]);

    expect(tbodies(host)).toHaveLength(1);
    expect(tbodies(host)[0].textContent).toContain('Urine Sediment');
  });

  it('marks none at all where no analysis has a picture', () => {
    expect(tbodies(render([test()]))).toHaveLength(0);
  });

  it('leaves the marked analysis with no break point between its rows', () => {
    // The selector the export is given, asserted against what the sheet draws.
    const host = render([test([{ src: PIXEL }]), test(undefined, { name: 'Urine Culture' })]);
    const breakAt =
      'tbody:not([data-report-pictures]) > tr:not([data-keep-with-next]), tbody[data-report-pictures], section';
    const edges = Array.from(host.querySelectorAll(breakAt));

    // Its rows are not break points; the row group itself is, which is its end.
    const inside = edges.filter((edge) => edge.closest('tbody[data-report-pictures]') && edge.tagName === 'TR');
    expect(inside).toHaveLength(0);
    expect(edges.some((edge) => edge.matches('tbody[data-report-pictures]'))).toBe(true);
    // The analysis without pictures still breaks between its rows, as every report does.
    expect(edges.some((edge) => edge.tagName === 'TR' && edge.closest('tbody')!.textContent!.includes('Urine Culture'))).toBe(true);
  });
});

/**
 * The PDF is drawn by html2canvas, which paints a ROW's background and line
 * across the whole table — over the pictures column that runs down beside the
 * rows from the row above. The histograms came out under the rows
 * (2026-12-09). So a reading row's stripe and line are its cells'.
 */
describe('the rows beside a pictures column', () => {
  it('give their stripe and line to their cells, never to the row; the pictures cell takes neither', () => {
    const host = render(
      [test([{ src: PIXEL }], { parameters: ['Colour', 'pH', 'Protein', 'Glucose'].map((name) => ({ name, value: '1', unit: '', flag: 'normal' })) } as Partial<ReportTest>)],
      { body: { rowBorder: true, rowBorderColor: '#ff0000' } },
    );
    const rows = Array.from(host.querySelectorAll<HTMLElement>('tr[data-report-value]'));
    expect(rows.length).toBe(4);
    for (const row of rows) {
      expect(row.style.backgroundColor).toBe('');
      expect(row.style.borderBottomStyle).toBe('');
      expect(row.classList.contains('*:bg-[var(--row-bg)]')).toBe(true);
    }
    // The second row is striped — through its cells.
    expect(rows[1].style.getPropertyValue('--row-bg')).not.toBe('transparent');
    expect(rows[0].style.getPropertyValue('--row-line')).toContain('solid');
    expect(cell(host).style.backgroundColor).toBe('transparent');
    expect(cell(host).style.borderBottomStyle).toBe('none');
  });
});
