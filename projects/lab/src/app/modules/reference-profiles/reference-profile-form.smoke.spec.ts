import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ReferenceProfileFormModal } from './reference-profile-form-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: DIALOG_DATA, useValue: { value: 'new' } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: () => undefined,
          closed: EMPTY,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(ReferenceProfileFormModal);
  fixture.detectChanges();
  return fixture;
}

type Form = {
  form: {
    get(name: string): { setValue(value: unknown): void; value: unknown };
    patchValue(value: unknown): void;
  };
  preview(): Record<string, unknown>;
};

/**
 * A male profile carries none of the women-only conditions — hidden on screen,
 * cleared in the form, absent from what is saved. A male profile that kept one
 * would match no patient, silently.
 */
describe('the reference profile form, by gender', () => {
  const selects = (host: HTMLElement) => host.querySelectorAll('sa-select').length;

  it('offers every condition for a profile of any gender', () => {
    const fixture = render();
    // gender, pregnant, age unit, trimester, menopausal status, cycle phase
    expect(selects(fixture.nativeElement)).toBe(6);
  });

  it('hides and clears the women-only conditions when gender becomes male', () => {
    const fixture = render();
    const form = fixture.componentInstance as unknown as Form;

    form.form.patchValue({
      pregnant: 'true',
      trimester: '2',
      menopausalStatus: 'postmenopausal',
      cyclePhase: 'luteal',
    });
    form.form.get('gender').setValue('male');
    fixture.detectChanges();

    // Only gender and the age unit are left.
    expect(selects(fixture.nativeElement)).toBe(2);
    for (const name of ['pregnant', 'trimester', 'menopausalStatus', 'cyclePhase']) {
      expect(form.form.get(name).value).toBe('');
    }
    // And what would be saved says only "male".
    expect(form.preview()).toEqual({ gender: 'male' });
  });

  it('offers them again for a female profile', () => {
    const fixture = render();
    const form = fixture.componentInstance as unknown as Form;
    form.form.get('gender').setValue('male');
    fixture.detectChanges();
    form.form.get('gender').setValue('female');
    fixture.detectChanges();
    expect(selects(fixture.nativeElement)).toBe(6);
  });
});
