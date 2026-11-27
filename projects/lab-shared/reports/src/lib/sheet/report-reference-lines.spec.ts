import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import {
  PartialTemplate,
  ReportParameter,
  ReportTest,
  VisitReport,
  completeTemplate,
  referenceInline,
  referenceLines,
} from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * A banded reference interval — glucose's Normal / Prediabetic / Diabetic — is
 * written as ONE text and has to print as the lines it was written in. Run
 * together it reads "Normal 70 - 109 Prediabetic: 110 - 126 Diabetic: > 126",
 * which is a sentence nobody can read a patient's value against.
 *
 * Labs typed the breaks as a literal `\n` for as long as the field was a
 * single-line input, so both spellings are honoured.
 */
const GLUCOSE_BANDS = 'Normal 70 - 109\\nPrediabetic: 110 - 126\\nDiabetic: > 126';

function glucose(displayText: string): ReportParameter {
  return {
    name: 'Random Blood Glucose',
    reportKey: 'RBS',
    value: '95',
    unit: 'mg/dL',
    flag: 'normal',
    displayText,
  } as ReportParameter;
}

function render(parameters: ReportParameter[], template: PartialTemplate | null = null): HTMLElement {
  const report: VisitReport = {
    ...sampleReport(),
    tests: [
      {
        name: 'Glucose',
        category: 'Chemistry',
        sampleType: 'blood',
        isAmended: false,
        template,
        parameters,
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

const secondReading = { name: 'HbA1c', value: '5.2', unit: '%', flag: 'normal', normalFrom: 4, normalTo: 5.6 } as ReportParameter;

describe('splitting a reference interval into its lines', () => {
  it('breaks on a literal \\n, as a single-line input made labs type it', () => {
    expect(referenceLines(GLUCOSE_BANDS)).toEqual(['Normal 70 - 109', 'Prediabetic: 110 - 126', 'Diabetic: > 126']);
  });

  it('breaks on a real line break, as the textarea writes it', () => {
    expect(referenceLines('Normal 70 - 109\nPrediabetic: 110 - 126\r\nDiabetic: > 126')).toHaveLength(3);
  });

  it('drops blank lines and the spaces around a break', () => {
    expect(referenceLines('  Normal 70 - 109 \\n\\n Diabetic: > 126\n')).toEqual(['Normal 70 - 109', 'Diabetic: > 126']);
  });

  it('leaves a one-line interval as it was', () => {
    expect(referenceLines('< 15')).toEqual(['< 15']);
    expect(referenceLines(null)).toEqual([]);
  });

  it('joins the lines for a place that has only one', () => {
    expect(referenceInline(GLUCOSE_BANDS)).toBe('Normal 70 - 109 / Prediabetic: 110 - 126 / Diabetic: > 126');
  });
});

describe('a banded interval on the report', () => {
  it('prints one line per band in the reference column', () => {
    const cell = render([glucose(GLUCOSE_BANDS), secondReading]).querySelector('td[data-report-range]')!;

    const lines = Array.from(cell.querySelectorAll('[data-report-range-line]')).map((line) => line.textContent?.trim());
    expect(lines).toEqual(['Normal 70 - 109', 'Prediabetic: 110 - 126', 'Diabetic: > 126']);
    // The escape itself never reaches the paper.
    expect(cell.textContent).not.toContain('\\n');
  });

  it('prints the reference column at 10px unless the template says otherwise', () => {
    // A three-band interval at the results' 12px makes the row three lines of
    // 12px tall; the smaller size is the default for exactly that reason.
    expect(completeTemplate(null).body.referenceFontSize).toBe(10);
    const cell = render([glucose(GLUCOSE_BANDS), secondReading]).querySelector<HTMLElement>('td[data-report-range]')!;
    expect(cell.style.fontSize).toBe('10px');
  });

  it('follows the template, and 0 prints at the results\' own size', () => {
    const sized = render([glucose(GLUCOSE_BANDS), secondReading], { body: { referenceFontSize: 11 } } as PartialTemplate);
    expect(sized.querySelector<HTMLElement>('td[data-report-range]')!.style.fontSize).toBe('11px');

    const inherited = render([glucose(GLUCOSE_BANDS), secondReading], { body: { referenceFontSize: 0 } } as PartialTemplate);
    expect(inherited.querySelector<HTMLElement>('td[data-report-range]')!.style.fontSize).toBe('');
  });

  it('keeps a numeric band on one line', () => {
    const cells = render([glucose(GLUCOSE_BANDS), secondReading]).querySelectorAll('td[data-report-range]');
    expect(cells[1].querySelectorAll('[data-report-range-line]')).toHaveLength(1);
    expect(cells[1].textContent).toContain('4 – 5.6');
  });

  it('runs the bands on one line inside a sentence', () => {
    const host = render([glucose(GLUCOSE_BANDS), secondReading], { body: { layout: 'prose' } } as PartialTemplate);
    const range = host.querySelector('span[data-report-range]');
    expect(range?.textContent).toBe('(Normal 70 - 109 / Prediabetic: 110 - 126 / Diabetic: > 126)');
  });
});
