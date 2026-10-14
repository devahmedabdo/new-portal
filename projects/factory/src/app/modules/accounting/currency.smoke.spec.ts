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
import { CurrenciesPage } from './currencies/currencies-page';
import { CurrencyFormModal } from './currencies/currency-form-modal';
import { ExchangeRatesPage } from './exchange-rates/exchange-rates-page';
import { ManualRateModal } from './exchange-rates/manual-rate-modal';
import { toBaseAmount } from './data-access/currency.models';

/**
 * The currency screens render, and the one piece of arithmetic they mirror is
 * the server's.
 *
 * The rendering half is the check that catches a bad `formControlName` before a
 * user does. The arithmetic half guards the single rule this whole feature turns
 * on: **`base = foreign × rate`, never divided.** Inverting it is the commonest
 * way a multi-currency module goes wrong and it is invisible — 1,000 at 51
 * becomes 19.61 instead of 51,000, and the arithmetic still looks like
 * arithmetic.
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

describe('currency screens render', () => {
  it('renders the currencies list', () => {
    expect(renderPage(CurrenciesPage)).toBeTruthy();
  });

  it('renders the exchange-rates list', () => {
    expect(renderPage(ExchangeRatesPage)).toBeTruthy();
  });

  it('opens the currency form', () => {
    expect(openModal(CurrencyFormModal)).toBeTruthy();
  });

  it('opens the manual-rate form', () => {
    expect(openModal(ManualRateModal)).toBeTruthy();
  });
});

describe('the conversion direction', () => {
  it('MULTIPLIES: 1,000 USD at 51.1111 is 51,111.10 EGP', () => {
    // Not 19.57. The inversion is the commonest multi-currency bug and the
    // result is plausible on its own — only the magnitude gives it away.
    expect(toBaseAmount(1000, 51.1111)).toBe(51111.1);
  });

  it('is nothing like the divided figure', () => {
    const multiplied = toBaseAmount(1000, 51.1111);
    const divided = 1000 / 51.1111;
    expect(multiplied).toBeGreaterThan(divided * 100);
  });

  it('rounds to the base currency decimals, so a journal line is clean', () => {
    // A line carrying eight decimal places makes a trial balance disagree with
    // itself by fractions of a piastre.
    expect(toBaseAmount(3, 51.1111)).toBe(153.33);
    expect(toBaseAmount(3, 51.1111, 4)).toBe(153.3333);
  });

  it('a rate of 1 leaves the amount alone — the EGP identity case', () => {
    // What keeps every ordinary single-currency document working with no rate
    // table at all.
    expect(toBaseAmount(1234.56, 1)).toBe(1234.56);
  });

  it('handles a zero-decimal currency without inventing a fraction', () => {
    expect(toBaseAmount(100, 0.33, 0)).toBe(33);
  });
});
