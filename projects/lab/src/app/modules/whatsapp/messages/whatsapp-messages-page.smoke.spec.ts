import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { DataTableProvider, ListStore } from '@space/ui-entity';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { errorInterceptor } from '../../../core/http/error.interceptor';
import { PERM } from '../../../core/permissions/perm-keys';
import {
  TRAIL_POLL_INTERVAL_MS,
  TRAIL_POLL_LIMIT_MS,
  WhatsappMessageRow,
} from '../data-access/whatsapp.models';
import { WhatsappMessagesPage } from './whatsapp-messages-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const VISIT = '6a0000000000000000000011';

/** Rows as `GET /whatsapp/messages` answers them: `patient` and `sentBy` populated, `visit` a bare id. */
const ROWS: WhatsappMessageRow[] = [
  {
    _id: 'm1',
    kind: 'result',
    visit: VISIT,
    patient: { _id: 'p1', name: 'منى أحمد', code: 'P-00001', phone: '01001234567' },
    phone: '01001234567',
    fileName: 'V-00001.pdf',
    deliveryStatus: 'read',
    sentBy: { _id: 'u1', username: 'reception', name: { ar: 'الاستقبال', en: 'Reception' } },
    createdAt: '2026-09-27T08:00:00.000Z',
  },
  {
    _id: 'm2',
    kind: 'test',
    phone: '+201112223334',
    deliveryStatus: 'failed',
    error: 'The number is not on WhatsApp',
    sentBy: { _id: 'u2', username: 'admin', name: null },
    createdAt: '2026-09-27T07:00:00.000Z',
  },
];

function page(rows: WhatsappMessageRow[]) {
  return { data: rows, pagination: { page: 1, limit: 20, total: rows.length, pages: 1 } };
}

function configure(perms: string[] | 'all' = 'all'): void {
  const has = (key: string) => perms === 'all' || perms.includes(key);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      {
        provide: PermissionsService,
        useValue: { has, hasAny: (keys: string[]) => keys.some(has), hasAll: (keys: string[]) => keys.every(has) },
      },
    ] as never[],
  });
}

function listRequests(http: HttpTestingController): TestRequest[] {
  return http.match((req) => req.method === 'GET' && req.url.endsWith('/whatsapp/messages'));
}

/** Run change detection and effects — the list store fetches from an effect. */
function settle(fixture: ComponentFixture<unknown>): void {
  fixture.detectChanges();
  TestBed.tick();
}

function render(perms: string[] | 'all' = 'all') {
  configure(perms);
  const fixture = TestBed.createComponent(WhatsappMessagesPage) as ComponentFixture<unknown>;
  settle(fixture);
  const http = TestBed.inject(HttpTestingController);
  const store = fixture.debugElement.injector.get(DataTableProvider) as ListStore<WhatsappMessageRow>;
  return { fixture, http, store, host: fixture.nativeElement as HTMLElement };
}

