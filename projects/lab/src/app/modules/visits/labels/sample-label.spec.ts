import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { SampleLabel } from './sample-label';
import { SampleLabelData } from './sample-labels';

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

  it('names the sample type when the tests name no container', () => {
    const host = render({ ...label, tube: null, sampleType: 'urine' });
    expect(host.querySelector('[data-label-specimen]')?.textContent).toContain('lis.sampleType.urine');
  });

  it('prints the code without bars when it cannot be encoded, never a partial barcode', () => {
    const host = render({ ...label, barcode: 'زيارة-1' });
    expect(host.querySelector('[data-label-barcode]')).toBeNull();
    expect(host.textContent).toContain('زيارة-1');
  });
});
