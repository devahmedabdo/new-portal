import { DecimalPipe } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AccountingReportsApi } from '../data-access/accounting.api';
import { GeneralLedgerPage } from './general-ledger-page';

/**
 * The general ledger renders, and folds.
 *
 * A year's ledger is thousands of rows across dozens of sections, so the
 * folding is not decoration: a page that opened everything at once would be one
 * nobody could navigate. The rule is that a SHORT book opens and a long one
 * folds, because each section header already carries the opening balance, the
 * movement and the closing figure.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function section(code: string, rows = 2) {
  return {
    account: {
      _id: `acc-${code}`,
      code,
      name: { ar: code, en: code },
      type: 'asset',
      normalBalance: 'debit',
    },
    opening: { debit: 0, credit: 0, balance: 0 },
    rows: Array.from({ length: rows }, (_, i) => ({
      entryId: `${code}-e${i}`,
      code: `JV-0000${i}`,
      date: '2026-09-11T00:00:00.000Z',
      period: '2026-09',
      description: 'Opening capital',
      debit: 100,
      credit: 0,
      balance: 100 * (i + 1),
    })),
    closing: { debit: 100 * rows, credit: 0, balance: 100 * rows },
    movement: { debit: 100 * rows, credit: 0 },
  };
}

function book(count: number) {
  const sections = Array.from({ length: count }, (_, i) =>
    section(String(1000 + i * 10)),
  );
  return {
    sections,
    totals: {
      debit: sections.reduce((s, x) => s + x.movement.debit, 0),
      credit: sections.reduce((s, x) => s + x.movement.credit, 0),
      difference: 0,
      accounts: sections.length,
      entries: sections.reduce((s, x) => s + x.rows.length, 0),
    },
  };
}

function render(report: ReturnType<typeof book>) {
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
      DecimalPipe,
      { provide: AccountingReportsApi, useValue: { generalLedger: () => of(report) } },
    ] as any[],
  });

  const fixture = TestBed.createComponent(GeneralLedgerPage);
  fixture.detectChanges();
  return fixture;
}

describe('the general ledger', () => {
  it('renders a section per account, through the shared filter panel', () => {
    const fixture = render(book(3));
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('app-filter-panel')).not.toBeNull();
    expect(el.querySelector('[formcontrolname="range"]')).not.toBeNull();
    expect(el.textContent).toContain('1000');
    expect(el.textContent).toContain('1020');
  });

  it('opens a short book and folds a long one', () => {
    /*
     * Five sections are a page somebody reads; fifty are a page somebody
     * scrolls past. The headers are already a summary — opening, movement,
     * closing — so folding loses nothing and makes the book navigable.
     */
    const short = render(book(3)).componentInstance as any;
    expect(short.allOpen()).toBe(true);

    const long = render(book(12)).componentInstance as any;
    expect(long.allOpen()).toBe(false);
    expect(long.sections().length).toBe(12);
  });

  it('expands and collapses every section together', () => {
    const fixture = render(book(12));
    const component = fixture.componentInstance as any;

    component.openAll();
    fixture.detectChanges();
    expect(component.allOpen()).toBe(true);

    component.closeAll();
    fixture.detectChanges();
    expect(component.allOpen()).toBe(false);
  });

  it('says the books do not balance, rather than hiding it', () => {
    /*
     * A non-zero difference is the one thing somebody opens this report to
     * find. Reported, never thrown — the same choice the trial balance makes,
     * and the reason an error page would be the wrong answer here.
     */
    const balanced = render(book(2)).componentInstance as any;
    expect(balanced.unbalanced()).toBe(false);

    const broken = book(2);
    broken.totals.difference = 12.5;
    const fixture = render(broken);
    expect((fixture.componentInstance as any).unbalanced()).toBe(true);
    // And the rows are still on screen beneath the warning.
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('1000');
  });

  it('counts a range as one filter and follows the form', () => {
    const fixture = render(book(2));
    const component = fixture.componentInstance as any;

    expect(component.applied()).toBe(0);

    component.filters.get('range').setValue({ from: '2026-01-01', to: '2026-12-31' });
    fixture.detectChanges();
    expect(component.applied()).toBe(1);

    component.filters.get('includeEmpty').setValue(true);
    fixture.detectChanges();
    expect(component.applied()).toBe(2);
  });
});
