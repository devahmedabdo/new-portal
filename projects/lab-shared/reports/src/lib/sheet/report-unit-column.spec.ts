import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, ReportTest, VisitReport, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

const COUNT: Partial<ReportTest> = {
  name: 'Complete Blood Count',
  category: 'Haematology',
  parameters: [
    { name: 'Haemoglobin', value: '11.4', unit: 'g/dL', flag: 'low', normalFrom: 12.1, normalTo: 15.0 },
    { name: 'Platelets', value: '210', unit: '10^3/µL', flag: 'normal', normalFrom: 150, normalTo: 400 },
  ] as ReportTest['parameters'],
};

function render(over: PartialTemplate = {}): HTMLElement {
  const base = sampleReport();
  const report: VisitReport = { ...base, tests: [{ ...base.tests[0], ...COUNT } as ReportTest] };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  fixture.componentRef.setInput('chrome', completeTemplate(over));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const text = (host: HTMLElement) => host.textContent!.replace(/\s+/g, ' ');

/**
 * The unit column is a template's choice, like the reference range and the flag.
 *
 * On by default — every report printed one before the switch existed — and off,
 * it takes its header, its cells and the unit after a value in the other
 * layouts with it, so no row runs short of a column.
 */
describe('the unit column', () => {
  it('prints by default, as every report always has', () => {
    const host = render();

    expect(host.querySelector('[data-report-unit-head]')).not.toBeNull();
    expect(host.querySelectorAll('[data-report-value] [data-report-unit]')).toHaveLength(2);
    expect(text(host)).toContain('g/dL');
  });

  it('goes away, header and cells, when the template switches it off', () => {
    const host = render({ body: { showUnit: false } });

    expect(host.querySelector('[data-report-unit-head]')).toBeNull();
    expect(host.querySelector('[data-report-unit]')).toBeNull();
    expect(text(host)).not.toContain('g/dL');
    // The value itself still prints.
    expect(text(host)).toContain('11.4');
  });

  it('leaves every row exactly as wide as the header', () => {
    for (const showUnit of [true, false]) {
      const host = render({ body: { showUnit } });
      const table = host.querySelector('[data-report-group] table')!;
      const columns = table.querySelectorAll('[data-report-columns] th').length;

      for (const row of table.querySelectorAll('[data-report-value]')) {
        const spans = [...row.children].reduce(
          (total, cell) => total + Number(cell.getAttribute('colspan') ?? 1),
          0,
        );
        expect(spans).toBe(columns);
      }
    }
  });

  it('drops the unit after the value in the arranged layouts too', () => {
    for (const layout of ['twoColumns', 'prose'] as const) {
      expect(text(render({ body: { layout } }))).toContain('g/dL');
      expect(text(render({ body: { layout, showUnit: false } }))).not.toContain('g/dL');
    }
  });

  it('is on for a saved template that predates the switch', () => {
    expect(completeTemplate({ body: {} }).body.showUnit).toBe(true);
  });
});
