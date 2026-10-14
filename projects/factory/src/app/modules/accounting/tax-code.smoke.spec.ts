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
import { TaxCodesPage } from './tax-codes/tax-codes-page';
import { TaxCodeFormModal } from './tax-codes/tax-code-form-modal';
import { TaxCodeLookup, codesForSide, taxOf } from './data-access/tax-code.models';

/**
 * The tax-code screens render, and the two rules the catalogue turns on hold.
 *
 * The rendering half is what catches a bad `formControlName` before a user
 * does — a dotted one compiles, then throws while rendering and leaves an
 * empty dialog, which is the hardest failure to diagnose from a screenshot.
 *
 * The arithmetic half pins `subtotal × rate ÷ 100` against the exact figures
 * that go wrong quietly: the half-way rounding case, and zero.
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

const code = (
  _id: string,
  appliesTo: TaxCodeLookup['appliesTo'],
  rate = 14,
): TaxCodeLookup => ({ _id, label: _id, rate, appliesTo });

describe('tax-code screens render', () => {
  it('renders the tax-codes list', () => {
    expect(renderPage(TaxCodesPage)).toBeTruthy();
  });

  it('opens the tax-code form on a new row', () => {
    expect(openModal(TaxCodeFormModal)).toBeTruthy();
  });
});

describe('the tax arithmetic mirrors the server', () => {
  it('computes 14% of 1,000 as 140', () => {
    expect(taxOf(1000, 14)).toBe(140);
  });

  it('MULTIPLIES before dividing', () => {
    /*
     * The half-way case, and the reason the expression is written the way it
     * is. `1150 * (5 / 100)` is `57.499999999999996` in binary floating point,
     * which rounds DOWN to 57.49; multiplying first gives 57.5.
     */
    expect(taxOf(1150, 5)).toBe(57.5);
  });

  it('rounds to two places, so an invoice total is clean', () => {
    // A tax carrying six decimals makes `subtotal + tax` disagree with the
    // printed figure by fractions of a piastre.
    expect(taxOf(333.33, 14)).toBe(46.67);
  });

  it('a zero rate is ZERO, not "no tax computed"', () => {
    /*
     * A zero-rated export must produce a real, stated zero. If this ever
     * returned `NaN` or fell back to an old figure, an export would silently
     * carry the previous invoice's tax.
     */
    expect(taxOf(5000, 0)).toBe(0);
  });

  it('survives a blank subtotal without producing NaN', () => {
    expect(taxOf(NaN as unknown as number, 14)).toBe(0);
    expect(taxOf(1000, undefined as unknown as number)).toBe(0);
  });
});

describe('a code is offered on the side it belongs to', () => {
  const rows = [
    code('vat', 'both'),
    code('export', 'sales', 0),
    code('import', 'purchase'),
  ];

  it('offers sales codes AND both on a customer invoice', () => {
    expect(codesForSide(rows, 'sales').map((row) => row._id)).toEqual([
      'vat',
      'export',
    ]);
  });

  it('offers purchase codes AND both on a supplier invoice', () => {
    expect(codesForSide(rows, 'purchase').map((row) => row._id)).toEqual([
      'vat',
      'import',
    ]);
  });

  it('never offers a zero-rated EXPORT on a purchase invoice', () => {
    /*
     * The whole reason `appliesTo` exists. An export is zero-rated on the way
     * out and means nothing on the way in — the server refuses it with
     * `taxCodeDirection`, and a choice that can only be a mistake should not
     * be offered in the first place.
     */
    expect(codesForSide(rows, 'purchase').map((row) => row._id)).not.toContain(
      'export',
    );
  });

  it('treats a row with no side at all as usable on both', () => {
    // A row written before `appliesTo` existed must not vanish from every
    // picker at once.
    const legacy = [{ _id: 'old', label: 'old', rate: 14 } as TaxCodeLookup];
    expect(codesForSide(legacy, 'sales')).toHaveLength(1);
    expect(codesForSide(legacy, 'purchase')).toHaveLength(1);
  });
});
