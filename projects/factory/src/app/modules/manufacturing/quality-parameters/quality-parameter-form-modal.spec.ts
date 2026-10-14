import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { QualityParametersApi } from '../data-access/manufacturing.api';
import { QualityParameterFormModal } from './quality-parameter-form-modal';

/**
 * Does the tolerance mode actually decide which bounds are required?
 *
 * ## The bug this pins
 *
 * `[required]="true"` in the template does two things, and the second is easy to
 * miss: as well as the asterisk it matches Angular's own `RequiredValidator`
 * (`:not([type=checkbox])[required][formControlName]`), which puts a real
 * `Validators.required` on the control.
 *
 * The form opens on `range`, which renders `minValue` AND `maxValue`. Choosing
 * `minimum` hides `maxValue` while it is still empty and still carrying that
 * validator — so Save stayed disabled for ever, and the field responsible was
 * not on screen to fix. Nothing errored and nothing was logged.
 */

/** Keys render as themselves; this spec is about validity, not copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function open(): ComponentFixture<QualityParameterFormModal> {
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
      {
        provide: QualityParametersApi,
        useValue: {
          enums: () => of({ toleranceModes: ['range', 'symmetric', 'minimum', 'maximum'] }),
          get: () => of(null),
          create: (body: unknown) => of(body),
          update: (_id: string, body: unknown) => of(body),
        },
      },
    ],
  });

  const fixture = TestBed.createComponent(QualityParameterFormModal);
  fixture.detectChanges();
  return fixture;
}

describe('quality parameter form — bounds follow the mode', () => {
  let fixture: ComponentFixture<QualityParameterFormModal>;
  let form: FormGroup;

  const named = () => {
    form.get('name.ar')!.setValue('رطوبة');
    form.get('name.en')!.setValue('Moisture');
    fixture.detectChanges();
  };

  const setMode = (mode: string) => {
    form.get('toleranceMode')!.setValue(mode);
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = open();
    form = (fixture.componentInstance as unknown as { form: FormGroup }).form;
    named();
  });

  it('opens on range, needing both ends', () => {
    expect(form.get('toleranceMode')!.value).toBe('range');
    expect(form.get('minValue')!.invalid).toBe(true);
    expect(form.get('maxValue')!.invalid).toBe(true);
    expect(form.valid).toBe(false);
  });

  it('minimum needs ONLY minValue — the hidden maxValue must not block', () => {
    setMode('minimum');
    form.get('minValue')!.setValue(22);
    fixture.detectChanges();

    // The whole bug: maxValue is not rendered, so a validator on it is a block
    // nobody can clear.
    expect(form.get('maxValue')!.errors).toBeNull();
    expect(form.get('maxValue')!.value).toBeNull();
    expect(form.valid).toBe(true);
  });

  it('maximum needs ONLY maxValue', () => {
    setMode('maximum');
    form.get('maxValue')!.setValue(12);
    fixture.detectChanges();

    expect(form.get('minValue')!.errors).toBeNull();
    expect(form.valid).toBe(true);
  });

  it('symmetric needs target and tolerance, not the two ends', () => {
    setMode('symmetric');
    form.get('target')!.setValue(500);
    form.get('tolerance')!.setValue(10);
    fixture.detectChanges();

    expect(form.get('minValue')!.errors).toBeNull();
    expect(form.get('maxValue')!.errors).toBeNull();
    expect(form.valid).toBe(true);
  });

  it('still refuses a mode with its bound left empty', () => {
    // The promise the component's own note makes: a parameter with a mode and
    // no bounds is a test that can never fail, and that must not save.
    setMode('minimum');
    expect(form.get('minValue')!.invalid).toBe(true);
    expect(form.valid).toBe(false);
  });

  it('drops the value of a bound the new mode does not use', () => {
    setMode('range');
    form.get('minValue')!.setValue(6);
    form.get('maxValue')!.setValue(9);
    fixture.detectChanges();

    setMode('minimum');

    // `submit` nulls it anyway; leaving it would make the live preview describe
    // a limit that is not going to be saved.
    expect(form.get('maxValue')!.value).toBeNull();
    expect(form.get('minValue')!.value).toBe(6);
    expect(form.valid).toBe(true);
  });

  it('requires both ends again when the mode goes back to range', () => {
    setMode('minimum');
    form.get('minValue')!.setValue(22);
    fixture.detectChanges();
    expect(form.valid).toBe(true);

    setMode('range');
    expect(form.get('maxValue')!.invalid).toBe(true);
    expect(form.valid).toBe(false);
  });
});
