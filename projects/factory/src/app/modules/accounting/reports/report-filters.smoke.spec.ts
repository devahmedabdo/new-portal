import { DecimalPipe } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AccountingReportsApi, AccountsApi } from '../data-access/accounting.api';
import { AccountLedgerPage } from './account-ledger-page';
import { BalanceSheetPage } from './balance-sheet-page';
import { IncomeStatementPage } from './income-statement-page';
import { TrialBalancePage } from './trial-balance-page';

/**
 * The financial reports share ONE filter shape.
 *
 * Each had grown its own: a hand-rolled `<form class="flex flex-wrap ...">`, a
 * `from` and a `to` picker side by side, and loose Apply/Clear buttons in the
 * same row as everything else. Three of them are now `<app-filter-panel>` with a
 * single range control; the balance sheet keeps a single date because it is a
 * position AS AT a moment rather than a movement over a period.
 *
 * What this spec is really guarding is the range CONTROL. Two pickers let the
 * period be half-set — a `from` with no `to` — which is the state that made
 * "from is after to" something every one of these screens had to think about.
 * One control writes both keys together or neither.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const EMPTY_REPORT = {
  rows: [],
  totals: { debit: 0, credit: 0, difference: 0 },
  revenue: { rows: [], total: 0 },
  expenses: { rows: [], total: 0 },
  netProfit: 0,
  assets: { rows: [], total: 0 },
  liabilities: { rows: [], total: 0 },
  equity: { rows: [], total: 0 },
  openingBalance: 0,
  closingBalance: 0,
  // The ledger's header prints the account it is OF, so a fixture without one
  // throws before any filter is reached.
  account: { _id: 'a1', code: '1000', name: { ar: 'Cash', en: 'Cash' } },
  totalDebit: 0,
  totalCredit: 0,
  // The ledger prints an opening and a closing row around its lines.
  opening: { balance: 0, debit: 0, credit: 0 },
  closing: { balance: 0, debit: 0, credit: 0 },
};

function render(page: Type<unknown>, params: Record<string, string> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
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
      // `<app-chart>` injects it as a SERVICE to format its axis, so a pipe in
      // a component's imports is not enough here.
      DecimalPipe,
      {
        provide: ActivatedRoute,
        useValue: {
          paramMap: of(convertToParamMap(params)),
          queryParamMap: of(convertToParamMap({})),
        },
      },
      {
        provide: AccountingReportsApi,
        useValue: {
          trialBalance: () => of(EMPTY_REPORT),
          incomeStatement: () => of(EMPTY_REPORT),
          balanceSheet: () => of(EMPTY_REPORT),
          ledger: () => of(EMPTY_REPORT),
        },
      },
      { provide: AccountsApi, useValue: { lookup: () => of([]) } },
    ] as any[],
  });

  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

const RANGE_REPORTS: [string, Type<unknown>, Record<string, string>][] = [
  ['the trial balance', TrialBalancePage, {}],
  ['the income statement', IncomeStatementPage, {}],
  ['the account ledger', AccountLedgerPage, { accountId: 'a1' }],
];

describe('the financial reports share one filter shape', () => {
  for (const [name, page, params] of RANGE_REPORTS) {
    it(`${name} filters through the shared panel`, () => {
      const el = render(page, params).nativeElement as HTMLElement;

      expect(el.querySelector('app-filter-panel')).not.toBeNull();
      // The hand-rolled row it replaced had no panel at all.
      expect(el.querySelectorAll('app-filter-panel').length).toBe(1);
    });

    it(`${name} asks for the period as ONE control`, () => {
      const el = render(page, params).nativeElement as HTMLElement;

      expect(el.querySelector('[formcontrolname="range"]')).not.toBeNull();
      // The pair that allowed a half-set period.
      expect(el.querySelector('[formcontrolname="from"]')).toBeNull();
      expect(el.querySelector('[formcontrolname="to"]')).toBeNull();
    });
  }

  it('the balance sheet keeps a single date, because it is a position', () => {
    /*
     * Not an oversight. A balance sheet is drawn AS AT a moment — "what did we
     * own on the 30th" — and giving it a range would invite somebody to ask for
     * the assets "between March and June", which is not a question that has an
     * answer.
     */
    const el = render(BalanceSheetPage).nativeElement as HTMLElement;

    expect(el.querySelector('[formcontrolname="asAt"]')).not.toBeNull();
    expect(el.querySelector('[formcontrolname="range"]')).toBeNull();
  });
});

describe('the filter badge follows the form', () => {
  it('counts a range as one decision, and follows a change', () => {
    /*
     * `applied()` reads a signal mirrored from `valueChanges`, not
     * `getRawValue()` — that call is not a signal read, so a computed over it
     * memoises on nothing and the badge shows the count the page opened with
     * for ever. The same stale-computed shape that hid the exchange-rate field
     * on the purchase invoice.
     *
     * And a range counts as ONE: it is one control and one decision, so a
     * single click on "this month" must not make the badge read 2.
     */
    const fixture = render(TrialBalancePage);
    const component = fixture.componentInstance as any;

    expect(component.applied()).toBe(0);

    component.filters.get('range').setValue({ from: '2026-01-01', to: '2026-03-31' });
    fixture.detectChanges();
    expect(component.applied()).toBe(1);

    component.filters.get('departmentId').setValue('d1');
    fixture.detectChanges();
    expect(component.applied()).toBe(2);
  });
});
