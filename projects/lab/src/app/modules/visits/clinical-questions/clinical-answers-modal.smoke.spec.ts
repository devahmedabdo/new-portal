import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ClinicalAnswersModal } from './clinical-answers-modal';
import { clinicalLines } from './clinical-summary';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** The clinical answers, opened from the visit's icon (2026-12-03). */
describe('the clinical answers dialog', () => {
  it('lists each question with its answer — a "no" included — and what followed a yes', () => {
    const lines = clinicalLines([
      { key: 'fasting', value: true, detail: 12 },
      { key: 'anticoagulant', value: false },
    ]);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        ...provideSpaceUiTesting(),
        provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
        { provide: DIALOG_DATA, useValue: { code: 'V-00042', lines } },
        { provide: DialogRef, useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close: vi.fn(), closed: EMPTY } },
      ] as never[],
    });
    const fixture = TestBed.createComponent(ClinicalAnswersModal);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const answers = Array.from(host.querySelectorAll('[data-visit-clinical-answer]'));
    expect(answers.map((answer) => answer.getAttribute('data-visit-clinical-answer'))).toEqual(['fasting', 'anticoagulant']);
    expect(answers[0].textContent).toContain('form.yes');
    expect(answers[0].textContent).toMatch(/12 ساعة|12 h/);
    expect(answers[1].textContent).toContain('form.no');
  });
});
