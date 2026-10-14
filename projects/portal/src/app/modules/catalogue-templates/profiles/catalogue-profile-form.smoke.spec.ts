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
import { TemplateProfileFormModal } from './template-profile-form-modal';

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
  const fixture = TestBed.createComponent(TemplateProfileFormModal);
  fixture.detectChanges();
  return fixture;
}

type Form = {
  form: {
    get(name: string): { setValue(value: unknown): void; value: unknown };
    patchValue(value: unknown): void;
  };
};

/**
 * The same rule as the dashboard's profile form, on the platform template: a
 * male profile carries none of the women-only conditions.
 */
describe('the template profile form, by gender', () => {
  const count = (host: HTMLElement) => ({
    selects: host.querySelectorAll('sa-select').length,
    switches: host.querySelectorAll('sa-selection').length,
  });

  it('offers every condition for a profile of any gender', () => {
    const fixture = render();
    // selects: gender, menopausal status, age unit, cycle phase
    // switches: pregnant, offered-for-import
    expect(count(fixture.nativeElement)).toEqual({ selects: 4, switches: 2 });
  });

  it('hides and clears the women-only conditions when gender becomes male', () => {
    const fixture = render();
    const form = fixture.componentInstance as unknown as Form;

    form.form.patchValue({
      pregnant: true,
      trimester: 2,
      menopausalStatus: 'postmenopausal',
      cyclePhase: 'luteal',
    });
    form.form.get('gender').setValue('male');
    fixture.detectChanges();

    // Left: gender and age unit; the import switch.
    expect(count(fixture.nativeElement)).toEqual({ selects: 2, switches: 1 });
    expect(form.form.get('pregnant').value).toBe(false);
    expect(form.form.get('trimester').value).toBeNull();
    expect(form.form.get('menopausalStatus').value).toBe('');
    expect(form.form.get('cyclePhase').value).toBe('');
  });

  it('offers them again for a female profile', () => {
    const fixture = render();
    const form = fixture.componentInstance as unknown as Form;
    form.form.get('gender').setValue('male');
    fixture.detectChanges();
    form.form.get('gender').setValue('female');
    fixture.detectChanges();
    expect(count(fixture.nativeElement)).toEqual({ selects: 4, switches: 2 });
  });
});
