import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { ReportParameter, ReportTest, VisitReport } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * A differential reports each cell twice — as a percentage of the white count
 * and as the count itself — and the two belong together. Printed as separate
 * rows they end up in two places on the page, and reading one against the other
 * means hunting.
 *
 * So the API folds the absolute INTO the row it belongs to, and the sheet prints
 * it on a second line of the same cells.
 */
function neutrophils(absolute?: Partial<ReportParameter['absolute']>): ReportParameter {
  return {
    name: 'Neutrophils %',
    value: '55.0',
    unit: '%',
    flag: 'normal',
    normalFrom: 40,
    normalTo: 70,
    section: 'Differential count',
    absolute: absolute === null
      ? null
      : {
          name: 'Neutrophils (absolute)',
          value: '4.20',
          unit: '10^3/µL',
          flag: 'normal',
          normalFrom: 1.55,
          normalTo: 7.24,
          ...absolute,
        },
  } as ReportParameter;
}

function render(parameters: ReportParameter[], language?: 'ar' | 'en'): HTMLElement {
  const report: VisitReport = {
    ...sampleReport(),
    tests: [
      {
        name: 'Complete Blood Count',
        category: 'Haematology',
        sampleType: 'blood',
        isAmended: false,
        template: null,
        parameters,
      } as ReportTest,
    ],
  };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  if (language) fixture.componentRef.setInput('language', language);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const valueRows = (host: HTMLElement) => Array.from(host.querySelectorAll('tr[data-report-value]'));

describe('a paired reading on the report', () => {
  it('prints both readings on ONE row', () => {
    const host = render([neutrophils()]);

    // One row, not two: that is the whole point of the pairing.
    expect(valueRows(host)).toHaveLength(1);
    const row = valueRows(host)[0];
    expect(row.textContent).toContain('55.0');
    expect(row.textContent).toContain('4.20');
  });

  it('puts each half in its own column, on its own line', () => {
    const cells = valueRows(render([neutrophils()]))[0].querySelectorAll('td');

    // Result, unit and reference range each carry the pair, second line last.
    expect(cells[1].querySelector('[data-report-absolute]')?.textContent?.trim()).toBe('4.20');
    expect(cells[2].querySelector('[data-report-absolute]')?.textContent?.trim()).toBe('10^3/µL');
    expect(cells[3].querySelector('[data-report-absolute]')?.textContent?.trim()).toBe('1.55 – 7.24');
    // And the first line is still the percentage's own.
    expect(cells[2].textContent).toContain('%');
    expect(cells[3].textContent).toContain('40 – 70');
  });

  it('does not repeat the name on the second line', () => {
    // The unit beside it says which reading it is; the name twice reads as two
    // separate analytes on one row.
    //
    // Rendered beside another row on purpose: a test measuring ONE thing prints
    // as a single row under the test's own name (`singleValueOneRow`), and the
    // label cell would then be the test's rather than the parameter's.
    const plain = { name: 'Haemoglobin', value: '13.5', unit: 'g/dL', flag: 'normal' } as ReportParameter;
    const label = valueRows(render([plain, neutrophils()]))[1].querySelector('[data-report-label]');

    expect(label!.textContent).toContain('Neutrophils %');
    expect(label!.textContent).not.toContain('Neutrophils (absolute)');
  });

  it('says which line is the relative reading and which the absolute', () => {
    // A unit alone — `%` beside `10^3/µL` — is not something a patient reads.
    const plain = { name: 'Haemoglobin', value: '13.5', unit: 'g/dL', flag: 'normal' } as ReportParameter;
    const label = valueRows(render([plain, neutrophils()]))[1].querySelector('[data-report-label]')!;

    expect(label.querySelector('[data-report-pair-kind="relative"]')?.textContent?.trim()).toBe('(Relative)');
    expect(label.querySelector('[data-report-pair-kind="absolute"]')?.textContent?.trim()).toBe('(Absolute)');
  });

  it('prints the kind words in the report language, not the app language', () => {
    const plain = { name: 'Haemoglobin', value: '13.5', unit: 'g/dL', flag: 'normal' } as ReportParameter;
    const label = valueRows(render([plain, neutrophils()], 'ar'))[1].querySelector('[data-report-label]')!;

    expect(label.querySelector('[data-report-pair-kind="relative"]')?.textContent?.trim()).toBe('(نسبي)');
    expect(label.querySelector('[data-report-pair-kind="absolute"]')?.textContent?.trim()).toBe('(مطلق)');
  });

  it('labels an unpaired row with neither', () => {
    const plain = { name: 'Haemoglobin', value: '13.5', unit: 'g/dL', flag: 'normal' } as ReportParameter;
    const row = valueRows(render([plain, neutrophils()]))[0];

    expect(row.querySelectorAll('[data-report-pair-kind]')).toHaveLength(0);
  });

  it('flags each half on its own', () => {
    const host = render([neutrophils({ flag: 'low', value: '1.10' })]);
    const flagCell = valueRows(host)[0].querySelectorAll('td')[4];

    // The percentage can sit inside its band while the count it comes from does
    // not — a low white count with a normal differential is exactly that.
    expect(flagCell.textContent).toContain('L');
    expect(flagCell.querySelector('[data-report-absolute]')?.textContent?.trim()).toBe('L');
  });

  it('bolds a critical second reading without bolding the first', () => {
    const host = render([neutrophils({ flag: 'critical_low', value: '0.30' })]);
    const resultCell = valueRows(host)[0].querySelectorAll('td')[1];

    expect(resultCell.classList.contains('font-bold')).toBe(false);
    expect(resultCell.querySelector('[data-report-absolute]')?.classList.contains('font-bold')).toBe(true);
  });

  it('prints an unpaired row exactly as before', () => {
    const plain = { name: 'Haemoglobin', value: '13.5', unit: 'g/dL', flag: 'normal' } as ReportParameter;
    const row = valueRows(render([plain]))[0];

    expect(row.querySelectorAll('[data-report-absolute]')).toHaveLength(0);
    expect(row.textContent).toContain('13.5');
  });

  it('keeps a pair and an ordinary row side by side in one table', () => {
    const plain = { name: 'Haemoglobin', value: '13.5', unit: 'g/dL', flag: 'normal' } as ReportParameter;
    const rows = valueRows(render([plain, neutrophils()]));

    expect(rows).toHaveLength(2);
    expect(rows[0].querySelectorAll('[data-report-absolute]')).toHaveLength(0);
    expect(rows[1].querySelectorAll('[data-report-absolute]').length).toBeGreaterThan(0);
  });
});
