import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { EMPTY, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ResultsApi } from './data-access/results.api';
import { reviewGroups, VerificationReviewModal, VerificationReviewOutcome } from './verification-review-modal';

/** Keys back as themselves — the render is what is under test, not the copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * A CBC as `GET /results` populates it: one critical value, one merely high,
 * one normal, a picture, and an amendment — everything a supervisor has to see
 * before signing.
 */
export const RESULT_ROW = {
  _id: 'r1',
  visitItem: 'item1',
  status: 'resulted',
  isAmended: true,
  amendmentReason: 'Sample redrawn',
  test: { _id: 't1', name: 'Complete Blood Count', code: 'CBC' },
  patient: { _id: 'p1', name: 'Mona Adel', code: 'P-00042', gender: 'female', dateOfBirth: '1996-04-12' },
  performedBy: { _id: 'u1', username: 'tech1', name: { ar: 'سارة', en: 'Sara' } },
  performedAt: '2026-09-29T07:15:00.000Z',
  notes: 'Slightly haemolysed',
  items: [
    { parameter: 'hgb', value: '6.1', numericValue: 6.1, flag: 'critical_low',
      referenceRange: { normalFrom: 12, normalTo: 15, criticalLow: 7 } },
    { parameter: 'wbc', value: '12.4', numericValue: 12.4, flag: 'high',
      referenceRange: { normalFrom: 4, normalTo: 11 } },
    { parameter: 'plt', value: '250', numericValue: 250, flag: 'normal',
      referenceRange: { normalFrom: 150, normalTo: 400 } },
  ],
  images: [{ _id: 'img1', name: 'smear.png', mimeType: 'image/png', size: 120, caption: 'Blood smear ×1000', order: 0 }],
  createdAt: '2026-09-29T07:00:00.000Z',
  updatedAt: '2026-09-29T07:15:00.000Z',
};

function col(id: string, code: string, order: number, extra: Record<string, unknown> = {}) {
  return {
    _id: id,
    code,
    name: code,
    unit: '',
    valueType: 'numeric',
    inputType: 'number',
    options: [],
    references: [],
    interpretation: [],
    order,
    required: false,
    visible: true,
    isCalculated: false,
    interval: null,
    ...extra,
  };
}

const SHEET = {
  visitItem: 'item1',
  context: { gender: 'female', ageDays: 11128 },
  sections: [{ _id: 's1', name: 'Red cells' }],
  parameters: [
    col('hgb', 'HGB', 0, { name: 'Haemoglobin', reportKey: 'HB', unit: 'g/dL', section: 's1' }),
    col('wbc', 'WBC', 1, { name: 'White cells', unit: '10^3/µL' }),
    col('plt', 'PLT', 2, { name: 'Platelets', unit: '10^3/µL' }),
    // Nothing entered for it — the review must say so rather than skip it.
    col('mcv', 'MCV', 3, { name: 'Mean cell volume', unit: 'fL' }),
  ],
};

const PREVIOUS = [
  { date: '2026-03-12T09:00:00.000Z', visitCode: 'V-0101', values: { hgb: { value: '11.2', flag: 'low' } } },
];

function render(data: Record<string, unknown> = { resultId: 'r1', row: RESULT_ROW, hasNext: true }) {
  const closed: (VerificationReviewOutcome | undefined)[] = [];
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
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: DIALOG_DATA, useValue: data },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: (outcome?: VerificationReviewOutcome) => closed.push(outcome),
          closed: EMPTY,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(VerificationReviewModal);
  fixture.detectChanges();
  return { fixture, closed, host: fixture.nativeElement as HTMLElement };
}

