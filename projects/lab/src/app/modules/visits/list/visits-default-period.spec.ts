import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { provideModal } from '@space/ui-modal';
import {
  DataTableProvider,
  EXPORT_API_CLIENT,
  FilterRef,
  ListStore,
  presetRange,
} from '@space/ui-entity';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { VisitsPage } from './visits-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** Opens `/visits` at the given URL and collects the list requests it made. */
async function open(url: string) {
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
      provideRouter([{ path: 'visits', component: VisitsPage }]),
      ...provideModal(),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      // The open visit folds its rows' actions on a phone; this is a desk.
      { provide: ViewportService, useValue: { isMobile: signal(false) } },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
    ] as never[],
  });

  const harness = await RouterTestingHarness.create(url);
  await harness.fixture.whenStable();

  const http = TestBed.inject(HttpTestingController);
  // The list itself, not the workspace's own fetches (`/visits/<id>/items`).
  const lists = http.match((request) => request.url.endsWith('/visits'));
  return { harness, http, lists };
}

/** The `createdAt` range one list request asked for — `field[gte]` / `field[lte]`. */
function period(request: TestRequest): { from: string; to: string } | null {
  const from = request.request.params.get('createdAt[gte]');
  const to = request.request.params.get('createdAt[lte]');
  return from && to ? { from, to } : null;
}

/** The page's own list store, from the routed component's injector. */
function storeOf(harness: RouterTestingHarness): ListStore<unknown> {
  return harness.routeDebugElement!.injector.get(DataTableProvider);
}

/** The period field, as the funnel counts it. */
const PERIOD: FilterRef[] = [{ column: 'createdAt', segment: 'range-date' }];

const JANUARY = { from: '2026-01-01T00:00:00.000Z', to: '2026-01-31T23:59:59.999Z' };

/**
 * The visits list opens on TODAY — the day the desk is working on — without
 * taking that decision away from a link somebody shared.
 */
describe('the visits list’s default period', () => {
  it('asks for today, in one request, when opened plain', async () => {
    const { lists } = await open('/visits');

    // One fetch: the period is set before the first one goes out, so the list
    // never loads everything and then narrows.
    expect(lists).toHaveLength(1);

    const asked = period(lists[0]);
    expect(asked).not.toBeNull();

    // Exact instants of the viewer's own day, not a bare `yyyy-MM-dd`.
    const today = presetRange('today');
    expect(asked!.from).toBe(today.from);
    expect(new Date(asked!.to).getDate()).toBe(new Date().getDate());
  });

  it('leaves a shared link that already carries a period alone', async () => {
    const from = '2026-01-01T00:00:00.000Z';
    const to = '2026-01-31T23:59:59.999Z';
    const { lists } = await open(`/visits?frd.createdAt=${from}~${to}`);

    expect(lists).toHaveLength(1);
    expect(period(lists[0])).toEqual({ from, to });
  });

  it('leaves a link that carries another filter alone, rather than narrowing it to today', async () => {
    // Somebody shared "the pending ones" — of every day, which is the point.
    const { lists } = await open('/visits?f.status=pending');

    expect(lists).toHaveLength(1);
    expect(period(lists[0])).toBeNull();
    expect(lists[0].request.params.get('status')).toBe('pending');
  });

  it('leaves a link that carries a search alone', async () => {
    const { lists } = await open('/visits?q=V-2025-0001');

    expect(lists).toHaveLength(1);
    expect(period(lists[0])).toBeNull();
  });

  it('does not narrow the list when a link opens one visit', async () => {
    // The visit it was sent for may be weeks old; today's list would hide the
    // row beside the workspace showing it.
    const { lists } = await open('/visits?selected=v1');

    expect(lists).toHaveLength(1);
    expect(period(lists[0])).toBeNull();
  });
});

/**
 * The period is picked as a period: one calendar taking both ends, carrying its
 * own quick picks in its popup — not a row of preset buttons beside the field.
 * Only rendering catches this: the field lives in a `TemplateRef` the funnel
 * outlets, so nothing before that point instantiates it.
 */
describe('the visits period field', () => {
  it('is one range picker, with no row of preset buttons', async () => {
    const { harness } = await open('/visits');
    const funnel = (harness.fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      'sa-btn[icon="filter"] button',
    );
    expect(funnel).toBeTruthy();

    funnel!.click();
    await harness.fixture.whenStable();

    const field = document.body.querySelector('app-date-range-filter');
    expect(field).toBeTruthy();
    expect(field!.querySelectorAll('sa-datepicker')).toHaveLength(1);
    expect(field!.querySelectorAll('[role="group"]')).toHaveLength(0);
  });
});

/**
 * Today is where the list RESTS, not something somebody filtered by — so the
 * funnel carries no count on open, Reset has nothing to offer, and a no-rows
 * day reads as a quiet day rather than as a search that matched nothing. Any
 * OTHER period is a filter, and says so.
 */
describe('today as the visits list’s resting state', () => {
  it('applies today without counting it as a filter', async () => {
    const { harness, lists } = await open('/visits');
    const store = storeOf(harness);

    // Applied: the fetch asked for today.
    expect(period(lists[0])).toEqual(presetRange('today'));
    // Not counted: no funnel badge, and the empty state is "no visits", not
    // "nothing matched".
    expect(store.activeFilters(PERIOD)).toBe(0);
    expect(store.filtered()).toBe(false);
  });

  it('counts a period somebody chose', async () => {
    const { harness } = await open(`/visits?frd.createdAt=${JANUARY.from}~${JANUARY.to}`);
    const store = storeOf(harness);

    expect(store.activeFilters(PERIOD)).toBe(1);
    expect(store.filtered()).toBe(true);
  });

  it('still counts a bookmarked "today" once the day has moved on', async () => {
    const yesterday = presetRange('yesterday');
    const { harness } = await open(`/visits?frd.createdAt=${yesterday.from}~${yesterday.to}`);

    // The instants in the link are a day, not the word "today": reading them as
    // the resting state would quietly show a different day than the one shared.
    expect(storeOf(harness).activeFilters(PERIOD)).toBe(1);
  });

  it('resets back to today, not to every visit ever recorded', async () => {
    const { harness, http } = await open('/visits');
    const store = storeOf(harness);

    store.setFilter('createdAt', 'range-date', JANUARY);
    store.commitFilters();
    await harness.fixture.whenStable();

    store.clearFilters();
    await harness.fixture.whenStable();

    const lists = http.match((request) => request.url.endsWith('/visits'));
    expect(period(lists[lists.length - 1])).toEqual(presetRange('today'));
    expect(store.activeFilters(PERIOD)).toBe(0);
  });
});
