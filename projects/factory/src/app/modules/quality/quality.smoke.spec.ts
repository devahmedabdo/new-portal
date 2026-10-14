import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { QualityInspectionFormModal } from './quality-inspections/quality-inspection-form-modal';
import { QualityInspectionsPage } from './quality-inspections/quality-inspections-page';
import { QualitySettingsPage } from './quality-settings/quality-settings-page';
import {
  decisionContradictsReadings,
  evaluateLine,
  lineBoundLabel,
  overallResultOf,
} from './data-access/quality.models';

/**
 * The quality screens render, and the two rules the UI mirrors are right.
 *
 * The rendering half is the check that would have caught
 * `formControlName="name.ar"` before a user did; the arithmetic half matters
 * because this module's whole point is that a reading is judged against the
 * bound it was TAKEN against, and a client that judged it differently from the
 * server would show a verdict the certificate contradicts.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function providers(extra: unknown[] = []) {
  return [
    provideZonelessChangeDetection(),
    ...provideSpaceUiTesting(),
    provideTransloco({
      config: {
        availableLangs: ['ar', 'en'],
        defaultLang: 'ar',
        reRenderOnLangChange: false,
      },
      loader: EchoLoader,
    }),
    provideHttpClient(),
    provideHttpClientTesting(),
    provideRouter([]),
    ...extra,
  ] as any[];
}

function openModal(modal: Type<unknown>, data: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: providers([
      { provide: DIALOG_DATA, useValue: { value: 'new', ...data } },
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
    ]),
  });
  const fixture = TestBed.createComponent(modal);
  fixture.detectChanges();
  return fixture;
}

function renderPage(page: Type<unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers() });
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

describe('quality screens render', () => {
  it('the inspection log renders', () => {
    const fixture = renderPage(QualityInspectionsPage);
    expect(fixture.nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the settings screen renders', () => {
    const fixture = renderPage(QualitySettingsPage);
    expect(fixture.nativeElement.childElementCount).toBeGreaterThan(0);
  });

  /**
   * The dialog opens the sheet against a reel and nothing more.
   *
   * `createQualityInspectionSchema` makes `lines` OPTIONAL, and that is not an
   * oversight: the readings arrive one instrument at a time over the hour that
   * follows, and they are recorded on the sheet's own page.
   */
  it('the bench sheet opens against a reel, without the readings', () => {
    const fixture = openModal(QualityInspectionFormModal);
    const form = (fixture.componentInstance as any).form;
    expect(form.get('lotId')).toBeTruthy();
    expect(form.get('lines')).toBeNull();
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('a lot passed in is pre-selected', () => {
    const fixture = openModal(QualityInspectionFormModal, {
      lotId: '6a93000000000000000000bb',
    });
    expect(
      (fixture.componentInstance as any).form.get('lotId')?.value,
    ).toBe('6a93000000000000000000bb');
  });
});

describe('the verdict mirrors the server', () => {
  it('judges each mode from the bounds on the LINE', () => {
    expect(
      evaluateLine({ value: 148, toleranceMode: 'symmetric', target: 140, tolerance: 5 }),
    ).toBe('fail');
    expect(
      evaluateLine({ value: 143, toleranceMode: 'symmetric', target: 140, tolerance: 5 }),
    ).toBe('pass');
    expect(evaluateLine({ value: 7, toleranceMode: 'range', minValue: 6, maxValue: 9 })).toBe(
      'pass',
    );
    expect(evaluateLine({ value: 5, toleranceMode: 'range', minValue: 6, maxValue: 9 })).toBe(
      'fail',
    );
    expect(evaluateLine({ value: 25, toleranceMode: 'minimum', minValue: 22 })).toBe('pass');
    expect(evaluateLine({ value: 20, toleranceMode: 'minimum', minValue: 22 })).toBe('fail');
    expect(evaluateLine({ value: 8, toleranceMode: 'maximum', maxValue: 12 })).toBe('pass');
    expect(evaluateLine({ value: 14, toleranceMode: 'maximum', maxValue: 12 })).toBe('fail');
  });

  it('reads exactly on the boundary as a pass', () => {
    // The comparison is inclusive on the server. A reel exactly on its limit is
    // in specification, and an off-by-one here would fail a good reel.
    expect(
      evaluateLine({ value: 145, toleranceMode: 'symmetric', target: 140, tolerance: 5 }),
    ).toBe('pass');
    expect(evaluateLine({ value: 9, toleranceMode: 'range', minValue: 6, maxValue: 9 })).toBe(
      'pass',
    );
  });

  it('passes a bound the mode never filled in, rather than failing it', () => {
    // A parameter with no bounds is a check that cannot fail — the manufacturing
    // screen flags that as a defect. Judging a reading against nothing must not
    // condemn the reel.
    expect(evaluateLine({ value: 999, toleranceMode: 'minimum' })).toBe('pass');
    expect(evaluateLine({ value: 999, toleranceMode: 'range', minValue: 6 })).toBe('pass');
  });

  it('fails a whole sheet if any single reading fails', () => {
    const lines: any[] = [
      { value: 7, toleranceMode: 'range', minValue: 6, maxValue: 9, wasRequired: true },
      { value: 148, toleranceMode: 'symmetric', target: 140, tolerance: 5, wasRequired: true },
    ];
    expect(overallResultOf(lines)).toBe('fail');
    expect(overallResultOf([lines[0]])).toBe('pass');
  });

  it('prints the bound from the SNAPSHOT, not from a parameter', () => {
    expect(
      lineBoundLabel({
        toleranceMode: 'symmetric',
        target: 140,
        tolerance: 5,
        unit: 'gsm',
      } as any),
    ).toBe('140 ± 5 gsm');
    expect(
      lineBoundLabel({ toleranceMode: 'range', minValue: 6, maxValue: 9, unit: '%' } as any),
    ).toBe('6 – 9 %');
  });
});

describe('the concession rule', () => {
  it('demands a reason only when the decision contradicts the readings', () => {
    expect(decisionContradictsReadings('fail', 'approved')).toBe(true);
    expect(decisionContradictsReadings('pass', 'rejected')).toBe(true);
    // Agreeing with the readings needs no words.
    expect(decisionContradictsReadings('pass', 'approved')).toBe(false);
    expect(decisionContradictsReadings('fail', 'rejected')).toBe(false);
  });

  it('treats a hold as agreeing with either verdict', () => {
    // Quarantining is never a contradiction: it is the inspector declining to
    // decide, which needs no justification against the numbers.
    expect(decisionContradictsReadings('fail', 'quarantined')).toBe(false);
    expect(decisionContradictsReadings('pass', 'quarantined')).toBe(false);
  });

  it('asks for nothing before a decision is picked', () => {
    expect(decisionContradictsReadings('fail', null)).toBe(false);
  });
});
