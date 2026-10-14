import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AccountsApi } from '../data-access/accounting.api';
import { ChartOfAccountsPage } from './chart-of-accounts-page';
import { CHART_SEARCH } from './chart-search-adapter';

/**
 * The chart of accounts renders.
 *
 * It is the app's one CSS-grid table rather than a `provideDataTable` list, and
 * its controls are genuinely unlike every other screen's — level pills that each
 * replace the loaded set, a balance AS OF a date rather than a range, a search
 * over a cached list because `/accounts/chart` takes no term. That made it the
 * one screen whose toolbar row had drifted into being hand-rolled, and the two
 * specs beside this one cover pure helpers and would not have noticed.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ROOT = {
  _id: 'a1',
  code: '1000',
  name: { ar: 'Assets', en: 'Assets' },
  accountType: 'asset',
  balance: 500000,
  isActive: true,
  isSystem: false,
  normalBalance: 'debit',
  parentId: null,
  hint: null,
  // `flatten` reads `.length` off this on every node; the endpoint always sends
  // it, so a fixture without it fails in a way the real screen cannot.
  children: [],
};

/** The shape `/accounts/chart` actually returns — one level at a time. */
const CHART = {
  asOfDate: '2026-09-11',
  summary: { roots: [ROOT], difference: 0, isBalanced: true },
  accounts: [ROOT],
};

function render() {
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
      {
        provide: AccountsApi,
        useValue: {
          chart: () => of(CHART),
          // The search matches this cached list, never the chart: the endpoint
          // takes no search term.
          lookup: () => of([ROOT]),
          get: () => of(ROOT),
        },
      },
    ] as any[],
  });

  const fixture = TestBed.createComponent(ChartOfAccountsPage);
  fixture.detectChanges();
  return fixture;
}

describe('the chart of accounts', () => {
  it('renders without throwing', () => {
    expect(render().nativeElement.querySelector('app-toolbar')).not.toBeNull();
  });

  it('puts its controls in the SHARED toolbar, not a hand-rolled row', () => {
    /*
     * `<app-toolbar>` takes its contributed controls `{ optional: true }`, so a
     * page with no `provideDataTable` store behind it — this one — still gets
     * the row and simply contributes nothing to it. Before this, the row was a
     * bare flex wrapper whose spacing had drifted from every other screen's.
     */
    const el = render().nativeElement as HTMLElement;
    const toolbar = el.querySelector('app-toolbar');

    expect(toolbar).not.toBeNull();
    // What is LOADED lives in the start slot: the level pills, each of which
    // replaces the loaded set.
    expect(toolbar!.querySelector('sa-btns-group')).not.toBeNull();

    /*
     * And the search is the TOOLBAR's own item, contributed by
     * `provideChartSearch` — not a bespoke control that merely looks like it.
     * The one it replaced had a fixed width, no expand-on-focus, and filtered
     * the whole cached chart on every keystroke instead of on a debounce.
     */
    expect(toolbar!.querySelector('app-search-item')).not.toBeNull();
    expect(toolbar!.querySelector('sa-control[icon=search]')).toBeNull();

    // What is SHOWN sits in the end slot, on the other side of the row. The
    // filter and display bodies live inside popups and are not in the DOM until
    // one is opened — only their triggers are, which is what is asserted here.
    const end = toolbar!.querySelector('[toolbar-end]');
    expect(end).not.toBeNull();
    expect(end!.querySelector('sa-popup')).not.toBeNull();

    // And the old hand-rolled wrapper is gone rather than nested inside.
    expect(el.querySelectorAll('app-toolbar').length).toBe(1);
  });
  it('the toolbar box actually drives the page', () => {
    /*
     * The wiring, not the markup. `SearchItem` writes the debounced term into
     * the adapter's signal; an `effect` on this page reads it and runs the
     * match over the cached chart. A box that renders but reaches nothing is
     * the failure this catches — and it is exactly what a bespoke control
     * swapped for a shared one can silently become.
     */
    const fixture = render();
    const component = fixture.componentInstance as any;
    const host = fixture.debugElement.injector.get(CHART_SEARCH);

    expect(component.searchResults()).toEqual([]);

    host.setSearch('1000');
    fixture.detectChanges();

    // One hit is focused rather than listed — there is nothing to pick.
    expect(component.focus()?.code ?? component.searchResults()[0]?.code).toBe('1000');
  });

  it('clearing goes through the shared term, so the box follows', () => {
    // The toolbar's box renders `currentQuery().search`. Clearing the page's
    // own state without clearing that would leave a box showing a term the
    // results no longer reflect.
    const fixture = render();
    const component = fixture.componentInstance as any;
    const host = fixture.debugElement.injector.get(CHART_SEARCH);

    host.setSearch('anything');
    fixture.detectChanges();
    expect(host.search()).toBe('anything');

    component.clearSearch();
    fixture.detectChanges();
    expect(host.search()).toBe('');
  });

});
