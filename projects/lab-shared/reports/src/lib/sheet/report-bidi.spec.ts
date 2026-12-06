import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { LetterheadBlock, ReportParameter, ReportTest, VisitReport, defaultLetterheadBlock } from '../report-design.models';
import { LetterheadBlockView } from '../letterhead/letterhead-block';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * An Arabic report is a right-to-left page, and a range, a unit or a date is a
 * run of digits and punctuation with no direction of its own: left loose in an
 * RTL cell, "12.1 – 15" printed as "15 – 12.1" and "10^6/µL" as "µL/6^10" —
 * every interval on the page read backwards, and nothing errored (2026-12-06).
 *
 * Each of them prints inside a `<bdi>`, which isolates it and lets its OWN
 * first strong character choose the direction: digits and Latin read left to
 * right, an Arabic band ("سلبي") right to left, and the cell keeps its
 * alignment. A plain `dir="ltr"` would have broken the Arabic ones.
 */

function render(parameters: ReportParameter[]): HTMLElement {
  const report: VisitReport = {
    ...sampleReport(),
    language: 'ar',
    tests: [
      { name: 'CBC', category: 'Haematology', sampleType: 'blood', isAmended: false, template: null, parameters } as ReportTest,
    ],
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const HGB = {
  name: 'Haemoglobin',
  value: '9.6',
  unit: '10^6/µL',
  flag: 'low',
  normalFrom: 12.1,
  normalTo: 15,
} as ReportParameter;

describe('numbers in a right-to-left report', () => {
  it('isolates the reference range, so 12.1 – 15 does not print as 15 – 12.1', () => {
    const line = render([HGB]).querySelector('[data-report-range-line]');
    expect(line?.querySelector('bdi')?.textContent).toMatch(/12\.1\s*[–-]\s*15/);
  });

  it('isolates the unit and the value', () => {
    const row = render([HGB]).querySelector('[data-report-value]')!;
    const isolated = [...row.querySelectorAll('bdi')].map((b) => b.textContent!.trim());
    expect(isolated).toContain('10^6/µL');
    expect(isolated).toContain('9.6');
  });

  it('keeps an Arabic band Arabic: the isolate takes its direction from the text', () => {
    const negative = { name: 'HBsAg', value: 'سلبي', flag: 'normal', displayText: 'سلبي' } as ReportParameter;
    const bdi = render([negative]).querySelector('[data-report-range-line] bdi');
    expect(bdi?.textContent).toContain('سلبي');
    expect(bdi?.getAttribute('dir')).toBeNull();
  });
});

describe('a letterhead field on a page of the other direction', () => {
  it('isolates the value, so an Arabic address keeps its number at its start', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(LetterheadBlockView);
    const block: LetterheadBlock = {
      ...defaultLetterheadBlock('footer'),
      rows: [
        {
          start: [{ type: 'labField', field: 'address' }],
          center: [],
          end: [],
          startAlign: 'start',
          centerAlign: 'center',
          endAlign: 'end',
          divider: false,
        },
      ],
    };
    fixture.componentRef.setInput('block', block);
    fixture.componentRef.setInput('lab', { ...sampleReport().lab, address: '12 شارع الواحة' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('bdi')?.textContent).toBe('12 شارع الواحة');
  });
});