/** Answer the pending list read and draw the result. */
function answer(context: ReturnType<typeof render>, rows: WhatsappMessageRow[]): TestRequest {
  const [request] = listRequests(context.http);
  expect(request, 'the log reads /whatsapp/messages').toBeTruthy();
  request.flush(page(rows));
  settle(context.fixture);
  return request;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the WhatsApp message log', () => {
  it('renders before its rows arrive', () => {
    const { host } = render();
    expect(host.querySelector('app-data-table')).not.toBeNull();
  });

  it('draws each send: patient, number, file, ticks, the failure and who sent it', () => {
    const context = render();
    answer(context, ROWS);
    const host = context.host;

    expect(host.querySelector('[data-row-patient]')?.textContent?.trim()).toBe('منى أحمد');
    expect(host.textContent).toContain('P-00001');
    const phones = [...host.querySelectorAll('[data-row-phone]')];
    expect(phones.map((cell) => cell.tagName)).toEqual(['BDI', 'BDI']);
    expect(phones[1].textContent?.trim()).toBe('+201112223334');
    expect(host.textContent).toContain('V-00001.pdf');
    expect(host.textContent).toContain('lis.whatsapp.kind.result');
    expect(host.textContent).toContain('lis.whatsapp.kind.test');

    const statuses = [...host.querySelectorAll('[data-row-status]')].map((cell) => cell.getAttribute('data-row-status'));
    expect(statuses).toEqual(['read', 'failed']);
    expect(host.querySelectorAll('app-whatsapp-delivery-status')).toHaveLength(2);
    // The reason shows on the failed row only.
    const errors = host.querySelectorAll('[data-row-error]');
    expect(errors).toHaveLength(1);
    expect(errors[0].textContent).toContain('The number is not on WhatsApp');

    // A user's name is bilingual; one without a name is named by the username.
    expect(host.textContent).toMatch(/الاستقبال|Reception/);
    expect(host.textContent).toContain('admin');
  });

  it('opens the visit report from a row that has a visit, and only with lab-reports:view', () => {
    const context = render();
    answer(context, ROWS);
    const buttons = context.host.querySelectorAll('[data-open-report]');
    expect(buttons).toHaveLength(1);

    const without = render([PERM.whatsappView]);
    answer(without, ROWS);
    expect(without.host.querySelectorAll('[data-open-report]')).toHaveLength(0);
  });

  it('shows the empty state when nothing was ever sent', () => {
    const context = render();
    answer(context, []);
    expect(context.host.textContent).toContain('lis.whatsapp.log.emptyTitle');
  });

  it('shows the filtered state when the filters match nothing', () => {
    const context = render();
    answer(context, ROWS);
    context.store.setFilter('deliveryStatus', 'column', 'revoked');
    context.store.commitFilters();
    settle(context.fixture);
    answer(context, []);
    expect(context.host.textContent).toContain('lis.whatsapp.log.noMatch');
  });

  it('sends the filters the server allows, in its dialect', () => {
    const context = render();
    answer(context, ROWS);
    const { store } = context;
    store.setFilter('deliveryStatus', 'column', 'failed');
    store.setFilter('kind', 'column', 'result');
    store.setFilter('patient', 'column', 'p1');
    store.setFilter('createdAt', 'range-date', {
      from: '2026-09-01T00:00:00.000Z',
      to: '2026-09-30T23:59:59.999Z',
    });
    store.commitFilters();
    settle(context.fixture);

    const request = answer(context, []);
    const params = request.request.params;
    expect(params.get('deliveryStatus')).toBe('failed');
    expect(params.get('kind')).toBe('result');
    expect(params.get('patient')).toBe('p1');
    expect(params.get('createdAt[gte]')).toBe('2026-09-01T00:00:00.000Z');
    expect(params.get('createdAt[lte]')).toBe('2026-09-30T23:59:59.999Z');
  });
});

describe('watching deliveries on the log', () => {
  const inFlight: WhatsappMessageRow[] = [{ ...ROWS[0], _id: 'm3', deliveryStatus: 'queued' }, ROWS[1]];

  it('re-reads every 15 s while a row on screen is queued or sent', () => {
    vi.useFakeTimers();
    const context = render();
    answer(context, inFlight);

    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS - 1);
    settle(context.fixture);
    expect(listRequests(context.http)).toHaveLength(0);

    vi.advanceTimersByTime(1);
    settle(context.fixture);
    expect(listRequests(context.http)).toHaveLength(1);
  });

  it('stops once nothing on screen is on its way', () => {
    vi.useFakeTimers();
    const context = render();
    answer(context, inFlight);
    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS);
    settle(context.fixture);
    answer(context, ROWS);

    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS * 4);
    settle(context.fixture);
    expect(listRequests(context.http)).toHaveLength(0);
  });

  it('never re-reads a log with nothing in flight', () => {
    vi.useFakeTimers();
    const context = render();
    answer(context, ROWS);
    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS * 4);
    settle(context.fixture);
    expect(listRequests(context.http)).toHaveLength(0);
  });

  it('gives up after five minutes', () => {
    vi.useFakeTimers();
    const context = render();
    answer(context, inFlight);

    let polls = 0;
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS);
      settle(context.fixture);
      const pending = listRequests(context.http);
      if (!pending.length) break;
      polls += 1;
      pending[0].flush(page(inFlight));
      settle(context.fixture);
    }
    expect(polls).toBe(TRAIL_POLL_LIMIT_MS / TRAIL_POLL_INTERVAL_MS);
  });

  it('stops when the page is left', () => {
    vi.useFakeTimers();
    const context = render();
    answer(context, inFlight);
    context.fixture.destroy();
    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS * 4);
    expect(listRequests(context.http)).toHaveLength(0);
  });
});
