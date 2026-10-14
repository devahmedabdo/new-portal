import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { presetRange } from '@space/ui-entity';
import { AttendancePage } from './attendance-page';

/**
 * The month this list RESTS on, and why it is a STORE filter and not a tweak
 * applied on the way out.
 *
 * The page used to add its date range inside `fetch()`, after the store had
 * built the query. The rows that came back were right, which is why it survived
 * — but the store never knew a range had been applied, and three things on
 * screen disagreed with the data because of it:
 *
 * - the picker in the funnel menu was **empty** while the list was restricted;
 * - clearing the date did nothing, because the next fetch put it straight back;
 * - `hasAnyFilter()` was false, so an empty month rendered the "nothing here
 *   yet, add one" state rather than "nothing matches".
 *
 * None of that is visible from the request, so these assertions are made
 * against the applied QUERY rather than the URL the request happened to carry.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function open() {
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
    ] as never[],
  });

  const fixture = TestBed.createComponent(AttendancePage);
  fixture.detectChanges();
  return fixture;
}

/**
 * The resting range, taken from the SAME helper the page and the funnel's own
 * "this month" pill use. Recomputing it here would let the spec pass while the
 * page and the pill disagreed — which is the bug this file exists for.
 */
function thisMonth() {
  return presetRange('thisMonth');
}

describe('the attendance list rests on the current month', () => {
  afterEach(() => {
    // Requests the page fires on open are not what this spec is about.
    TestBed.inject(HttpTestingController).match(() => true);
  });

  it('applies the month as a real filter the store can see', () => {
    const store = (open().componentInstance as any).store;

    // The range is IN THE QUERY, not bolted on inside `fetch`. This is the
    // assertion that fails if somebody moves it back there.
    expect(store.query().ranges?.date).toEqual(thisMonth());
  });

  it('shows the month in the picker, rather than leaving it blank', () => {
    const store = (open().componentInstance as any).store;

    // What the funnel's date control binds to. It read null while the list was
    // restricted — the screen and the data saying different things.
    expect(store.filterValue('date', 'range-date')).toEqual(thisMonth());
  });

  it('does not count the resting month as a filter somebody chose', () => {
    const store = (open().componentInstance as any).store;

    // The badge stays clear, and an empty month still renders the "nothing
    // matches" state rather than "no attendance recorded yet" — `filtered()`
    // is what the empty state switches on.
    expect(store.filtered()).toBe(false);
  });

  it('lets a chosen period replace the month instead of fighting it', () => {
    const store = (open().componentInstance as any).store;
    const january = { from: '2026-01-01', to: '2026-01-31' };

    store.setFilter('date', 'range-date', january);
    store.commitFilters();

    expect(store.query().ranges?.date).toEqual(january);
    // Now it IS a filter somebody set, so the badge and the empty state say so.
    expect(store.filtered()).toBe(true);
  });
});
