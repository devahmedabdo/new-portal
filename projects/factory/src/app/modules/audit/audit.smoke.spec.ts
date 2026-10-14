import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AuditLogRow } from '../../core/models/erp.models';
import { AuditEntryModal } from './audit-entry-modal';
import { AuditLogsPage } from './audit-logs-page';
import { auditRecordLink } from './audit-routes';

/** The data table measures its own width after render; jsdom has no observer. */
class NoopResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
(globalThis as Record<string, unknown>)['ResizeObserver'] ??= NoopResizeObserver;

/** Keys back as themselves — the render is what is under test, not the copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function providers(extra: unknown[] = []): unknown[] {
  return [
    provideZonelessChangeDetection(),
    ...provideSpaceUiTesting(),
    provideTransloco({
      config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
      loader: EchoLoader,
    }),
    provideHttpClient(),
    provideHttpClientTesting(),
    provideRouter([]),
    ...extra,
  ] as unknown[];
}

/**
 * The audit screen renders — with NO request answered.
 *
 * That is the state a fresh navigation is in, and the one an unguarded read of
 * a row's changes throws in. The screen is almost entirely template, so this is
 * the only check that exercises it at all: a mis-typed binding compiles, passes
 * the icon and translation checks, and blows up on first paint.
 */
describe('the audit trail renders', () => {
  it('renders the page with no request answered', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: providers() as never[] });
    const fixture = TestBed.createComponent(AuditLogsPage);
    fixture.detectChanges();
    expect(fixture).toBeTruthy();
  });

  /*
   * And with a row in hand, which is where the template does its work: the
   * action icon, the record link, and a change whose value is a COUNT rather
   * than four hundred permission codes.
   */
  it('renders a row whose value is summarised', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: providers() as never[] });
    const fixture = TestBed.createComponent(AuditLogsPage);
    fixture.detectChanges();

    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('audit-logs'))) {
      if (request.request.url.includes('filters')) request.flush({ modules: [], actions: [] });
      else
        request.flush({
          data: [
            {
              _id: '1',
              action: 'update',
              module: 'erp_roles',
              entityId: '6a93aaaaaaaaaaaaaaaaaaaa',
              entityLabel: 'Storekeeper',
              username: 'admin',
              createdAt: new Date().toISOString(),
              changes: [
                {
                  field: 'permissions',
                  from: { summary: 'list', count: 42 },
                  to: { summary: 'list', count: 45, added: 4, removed: 1 },
                },
              ],
            },
          ],
          pagination: { total: 1, page: 1, limit: 20, pages: 1 },
        });
    }

    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Storekeeper');
    // What came and went. The count itself reads through a translation the echo
    // loader does not interpolate, so the tally is what can be asserted here.
    expect(text).toContain('+4');
    // The regression this guards: a summary rendered as a value prints
    // "[object Object]" at the user, which is what the naive template did.
    expect(text).not.toContain('[object Object]');
  });

  it('opens one entry, summarised values and all', () => {
    // The shape the server sends for a value too big to print — a role's
    // permissions — which the row has to render as counts rather than codes.
    const entry = {
      _id: '1',
      action: 'update',
      module: 'erp_roles',
      entityId: '6a93aaaaaaaaaaaaaaaaaaaa',
      entityLabel: 'Storekeeper',
      username: 'admin',
      createdAt: '2026-09-13T08:00:00.000Z',
      changes: [
        { field: 'name', from: 'Store', to: 'Storekeeper' },
        {
          field: 'permissions',
          from: { summary: 'list', count: 42 },
          to: { summary: 'list', count: 45, added: 4, removed: 1 },
        },
      ],
    } as unknown as AuditLogRow;

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: providers([
        { provide: DIALOG_DATA, useValue: { entry } },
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
      ]) as never[],
    });
    const fixture = TestBed.createComponent(AuditEntryModal);
    fixture.detectChanges();
    expect(fixture).toBeTruthy();
  });
});

describe('an audit row links to the record it is about', () => {
  it('links a module that has a page', () => {
    expect(auditRecordLink('erp_sales_orders', 'abc')).toEqual(['/sales/sales-orders', 'abc']);
  });

  /*
   * The two cases a link must NOT be offered: a module whose records live in a
   * list and a modal, and a record that has been hard-deleted since. Both would
   * land somebody on a screen that cannot answer them.
   */
  it('offers nothing for a module with no page of its own', () => {
    expect(auditRecordLink('erp_units', 'abc')).toBeNull();
  });

  it('offers nothing once the record is gone', () => {
    expect(auditRecordLink('erp_sales_orders', 'abc', false)).toBeNull();
  });
});