/** Answers the three reads the review makes, and the picture's bytes. */
async function answer(fixture: ReturnType<typeof render>['fixture'], result: object = RESULT_ROW) {
  const http = TestBed.inject(HttpTestingController);
  http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/results/r1')).flush(result);
  http.expectOne((req) => req.url.endsWith('/results/visit-items/item1/sheet')).flush(SHEET);
  http.expectOne((req) => req.url.includes('/results/visit-items/item1/previous')).flush(PREVIOUS);
  await fixture.whenStable();
  fixture.detectChanges();
  for (const request of http.match((req) => req.url.includes('/images/'))) {
    request.flush(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
  }
  await fixture.whenStable();
  fixture.detectChanges();
  return http;
}

type ReviewInternals = {
  saving: () => boolean;
  note: { set(value: string): void };
  verify(next: boolean): void;
};

describe('the verification review renders', () => {
  it('shows whose result and which analysis at once, from the queue’s row', () => {
    const { host } = render();
    expect(host.querySelector('[data-review-patient]')!.textContent).toContain('Mona Adel');
    expect(host.querySelector('[data-review-test]')!.textContent).toContain('Complete Blood Count');
    expect(host.textContent).toContain('P-00042');
    expect(host.textContent).toContain('CBC');
  });

  it('renders when opened by link, with no row to start from', async () => {
    const { fixture, host } = render({ resultId: 'r1', row: null });
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith('/results/r1')).flush(RESULT_ROW);
    await fixture.whenStable();
    // The sheet and earlier values are keyed by the item the fresh read names.
    http.expectOne((req) => req.url.endsWith('/visit-items/item1/sheet')).flush(SHEET);
    http.expectOne((req) => req.url.includes('/visit-items/item1/previous')).flush(PREVIOUS);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelector('[data-review-patient]')!.textContent).toContain('Mona Adel');
    expect(host.querySelectorAll('[data-review-line]')).toHaveLength(4);
  });

  it('draws every reading with its unit, flag, the interval it was judged against and earlier values', async () => {
    const { fixture, host } = render();
    await answer(fixture);

    const lines = [...host.querySelectorAll('[data-review-line]')];
    expect(lines).toHaveLength(4);
    const line = (name: string) => lines.find((row) => row.textContent!.includes(name))!;

    // The report's short key, with the full name under it.
    const hgb = line('Haemoglobin');
    expect(hgb.textContent).toContain('HB');
    expect(hgb.textContent).toContain('6.1');
    expect(hgb.textContent).toContain('g/dL');
    expect(hgb.textContent).toContain('12 – 15');
    expect(hgb.textContent).toContain('11.2'); // earlier value
    // A critical line is marked as one; a merely high one is not.
    expect(hgb.className).toContain('bg-error-50');
    expect(line('White cells').className).not.toContain('bg-error-50');
    expect(line('White cells').textContent).toContain('lis.flag.high');
    // The section heading the report prints it under.
    expect(host.querySelector('[data-review-section]')!.textContent).toContain('Red cells');
    // Nothing entered is SAID, not skipped.
    expect(line('Mean cell volume').textContent).toContain('lis.results.queue.review.notEntered');
    expect(host.querySelector('[data-review-blank]')).not.toBeNull();

    // The critical banner, the amendment and its reason, the picture.
    expect(host.querySelector('[data-review-critical]')).not.toBeNull();
    expect(host.querySelector('[data-review-amended]')!.textContent).toContain('amendmentReason');
    expect(host.querySelector('[data-review-images]')!.textContent).toContain('Blood smear ×1000');

    expect(host.textContent).not.toContain('[object Object]');
  });

  it('keeps the review usable when earlier values fail to load', async () => {
    const { fixture, host } = render();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith('/results/r1')).flush(RESULT_ROW);
    http.expectOne((req) => req.url.endsWith('/sheet')).flush(SHEET);
    http.expectOne((req) => req.url.includes('/previous')).flush('boom', { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelector('[data-review-previous-failed]')).not.toBeNull();
    expect(host.querySelectorAll('[data-review-line]')).toHaveLength(4);
    expect(host.querySelector('[data-review-verify]')).not.toBeNull();
  });
});

describe('signing from the review', () => {
  it('verifies with an empty body when the note is untouched, spinning meanwhile, and closes', async () => {
    const { fixture, closed } = render();
    const http = await answer(fixture);

    const modal = fixture.componentInstance as unknown as ReviewInternals;
    modal.verify(false);
    expect(modal.saving()).toBe(true);

    const request = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/results/r1/verify'));
    expect(request.request.body).toEqual({});
    request.flush({ ...RESULT_ROW, status: 'verified' });
    await fixture.whenStable();

    expect(closed).toEqual([{ verified: true, next: false }]);
  });

  it('sends a corrected note, and asks for the next row when told to', async () => {
    const { fixture, closed } = render();
    const http = await answer(fixture);

    const modal = fixture.componentInstance as unknown as ReviewInternals;
    modal.note.set('Haemolysed — repeat advised');
    modal.verify(true);

    const request = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/verify'));
    expect(request.request.body).toEqual({ notes: 'Haemolysed — repeat advised' });
    request.flush({ ...RESULT_ROW, status: 'verified' });
    await fixture.whenStable();

    expect(closed).toEqual([{ verified: true, next: true }]);
  });

  it('shows the server’s refusal beside the button and stays open', async () => {
    const { fixture, closed, host } = render();
    await answer(fixture);

    const api = TestBed.inject(ResultsApi);
    vi.spyOn(api, 'verify').mockReturnValue(throwError(() => new ApiError('Result already verified', 400)));
    (fixture.componentInstance as unknown as ReviewInternals).verify(false);
    fixture.detectChanges();

    expect(host.querySelector('[data-review-error]')!.textContent).toContain('Result already verified');
    expect(closed).toHaveLength(0);
  });

  it('puts a message about the note under the note field', async () => {
    const { fixture, host } = render();
    await answer(fixture);

    const api = TestBed.inject(ResultsApi);
    vi.spyOn(api, 'verify').mockReturnValue(
      throwError(() => new ApiValidationError('Invalid', { notes: ['Too long'] })),
    );
    const modal = fixture.componentInstance as unknown as ReviewInternals;
    modal.note.set('x'.repeat(10));
    modal.verify(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelector('[data-review-note-field]')!.textContent).toContain('Too long');
    expect(host.querySelector('[data-review-error]')).toBeNull();
  });

  it('offers no sign-off for a result that is already verified', async () => {
    const verified = { ...RESULT_ROW, status: 'verified', verifiedBy: { _id: 'u2', username: 'sup' } };
    const { fixture, host } = render({ resultId: 'r1', row: verified });
    await answer(fixture, verified);

    expect(host.querySelector('[data-review-not-verifiable]')).not.toBeNull();
    expect(host.querySelector('[data-review-verify]')).toBeNull();
  });
});

