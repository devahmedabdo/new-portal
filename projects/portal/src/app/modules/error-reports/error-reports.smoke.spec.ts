import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DestroyRef, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { ErrorCountsService } from '../../core/errors/error-counts.service';
import { ErrorReportsApi } from './data-access/error-reports.api';
import { ErrorGroupDetail, ErrorGroupRow, ErrorState } from './data-access/error-reports.models';
import { ErrorDetailModal } from './error-detail-modal';
import { ErrorReportsPage } from './error-reports-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const row: ErrorGroupRow = {
  _id: 'g1',
  source: 'api',
  app: 'lab-api',
  deployment: 'offline',
  title: "TypeError: Cannot read properties of undefined (reading 'price')",
  where: 'POST /visits/:id/payments',
  state: 'open',
  count: 7,
  firstSeenAt: '2026-11-16T08:00:00Z',
  lastSeenAt: '2026-11-17T09:30:00Z',
  tenants: ['alnoor', 'royal'],
  versions: ['1.1.0'],
  stack: '',
  reopened: 1,
} as ErrorGroupRow;
const detail: ErrorGroupDetail = {
  ...row,
  stack: 'TypeError: Cannot read properties of undefined\n    at PaymentsService.add (apps/lab/src/modules/payments/payments.service.ts:120:18)',
  events: [
    { _id: 'e1', at: '2026-11-17T09:30:00Z', app: 'lab-api', deployment: 'offline', tenantCode: 'alnoor', method: 'POST', path: '/visits/:id/payments', version: '1.1.0', message: 'x', stack: '' },
    { _id: 'e2', at: '2026-11-17T09:10:00Z', app: 'lab-api', deployment: 'offline', tenantCode: 'royal', method: 'POST', path: '/visits/:id/payments', version: '1.1.0', message: 'x', stack: '' },
  ],
};

class FakeApi {
  queries: any[] = [];
  states: [string, ErrorState][] = [];
  list(query: unknown) {
    this.queries.push(query);
    return of({ items: [row], pagination: null });
  }
  summary() {
    return of({ open: 3, newToday: 1 });
  }
  detail() {
    return of(detail);
  }
  setState(id: string, state: ErrorState) {
    this.states.push([id, state]);
    return of({ ...row, state });
  }
}

let fixture: ComponentFixture<unknown> | null = null;
afterEach(() => {
  fixture?.destroy();
  fixture = null;
});

const base = (api: FakeApi, allowed = true) => [
  provideZonelessChangeDetection(),
  ...provideSpaceUiTesting(),
  provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
  provideRouter([]),
  { provide: PermissionsService, useValue: { has: () => allowed, hasAny: () => allowed, hasAll: () => allowed } },
  { provide: ErrorReportsApi, useValue: api },
];

const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;

describe('the error reports page', () => {
  it('renders, and opens on the OPEN errors', async () => {
    const api = new FakeApi();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: base(api) as never[] });
    const f = TestBed.createComponent(ErrorReportsPage);
    fixture = f;
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();

    expect(el(f).querySelectorAll('[data-error-row]')).toHaveLength(1);
    expect(el(f).textContent).toContain("TypeError: Cannot read properties of undefined (reading 'price')");
    expect(el(f).textContent).toContain('alnoor');
    // The first fetch already asks for the open ones — not everything, then narrowed.
    expect(api.queries).toHaveLength(1);
    expect(JSON.stringify(api.queries[0])).toContain('"state":"open"');
  });
});

describe('the error detail window', () => {
  function render(api = new FakeApi(), allowed = true) {
    const close = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...base(api, allowed),
        { provide: DIALOG_DATA, useValue: { id: 'g1' } },
        {
          provide: DialogRef,
          useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY },
        },
      ] as never[],
    });
    const f = TestBed.createComponent(ErrorDetailModal);
    fixture = f;
    f.detectChanges();
    return { f, api, close };
  }

  it('shows the stack, the occurrences, the customers and the versions', () => {
    const { f } = render();
    expect(el(f).querySelector('[data-error-stack]')?.textContent).toContain('payments.service.ts:120:18');
    expect(el(f).querySelectorAll('[data-error-event]')).toHaveLength(2);
    expect(el(f).textContent).toContain('royal');
    expect(el(f).textContent).toContain('v1.1.0');
  });

  it('an open error offers resolve and ignore, not reopen — and resolving closes with the new state', async () => {
    const { f, api, close } = render();
    expect(el(f).querySelector('[data-set-open]')).toBeNull();
    expect(el(f).querySelector('[data-set-ignored]')).toBeTruthy();
    (el(f).querySelector('[data-set-resolved] button') as HTMLButtonElement).click();
    await f.whenStable();
    expect(api.states).toEqual([['g1', 'resolved']]);
    expect(close).toHaveBeenCalledWith('resolved');
  });

  it('offers no decision to an operator who may only look', () => {
    const { f } = render(new FakeApi(), false);
    expect(el(f).querySelector('[data-set-resolved]')).toBeNull();
    expect(el(f).querySelector('[data-set-ignored]')).toBeNull();
  });
});

describe('the open-errors count', () => {
  const service = (api: FakeApi, allowed: boolean) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: base(api, allowed) as never[] });
    return TestBed.inject(ErrorCountsService);
  };
  const lifetime = () => ({ onDestroy: () => () => undefined }) as unknown as DestroyRef;

  it('asks for the summary when the shell opens', () => {
    const api = new FakeApi();
    const summary = vi.spyOn(api, 'summary');
    const counts = service(api, true);
    counts.watch(lifetime());
    expect(summary).toHaveBeenCalledTimes(1);
    expect(counts.open()).toBe(3);
  });

  it('never asks for an operator without the grant', () => {
    const api = new FakeApi();
    const summary = vi.spyOn(api, 'summary');
    const counts = service(api, false);
    counts.watch(lifetime());
    expect(summary).not.toHaveBeenCalled();
    expect(counts.open()).toBe(0);
  });
});

describe('the error reports copy', () => {
  const keys = (node: unknown, prefix = ''): string[] =>
    node && typeof node === 'object'
      ? Object.entries(node).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
      : [prefix];

  it('is in both languages, key for key', () => {
    const ar = keys((arBundle as { portal: { errors: unknown } }).portal.errors).sort();
    const en = keys((enBundle as { portal: { errors: unknown } }).portal.errors).sort();
    expect(ar.length).toBeGreaterThan(30);
    expect(en).toEqual(ar);
  });

  it('names every app and state the page can show', () => {
    const errors = (arBundle as { portal: { errors: { apps: object; states: object } } }).portal.errors;
    expect(Object.keys(errors.apps).sort()).toEqual(['admin-api', 'desktop', 'lab-api', 'lab-web', 'portal-web']);
    expect(Object.keys(errors.states).sort()).toEqual(['ignored', 'open', 'resolved']);
  });
});
