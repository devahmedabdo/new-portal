import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { SampleLabel } from './sample-label';
import { fitLabelTests, SampleLabelData } from './sample-labels';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(label: SampleLabelData): HTMLElement {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
    ],
  });
  const fixture = TestBed.createComponent(SampleLabel);
  fixture.componentRef.setInput('label', label);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const label: SampleLabelData = {
  barcode: 'V-00042',
  patientName: 'سارة علي',
  date: '2026-09-15T08:00:00.000Z',
  tube: 'whole_blood_edta',
  sampleType: 'blood',
  tests: ['CBC', 'ESR'],
};

/** A tube label: the visit's barcode, its container, and the codes of its tests. */
describe('the sample label', () => {
  it('draws the visit code as bars, with the container and its tests', () => {
    const host = render(label);

    expect(host.querySelectorAll('[data-label-barcode] rect').length).toBeGreaterThan(10);
    expect(host.textContent).toContain('V-00042');
    expect(host.querySelector('[data-label-specimen]')?.textContent).toContain('EDTA');
    expect(host.querySelector('[data-label-tests]')?.textContent).toBe('CBC · ESR');
  });

  it('names as many tests as fit, then how many more — a serum tube for a dozen chemistries (2026-12-03)', () => {
    const chemistry = ['UREA', 'CR', 'URIC', 'ALT', 'AST', 'ALP', 'GGT', 'T.BIL', 'D.BIL', 'ALB', 'CHOL', 'TG', 'HDL', 'LDL'];
    const host = render({ ...label, tube: 'serum', tests: chemistry });

    const line = host.querySelector('[data-label-tests]')?.textContent ?? '';
    const more = Number(host.querySelector('[data-label-more]')?.textContent?.replace('+', ''));
    expect(line.startsWith('UREA · CR · URIC')).toBe(true);
    expect(more).toBeGreaterThan(0);
    // Every test is either named or counted — none silently dropped.
    expect(line.replace(/\s*\+\d+$/, '').split(' · ').length + more).toBe(chemistry.length);
  });

  it('names the sample type when the tests name no container — in English, as the whole label (2026-12-03)', () => {
    const host = render({ ...label, tube: null, sampleType: 'urine' });
    expect(host.querySelector('[data-label-specimen]')?.textContent).toBe('Urine');
  });

  it('names the tube in English whatever the interface’s language', () => {
    const host = render(label);
    expect(host.querySelector('[data-label-specimen]')?.textContent).toMatch(/^[ -~]+$/);
  });

  it('prints the code without bars when it cannot be encoded, never a partial barcode', () => {
    const host = render({ ...label, barcode: 'زيارة-1' });
    expect(host.querySelector('[data-label-barcode]')).toBeNull();
    expect(host.textContent).toContain('زيارة-1');
  });
});

describe('the tests a label has room for', () => {
  const chemistry = ['UREA', 'CR', 'URIC', 'ALT', 'AST', 'ALP', 'GGT', 'T.BIL', 'D.BIL', 'ALB', 'CHOL', 'TG', 'HDL', 'LDL'];

  it('keeps every test when they fit', () => {
    expect(fitLabelTests(['CBC', 'ESR'], { widthMm: 50, lines: 2, specimen: 11 })).toEqual({ shown: ['CBC', 'ESR'], more: 0 });
  });

  it('cuts between two tests and counts the rest, in order', () => {
    const fitted = fitLabelTests(chemistry, { widthMm: 50, lines: 2, specimen: 11 });
    expect(fitted.shown).toEqual(chemistry.slice(0, fitted.shown.length));
    expect(fitted.shown.length + fitted.more).toBe(chemistry.length);
    expect(fitted.more).toBeGreaterThan(0);
  });

  it('names more on a wider or taller label', () => {
    const small = fitLabelTests(chemistry, { widthMm: 38, lines: 2, specimen: 11 });
    const usual = fitLabelTests(chemistry, { widthMm: 50, lines: 2, specimen: 11 });
    const tall = fitLabelTests(chemistry, { widthMm: 60, lines: 4, specimen: 11 });
    expect(usual.shown.length).toBeGreaterThan(small.shown.length);
    expect(tall.more).toBe(0);
  });

  it('never names nothing — a test too long for the line still prints first', () => {
    expect(fitLabelTests(['Glucose-6-phosphate dehydrogenase quantitative', 'CBC'], { widthMm: 38, lines: 1, specimen: 11 })).toEqual({
      shown: ['Glucose-6-phosphate dehydrogenase quantitative'],
      more: 1,
    });
  });
});
