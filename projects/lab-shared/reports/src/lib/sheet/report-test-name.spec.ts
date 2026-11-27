import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, ReportTest, VisitReport, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * The analysis's own name over its results.
 *
 * On the analyses a laboratory gives a page of their own — a blood count, a
 * urine analysis, a lipid profile, a stool examination — that name is the
 * heading OF the page rather than a label on a row, so a template can size it
 * and centre it. Left alone it prints exactly as it always did.
 */
function test(): ReportTest {
  return {
    name: 'Complete Blood Count',
    category: 'Haematology',
    sampleType: 'blood',
    isAmended: false,
    template: null,
    parameters: [
      { name: 'HGB', value: '13.5', unit: 'g/dL', flag: 'normal' },
      { name: 'WBC', value: '7.2', unit: '10^3/µL', flag: 'normal' },
    ],
  } as ReportTest;
}

function render(template?: PartialTemplate): HTMLElement {
  const report: VisitReport = { ...sampleReport(), tests: [test()] };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const nameRow = (host: HTMLElement) =>
  host.querySelector('[data-report-test-name]') as HTMLElement;

describe('the analysis name over its results', () => {
  it('prints at the results’ own size, at the start, by default', () => {
    // Which is how every report printed before this was configurable.
    const row = nameRow(render());
    expect(row.textContent).toContain('Complete Blood Count');
    expect(row.querySelector('span')!.getAttribute('style') ?? '').not.toContain('justify-content');
  });

  it('takes the size the template gives it', () => {
    const row = nameRow(render({ body: { testNameFontSize: 18 } }));
    const name = row.querySelectorAll('span')[1];
    expect(name.getAttribute('style')).toContain('font-size: 18px');
  });

  it('centres when the template says so', () => {
    const row = nameRow(render({ body: { testNameAlign: 'center' } }));
    expect(row.querySelector('span')!.getAttribute('style')).toContain('justify-content: center');
  });

  it('aligns to the END in reading order, not to the right', () => {
    // `flex-end`, so an Arabic report puts it where that page ends.
    const row = nameRow(render({ body: { testNameAlign: 'end' } }));
    expect(row.querySelector('span')!.getAttribute('style')).toContain('flex-end');
  });

  it('keeps the name with the table under it', () => {
    // A page that ended on the heading alone would be worse than no heading.
    expect(nameRow(render()).hasAttribute('data-keep-with-next')).toBe(true);
  });
});

/**
 * The heading OVER a results table: the category, or the one analysis it holds.
 *
 * "Haematology" over a page holding nothing but a blood count says less than
 * "Complete Blood Count" does — and printing both puts the same page's title on
 * it twice.
 */
describe('a table headed by the analysis', () => {
  const headed: PartialTemplate = { body: { tableHeading: 'test' } };

  function two(): VisitReport {
    const second = { ...test(), name: 'Lipid Profile' } as ReportTest;
    return { ...sampleReport(), tests: [test(), second] };
  }

  function draw(report: VisitReport, template?: PartialTemplate): HTMLElement {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', report);
    if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const headings = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('[data-report-category]')).map((row) => row.textContent!.trim());

  it('puts the analysis name over the table instead of the category', () => {
    const host = draw({ ...sampleReport(), tests: [test()] }, headed);
    expect(headings(host)).toEqual(['Complete Blood Count']);
  });

  it('does not print the name a second time on a row of its own', () => {
    const host = draw({ ...sampleReport(), tests: [test()] }, headed);
    expect(host.querySelector('[data-report-test-name]')).toBeNull();
  });

  it('gives each analysis a table of its own', () => {
    // A heading naming one analysis cannot stand over two.
    const host = draw(two(), headed);
    expect(host.querySelectorAll('[data-report-group]')).toHaveLength(2);
    expect(headings(host)).toEqual(['Complete Blood Count', 'Lipid Profile']);
  });

  it('keeps sharing one table when the category heads it', () => {
    // Which is how a report of eight small tests stays one page rather than eight.
    const host = draw(two());
    expect(host.querySelectorAll('[data-report-group]')).toHaveLength(1);
    expect(headings(host)).toEqual(['Haematology']);
    expect(host.querySelectorAll('[data-report-test-name]')).toHaveLength(2);
  });

  it('takes the analysis name’s own size and alignment', () => {
    const host = draw({ ...sampleReport(), tests: [test()] }, {
      body: { tableHeading: 'test', testNameFontSize: 20, testNameAlign: 'center' },
    });
    const style = host.querySelector('[data-report-category] th')!.getAttribute('style') ?? '';

    expect(style).toContain('font-size: 20px');
    expect(style).toContain('text-align: center');
  });
});