describe('a result an analyser entered', () => {
  const FROM_ANALYSER = {
    ...RESULT_ROW,
    performedBy: null,
    entrySource: { kind: 'instrument', instrument: 'i1', instrumentName: 'Sysmex XN-1000' },
    items: RESULT_ROW.items.map((item) => (item.parameter === 'wbc' ? { ...item, instrumentFlags: ['H', 'W'] } : item)),
  };

  it('says the analyser entered it, and shows the analyser flags beside the value', async () => {
    const { fixture, host } = render({ resultId: 'r1', row: FROM_ANALYSER, hasNext: false });
    await answer(fixture, FROM_ANALYSER);

    expect(host.querySelector('[data-review-instrument]')!.textContent).toContain('lis.results.fromAnalyser');
    const flags = [...host.querySelectorAll('[data-review-instrument-flags]')];
    expect(flags).toHaveLength(1);
    expect(flags[0].textContent).toBe('H W');
    expect(flags[0].closest('[data-review-line]')!.textContent).toContain('12.4');
  });

  it('says nothing of an analyser on a typed result', async () => {
    const { fixture, host } = render();
    await answer(fixture);
    expect(host.querySelector('[data-review-instrument]')).toBeNull();
    expect(host.querySelector('[data-review-instrument-flags]')).toBeNull();
  });
});

describe('a unit or a range typed for one result', () => {
  const sheet = {
    visitItem: 'item1',
    parameters: [
      { _id: 'glu', code: 'GLU', name: 'GLU', unit: 'mg/dL', order: 0, valueType: 'numeric', inputType: 'number', options: [], references: [], interpretation: [], interval: null },
      { _id: 'urea', code: 'UREA', name: 'UREA', unit: 'mg/dL', order: 1, valueType: 'numeric', inputType: 'number', options: [], references: [], interpretation: [], interval: null },
    ],
  } as unknown as Parameters<typeof reviewGroups>[1];

  it('reads in its own unit, and both are marked for the person signing', () => {
    const result = {
      items: [
        { parameter: 'glu', value: '5.5', flag: 'normal', unit: 'mmol/L', referenceRange: { source: 'custom', normalFrom: 3.9, normalTo: 6.1 } },
        { parameter: 'urea', value: '30', flag: 'normal', referenceRange: { source: 'profile', normalFrom: 15, normalTo: 45 } },
      ],
    } as unknown as Parameters<typeof reviewGroups>[0];

    const [glucose, urea] = reviewGroups(result, sheet, null, (value) => String(value)).flatMap((group) => group.lines);
    expect(glucose).toMatchObject({ unit: 'mmol/L', customUnit: true, customRange: true });
    expect(glucose.range).toContain('3.9');
    expect(urea).toMatchObject({ unit: 'mg/dL', customUnit: false, customRange: false });
  });
});

/** A culture is signed like any result — so the verifier reads what grew and every S / I / R first. */
describe('a culture in the verification review', () => {
  it('shows what grew, each organism with its count, and an answer per antibiotic', async () => {
    const { fixture, host } = render();
    await answer(fixture, {
      ...RESULT_ROW,
      items: [],
      culture: {
        growth: 'growth',
        isolates: [
          {
            organism: { code: 'ECOLI', name: 'Escherichia coli' },
            count: '>100,000 CFU/mL',
            antibiotics: [
              { name: 'Nitrofurantoin', result: 'S' },
              { name: 'Ciprofloxacin', result: 'R', mic: '>4' },
            ],
          },
        ],
      },
    });
    const culture = host.querySelector('[data-review-culture]')!;
    expect(culture.textContent).toContain('lis.culture.growth.growth');
    expect(culture.querySelector('[data-review-isolate]')!.textContent).toContain('Escherichia coli');
    expect(culture.textContent).toContain('>100,000 CFU/mL');
    const answers = [...culture.querySelectorAll('[data-review-susceptibility]')].map((el) => el.getAttribute('data-review-susceptibility'));
    expect(answers).toEqual(['S', 'R']);
    expect(culture.textContent).toContain('MIC >4');
    // No parameters of its own is not "nothing entered".
    expect(host.textContent).not.toContain('lis.results.noParameters');
  });
});
