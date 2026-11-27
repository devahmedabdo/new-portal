import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
import { SocketService } from '../../core/realtime/socket.service';
import { SystemInitService } from '../../core/system/system-init.service';
import { DashboardOverview } from './data-access/dashboard.models';
import { HomePage } from './home-page';

/**
 * The landing page renders as each kind of role meets it. The server leaves
 * out what a role may not see, so the page must draw from whatever is
 * present — and the check that a missing block is not drawn as zeros is
 * rendering it.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const KEYS = ['2026-09-21', '2026-09-22', '2026-09-23'];

const EVERYTHING: DashboardOverview = {
  range: { from: '', to: '', tz: 'Africa/Cairo', bucket: 'day', keys: KEYS, previous: { from: '', to: '' } },
  branch: null,
  scope: 'tenant',
  now: { awaitingCollection: 2, inProgress: 1, awaitingVerification: 4, openAlerts: 0, unpaid: { count: 3, amount: 450 } },
  visits: {
    total: 14, previous: 10, change: 0.4, urgent: 1, series: [4, 6, 4],
    byStatus: [{ status: 'completed', count: 8 }, { status: 'pending', count: 6 }],
    heatmap: Array.from({ length: 7 }, (_, day) => Array.from({ length: 24 }, (_, hour) => (day === 1 && hour === 10 ? 5 : 0))),
    topDoctors: [{ _id: 'd1', name: 'Dr. Hany', count: 4 }],
    topTests: [{ _id: 't1', name: 'Complete Blood Count', code: 'CBC', count: 7, revenue: 455 }],
  },
  patients: { total: 4, previous: 2, change: 1, series: [1, 2, 1], tenantWide: true },
  results: { verified: 27, previous: 30, change: -0.1, turnaround: { averageHours: 3.5, onTimeRate: 0.93 } },
  invoices: { total: 2258.28, previous: 0, change: null, count: 14, discount: 46.72, insurance: 0, series: [700, 900, 658.28] },
  payments: {
    total: 173.6, previous: 100, change: 0.736, count: 10, series: [50, 100, 23.6],
    byMethod: [{ method: 'cash', amount: 156.6, count: 8 }, { method: 'bank_transfer', amount: 17, count: 2 }],
  },
  expenses: { total: 343, previous: 400, change: -0.1425, series: [100, 200, 43] },
};

/** What a receptionist with dashboard:view and visits:view is sent: no money at all. */
const VISITS_ONLY: DashboardOverview = {
  ...EVERYTHING,
  now: { awaitingCollection: 2, inProgress: 1 },
  patients: undefined,
  results: undefined,
  invoices: undefined,
  payments: undefined,
  expenses: undefined,
  visits: { ...EVERYTHING.visits!, topTests: [{ _id: 't1', name: 'Complete Blood Count', code: 'CBC', count: 7 }] },
};

function render(granted: string[], response?: DashboardOverview) {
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
      provideRouter([]),
      {
        provide: PermissionsService,
        useValue: {
          has: (key: string) => granted.includes(key),
          hasAny: (keys: string[]) => keys.some((key) => granted.includes(key)),
          hasAll: (keys: string[]) => keys.every((key) => granted.includes(key)),
        },
      },
      {
        provide: SystemInitService,
        useFactory: () => {
          const pendingAlerts = signal([]);
          return { pendingAlerts, pendingAlertsCount: computed(() => pendingAlerts().length), alertsLoading: signal(false), refreshAlerts: () => undefined };
        },
      },
      {
        provide: AuthService,
        useValue: {
          user: signal({ name: { ar: 'أحمد', en: 'Ahmed' }, username: 'ahmed' }),
          tenantInfo: signal({ name: { ar: 'معمل المحور', en: 'Almehwar Lab' }, code: 'almehwar' }),
        },
      },
      // The page follows other PCs' writes (onLabChanges): a socket that announces nothing.
      { provide: SocketService, useValue: { changes: new Subject() } },
    ] as never[],
  });

  const fixture = TestBed.createComponent(HomePage);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  const requests = http.match((req) => req.url.includes('/dashboard'));
  if (response) for (const request of requests) request.flush(response);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  return { host, requests, fixture, text: () => host.textContent ?? '' };
}

