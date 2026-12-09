import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { ReportParameter, ReportTest, VisitReport } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * The line under a reading row. The row's CELLS draw it, from the row's
 * `--row-line` (2026-12-09: on the row, the PDF drew it across the pictures
 * column) — read here as the border it makes.
 */
function rowLine(row: HTMLElement): CSSStyleDeclaration {
  const probe = document.createElement('div');
  const line = row.style.getPropertyValue('--row-line');
  if (line && line !== 'none') probe.style.borderBottom = line;
  return probe.style;
}


/**
 * The patient's earlier results print straight under the analysis they belong
 * to — no line and no gap between them, and none before the comment either — so
 * the analysis, its history and its note read as one block.
 */
const rows: ReportParameter[] = [
  { name: 'Haemoglobin', reportKey: 'HGB', value: '13.5', unit: 'g/dL', flag: 'normal' } as ReportParameter,
  { name: 'Platelets', reportKey: 'PLT', value: '250', unit: '10^3/µL', flag: 'normal' } as ReportParameter,
];

function render(test: Partial<ReportTest>, body: Record<string, unknown> = {}): HTMLElement {
  const report: VisitReport = {
    ...sampleReport(),
    tests: [
      {
        name: 'Complete Blood Count',
        category: 'Haematology',
        sampleType: 'blood',
        isAmended: false,
        template: { body: { rowBorder: true, ...body } },
        parameters: rows,
        ...test,
      } as ReportTest,
      // A second analysis in the same table, so the one under test is not the
      // table's last — the last one draws no line at all.
      {
        name: 'ESR',
        category: 'Haematology',
        sampleType: 'blood',
        isAmended: false,
        template: { body: { rowBorder: true, ...body } },
        parameters: [{ name: 'ESR', value: '12', unit: 'mm/hr', flag: 'normal' } as ReportParameter],
      } as ReportTest,
    ],
  };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const earlier = [
  {
    date: '2026-03-12T09:00:00.000Z',
    readings: [
      { label: 'HGB', value: '12.1', unit: 'g/dL', flag: 'low' },
      { label: 'PLT', value: '240', unit: '10^3/µL', flag: 'normal' },
    ],
  },
  {
    date: '2026-01-05T09:00:00.000Z',
    readings: [{ label: 'HGB', value: '12.9', unit: 'g/dL', flag: 'normal' }],
  },
];

// The analysis under test's own last row — not the table's.
const lastValueRow = (host: HTMLElement) =>
  Array.from(host.querySelector('tbody[data-report-test]')!.querySelectorAll<HTMLElement>('tr[data-report-value]')).at(-1)!;

describe('earlier results under an analysis', () => {
  it('prints one line per earlier visit, right after the rows', () => {
    const host = render({ previous: earlier });
    const lines = host.querySelectorAll('tr[data-report-previous]');

    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toContain('12 Mar 2026');
    expect(lines[0].textContent).toContain('HGB');
    expect(lines[0].textContent).toContain('12.1');
    expect(lines[0].textContent).toContain('L');
    // Directly after the last row — nothing printed between them.
    expect(lastValueRow(host).nextElementSibling).toBe(lines[0]);
  });

  it('draws no line under the last row when earlier results follow', () => {
    const host = render({ previous: earlier });

    expect(rowLine(lastValueRow(host)).borderBottom).toBe('');
    // …while the rows above it keep the template's line.
    expect(rowLine(host.querySelector<HTMLElement>('tr[data-report-value]')!).borderBottom).not.toBe('');
  });

  it('draws no line under the last row when a comment follows', () => {
    const host = render({ comment: 'Repeat in two weeks.' });

    expect(rowLine(lastValueRow(host)).borderBottom).toBe('');
    expect(host.querySelector('tr[data-report-comment] td')!.classList.contains('pt-0')).toBe(true);
    // Indented past the analysis's own parameter names (`ps-6`), so it reads as under it.
    expect(host.querySelector('tr[data-report-comment] td')!.classList.contains('ps-10')).toBe(true);
  });

  it('still separates the analysis from the next one, under its comment and history', () => {
    // The line leaves the last row but not the analysis: it moves under the
    // whole block, so the next analysis is still set apart.
    const host = render({ previous: earlier, comment: 'Repeat in two weeks.' });
    const block = host.querySelector<HTMLElement>('tbody[data-report-test]')!;

    expect(block.style.borderBottomWidth).toBe('1px');
    expect(host.querySelector<HTMLElement>('tr[data-report-comment]')!.style.borderBottom).toBe('');
  });

  it('keeps the line on the last row when nothing follows', () => {
    const host = render({});

    expect(rowLine(lastValueRow(host)).borderBottom).not.toBe('');
    expect(host.querySelectorAll('tr[data-report-previous]')).toHaveLength(0);
  });

  it('draws no line under the LAST analysis of a table — the table ends there', () => {
    const host = render({ comment: 'Repeat in two weeks.' });
    const blocks = host.querySelectorAll<HTMLElement>('tbody[data-report-test]');
    const last = blocks[blocks.length - 1];
    expect(last.style.borderBottom).toBe('');
    const rows = last.querySelectorAll<HTMLElement>('tr[data-report-value]');
    expect(rowLine(rows[rows.length - 1]).borderBottom).toBe('');
  });
});

describe('how an earlier result reads', () => {
  it('in italics, with the readings in extra-bold', () => {
    const host = render({ previous: earlier });
    const line = host.querySelector('[data-report-previous-line]')!;
    expect(line.classList.contains('italic')).toBe(true);
    const values = Array.from(host.querySelectorAll('[data-report-previous-value]'));
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => value.classList.contains('font-extrabold'))).toBe(true);
  });
});
