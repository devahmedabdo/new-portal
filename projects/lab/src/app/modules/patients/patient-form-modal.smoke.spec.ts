import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ageAt, dateOfBirthFor, isoDay } from '@lab-shared/reports';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AgeFields } from '../../shared/age-fields/age-fields';
import { PatientFormModal } from './patient-form-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(value: string) {
  const close = vi.fn();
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
      { provide: DIALOG_DATA, useValue: { value } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close,
          closed: EMPTY,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(PatientFormModal);
  fixture.detectChanges();
  return { fixture, close, http: TestBed.inject(HttpTestingController) };
}

type Modal = {
  form: { get(path: string): { setValue(value: unknown): void } | null };
  store: { save(): void; dirty(): boolean };
};

type Boxes = { age: { setValue(value: unknown): void; getRawValue(): unknown } };

const ageBoxes = (fixture: ComponentFixture<PatientFormModal>) =>
  fixture.debugElement.query(By.directive(AgeFields)).componentInstance as unknown as Boxes;

/** The patient form, rendered — its age block is a form inside the form. */
describe('the patient form', () => {
  it('opens a new patient with the age boxes and the date picker, and saves the date of birth a typed age stands for', async () => {
    const { fixture, http } = render('new');
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('app-age-fields [data-age-fields] sa-control').length).toBe(3);
    expect(host.querySelector('app-age-fields sa-datepicker')).not.toBeNull();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name')?.setValue('Mona Adel');
    modal.form.get('phone')?.setValue('01000000000');
    ageBoxes(fixture).age.setValue({ years: '7', months: '2', days: '' });
    modal.store.save();

    const post = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/patients'));
    expect(post.request.body).toMatchObject({
      name: 'Mona Adel',
      dateOfBirth: isoDay(dateOfBirthFor({ years: 7, months: 2 })!),
    });
    expect(post.request.body).not.toHaveProperty('age');
  });

  it("shows an existing patient's age from the stored date of birth, and opens clean", async () => {
    const { fixture, http } = render('p1');
    http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/patients/p1')).flush({
      _id: 'p1',
      code: 'P-0001',
      name: 'Sara Ali',
      gender: 'female',
      dateOfBirth: '1990-05-14T00:00:00.000Z',
      phone: '01000000000',
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const age = ageAt('1990-05-14')!;
    expect(ageBoxes(fixture).age.getRawValue()).toEqual({
      years: String(age.years),
      months: String(age.months),
      days: String(age.days),
    });
    expect((fixture.componentInstance as unknown as Modal).store.dirty()).toBe(false);
  });
});