describe('the landing page', () => {
  it('makes ONE request, with local midnights and the browser’s zone', () => {
    const { requests } = render(['dashboard:view'], EVERYTHING);
    expect(requests).toHaveLength(1);
    const url = new URL(requests[0].request.urlWithParams, 'http://x');
    const from = new Date(url.searchParams.get('from')!);
    const to = new Date(url.searchParams.get('to')!);
    expect([from.getHours(), from.getMinutes(), to.getHours(), to.getMinutes()]).toEqual([0, 0, 0, 0]);
    expect(url.searchParams.get('tz')).toBeTruthy();
  });

  it('draws every block an owner is sent', () => {
    const all = ['dashboard:view', 'branches:view', 'visits:view', 'payments:view'];
    const { host, text } = render(all, EVERYTHING);
    for (const key of [
      'lis.home.awaitingCollection', 'lis.home.unpaidInvoices', 'lis.home.dash.visitsOverTime', 'lis.home.dash.visitStatus',
      'lis.home.dash.money', 'lis.home.dash.methods', 'lis.home.dash.busyHours', 'lis.home.dash.turnaround',
      'lis.home.dash.topTests', 'lis.home.dash.topDoctors', 'lis.home.dash.net',
    ]) {
      expect(text(), key).toContain(key);
    }
    // Six headline figures: visits, patients, collected, invoiced, expenses, net —
    // and every one draws its trend with ECharts, net included (collected less spent).
    expect(host.querySelectorAll('app-stat-tile')).toHaveLength(6);
    expect(host.querySelectorAll('app-stat-tile app-echart[data-tile-chart]')).toHaveLength(6);
    expect(host.querySelectorAll('app-stat-tile svg polyline')).toHaveLength(0);
    // Each chart below carries its table twin; a tile's figure is its own number.
    expect(host.querySelectorAll('app-echart:not([data-tile-chart])').length).toBe(host.querySelectorAll('details').length + 1); // + the gauge, which has its numbers beside it
    expect(text()).toContain('Complete Blood Count');
    expect(text()).toContain('455.00');
  });

  it('shows a receptionist the visits and not one figure of money', () => {
    const { host, text } = render(['dashboard:view', 'visits:view'], VISITS_ONLY);
    expect(text()).toContain('lis.home.dash.visitsOverTime');
    for (const key of ['lis.home.dash.money', 'lis.home.dash.methods', 'lis.home.dash.collected', 'lis.home.unpaidInvoices', 'lis.home.dash.revenue']) {
      expect(text(), key).not.toContain(key);
    }
    expect(host.querySelectorAll('app-stat-tile')).toHaveLength(1);
    expect(host.querySelectorAll('app-stat-tile app-echart[data-tile-chart]')).toHaveLength(1);
  });

  it('asks for nothing without dashboard:view, and keeps the greeting', () => {
    const { requests, text } = render(['visits:create']);
    expect(requests).toHaveLength(0);
    expect(text()).toContain('lis.home.greeting');
    expect(text()).not.toContain('lis.home.dash.now');
    // The quick actions live in the header now, on every page — not a second copy here.
    expect(text()).not.toContain('lis.home.quickActions');
  });
});

/**
 * Loading is SHOWN: the dashboard's shape while it first loads, a spinner over
 * the dimmed figures while another period loads, and placeholder alert rows
 * until the alerts are known.
 */
describe('the landing page while it loads', () => {
  it('shows the dashboard’s shape from the first paint, until the figures arrive', () => {
    const { host, requests, fixture } = render(['dashboard:view']);
    expect(host.querySelector('[data-home-skeleton]')).not.toBeNull();
    requests[0].flush(EVERYTHING);
    fixture.detectChanges();
    expect(host.querySelector('[data-home-skeleton]')).toBeNull();
    expect(host.querySelector('[data-home-refreshing]')).toBeNull();
  });

  it('keeps the last figures, dimmed and under a spinner, while another period loads', async () => {
    const { host, fixture } = render(['dashboard:view'], EVERYTHING);
    (fixture.componentInstance as unknown as { refresh(): void }).refresh();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[data-home-refreshing]')).not.toBeNull();
    expect(host.querySelector('[aria-busy="true"] .opacity-50')).not.toBeNull();

    TestBed.inject(HttpTestingController).match((req) => req.url.includes('/dashboard')).forEach((request) => request.flush(EVERYTHING));
    fixture.detectChanges();
    expect(host.querySelector('[data-home-refreshing]')).toBeNull();
  });

  it('shows placeholder alert rows — not "nothing pending" — until the alerts are known', () => {
    const { host, fixture, text } = render(['critical-alerts:view']);
    const system = TestBed.inject(SystemInitService) as unknown as { alertsLoading: { set(value: boolean): void } };
    system.alertsLoading.set(true);
    fixture.detectChanges();
    expect(host.querySelector('[data-home-alerts-loading]')).not.toBeNull();
    expect(text()).not.toContain('lis.home.noAlerts');

    system.alertsLoading.set(false);
    fixture.detectChanges();
    expect(host.querySelector('[data-home-alerts-loading]')).toBeNull();
    expect(text()).toContain('lis.home.noAlerts');
  });
});
