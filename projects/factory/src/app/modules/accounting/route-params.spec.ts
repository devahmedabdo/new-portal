import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { EMPTY, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import {
  AccountingReportsApi,
  AccountsApi,
  FiscalYearsApi,
} from './data-access/accounting.api';
import { FiscalYearOverviewPage } from './fiscal-years/fiscal-year-overview-page';
import { AccountLedgerPage } from './reports/account-ledger-page';

/**
 * A screen opened by URL must ask its endpoint for the id that is IN the URL.
 *
 * Both of these first read the route through `input.required`, which cannot
 * work here: this app's `provideRouter` has no `withComponentInputBinding()`, so
 * a route param never reaches an `input()`. The component rendered with the
 * input unset, `input.required` threw NG0950, and the screen was blank — no
 * request, no error banner, nothing to read.
 *
 * That is the same failure the employee profile tabs hit
 * (`tab-loads-after-input.spec.ts`), from the other direction: there the input
 * was read too early, here it was never set at all. Both are silent, both are
 * "the page does nothing", and neither is visible to the compiler.
 *
 * So what is asserted is narrow and is exactly what broke: given a route, each
 * page calls its API with the id from that route. Every stub returns `EMPTY`, so
 * nothing renders past its loading state — this is a spec about wiring, not
 * markup.
 */
const ACCOUNT_ID = '6a96def2d25a00135b413d96';
const YEAR_ID = '6a96a858607b560d54712e4d';

/** A route with fixed params, in the shape `ActivatedRoute` exposes them. */
function routeStub(params: Record<string, string>, query: Record<string, string> = {}) {
  const map = (source: Record<string, string>) => ({
    get: (key: string) => source[key] ?? null,
  });
  return {
    paramMap: of(map(params)),
    queryParamMap: of(map(query)),
    snapshot: { paramMap: map(params), queryParamMap: map(query) },
  };
}

interface Probe {
  name: string;
  component: Type<unknown>;
  params: Record<string, string>;
  query?: Record<string, string>;
  /** The API the page must call, and the method the id has to reach. */
  api: unknown;
  method: string;
  expected: string;
  extras?: { provide: unknown; useValue: unknown }[];
}

const PROBES: Probe[] = [
  {
    name: 'the fiscal year overview asks for the year in its URL',
    component: FiscalYearOverviewPage,
    params: { id: YEAR_ID },
    api: FiscalYearsApi,
    method: 'overview',
    expected: YEAR_ID,
  },
  {
    name: 'the account ledger asks for the account in its URL',
    component: AccountLedgerPage,
    params: { accountId: ACCOUNT_ID },
    query: { from: '2026-03-01' },
    api: AccountingReportsApi,
    method: 'ledger',
    expected: ACCOUNT_ID,
    // The ledger also fills an account picker, which is not what is under test.
    extras: [{ provide: AccountsApi, useValue: { lookup: () => EMPTY } }],
  },
];

describe('screens opened by URL', () => {
  for (const probe of PROBES) {
    it(probe.name, () => {
      const calledWith: unknown[] = [];
      const stub = {
        [probe.method]: (...args: unknown[]) => {
          calledWith.push(args[0]);
          return EMPTY;
        },
      };

      TestBed.configureTestingModule({
        imports: [
          probe.component,
          TranslocoTestingModule.forRoot({ langs: { ar: {} } }),
        ],
        providers: [
          provideSpaceUiTesting(),
          {
            provide: ActivatedRoute,
            useValue: routeStub(probe.params, probe.query),
          },
          { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
          { provide: ToastService, useValue: { show: () => undefined } },
          { provide: probe.api, useValue: stub },
          ...(probe.extras ?? []),
        ],
      });

      const fixture = TestBed.createComponent(probe.component);
      fixture.detectChanges();

      expect(calledWith[0]).toBe(probe.expected);
    });
  }
});
