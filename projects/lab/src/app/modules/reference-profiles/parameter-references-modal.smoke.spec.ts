import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { referencesOf } from './data-access/reference-profiles.api';
import { ParameterReferencesModal } from './parameter-references-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const GLUCOSE = {
  profile: { _id: 'prof1', code: 'ADULT', name: { ar: 'بالغ', en: 'Adult' }, conditions: {}, isActive: true },
  displayText: 'Normal 70 - 109\nPrediabetic: 110 - 126\nDiabetic: > 126',
};
const HAEMOGLOBIN = {
  profile: { _id: 'prof2', code: 'F', name: { ar: 'أنثى', en: 'Female' }, conditions: { gender: 'female' }, isActive: true },
  normalFrom: 12,
  normalTo: 15,
};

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
      { provide: DIALOG_DATA, useValue: { parameterId: 'param1', parameterLabel: 'Glucose · GLU', unit: 'mg/dL' } },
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
  const fixture = TestBed.createComponent(ParameterReferencesModal);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController) };
}

function answer(body: object) {
  const { fixture, http } = render();
  http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/reference-profiles/parameters/param1')).flush(body);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const rows = (host: HTMLElement) => host.querySelectorAll('tbody tr');

/**
 * The server answers `{ parameter, references }`, and the client used to read
 * that envelope AS the list: no `length` on it, so the modal showed neither the
 * rows nor the "still on the old ranges" notice — a parameter with every
 * reference configured looked like one with none.
 */
describe("a parameter's reference values", () => {
  it('lists the references out of the envelope the server sends', () => {
    const host = answer({ parameter: 'param1', references: [GLUCOSE, HAEMOGLOBIN] });

    expect(rows(host)).toHaveLength(2);
    expect(host.textContent).toContain('12 – 15');
    // No "legacy ranges" warning over rows that are plainly there.
    expect(host.querySelector('sa-alert[color="warning"]')).toBeNull();
  });

  it('shows a banded interval on one line in the table', () => {
    const host = answer({ parameter: 'param1', references: [GLUCOSE] });
    expect(rows(host)[0].textContent).toContain('Normal 70 - 109 / Prediabetic: 110 - 126 / Diabetic: > 126');
  });

  it('still says so when the parameter has no references at all', () => {
    const host = answer({ parameter: 'param1', references: [] });
    expect(rows(host)).toHaveLength(0);
    expect(host.querySelector('sa-alert[color="warning"]')).not.toBeNull();
  });

  it('accepts a bare array too', () => {
    expect(referencesOf([GLUCOSE] as never)).toHaveLength(1);
    expect(referencesOf({ parameter: 'p', references: [GLUCOSE, HAEMOGLOBIN] } as never)).toHaveLength(2);
    expect(referencesOf(null)).toEqual([]);
  });
});
