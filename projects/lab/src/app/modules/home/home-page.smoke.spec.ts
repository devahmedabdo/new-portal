import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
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
          return { pendingAlerts, pendingAlertsCount: computed(() => pendingAlerts().length), refreshAlerts: () => undefined };
        },
      },
      {
        provide: AuthService,
        useValue: {
          user: signal({ name: { ar: 'أحمد', en: 'Ahmed' }, username: 'ahmed' }),
          tenantInfo: signal({ name: { ar: 'معمل المحور', en: 'Almehwar Lab' }, code: 'almehwar' }),
        },
      },
    ] as never[],
  });

  const fixture = TestBed.createComponent(HomePage);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  const requests = http.match((req) => req.url.includes('/dashboard'));
  if (response) for (const request of requests) request.flush(response);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  return { host, requests, text: () => host.textContent ?? '' };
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

  it('asks for nothing without dashboard:view, and keeps the greeting and the quick actions', () => {
    const { requests, text } = render(['visits:create']);
    expect(requests).toHaveLength(0);
    expect(text()).toContain('lis.home.greeting');
    expect(text()).toContain('lis.home.quickActions');
    expect(text()).not.toContain('lis.home.dash.now');
  });
});
