import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ageAt, dateOfBirthFor, isoDay } from '@lab-shared/reports';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AgeFields } from './age-fields';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

@Component({
  template: `<form [formGroup]="form"><app-age-fields [control]="form.controls.dateOfBirth" [required]="true" /></form>`,
  imports: [ReactiveFormsModule, AgeFields],
})
class Host {
  readonly form = new FormGroup({
    dateOfBirth: new FormControl('', { nonNullable: true, validators: Validators.required }),
  });
}

type Boxes = { age: FormGroup };

function render(dateOfBirth = '') {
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
    ] as never[],
  });
  const fixture = TestBed.createComponent(Host);
  const control = fixture.componentInstance.form.controls.dateOfBirth;
  control.setValue(dateOfBirth);
  fixture.detectChanges();
  const boxes = fixture.debugElement.query(By.directive(AgeFields)).componentInstance as unknown as Boxes;
  return { fixture, control, boxes, host: fixture.nativeElement as HTMLElement };
}

/**
 * The age boxes and the date picker, kept in step. Rendered, because the boxes
 * are a form of their own inside the page's form — the kind of nesting that
 * compiles and then renders nothing.
 */
describe('the age fields', () => {
  it('renders three age boxes beside the date picker', () => {
    const { host } = render();
    expect(host.querySelectorAll('[data-age-fields] sa-control').length).toBe(3);
    expect(host.querySelector('sa-datepicker[data-date-of-birth]')).not.toBeNull();
  });

  it('writes the date of birth a typed age stands for, and leaves the form changed', () => {
    const { control, boxes } = render();
    boxes.age.setValue({ years: '36', months: '4', days: '1' });
    expect(control.value).toBe(isoDay(dateOfBirthFor({ years: 36, months: 4, days: 1 })!));
    expect(control.dirty).toBe(true);
  });

  it('takes an age typed into a box', async () => {
    const { fixture, control, host } = render();
    const years = host.querySelector('[data-age-fields] sa-control')!.querySelector('input') as HTMLInputElement;
    years.value = '30';
    years.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(control.value).toBe(isoDay(dateOfBirthFor({ years: 30 })!));
  });

  it('fills the age in from a date of birth loaded or picked, and empties it when the date is cleared', () => {
    const { control, boxes, host } = render('1990-05-14');
    const age = ageAt('1990-05-14')!;
    expect(boxes.age.getRawValue()).toEqual({
      years: String(age.years),
      months: String(age.months),
      days: String(age.days),
    });
    // And shows it: the boxes are OnPush, written outside any template event.
    const years = host.querySelector('[data-age-fields] sa-control')!.querySelector('input') as HTMLInputElement;
    expect(years.value).toBe(String(age.years));

    control.setValue('');
    expect(boxes.age.getRawValue()).toEqual({ years: '', months: '', days: '' });
  });

  it('moves nothing while a box is out of range, and clears the date once every box is blank', () => {
    const { control, boxes } = render('1990-05-14');
    boxes.age.patchValue({ months: '14' });
    expect(control.value).toBe('1990-05-14');

    boxes.age.setValue({ years: '', months: '', days: '' });
    expect(control.value).toBe('');
  });
});
