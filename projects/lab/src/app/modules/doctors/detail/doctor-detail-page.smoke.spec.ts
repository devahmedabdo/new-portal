import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { providePageHead } from '@space/ui';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { DoctorStats } from '../data-access/doctors.models';
import { DoctorDetailPage, doctorPeriod } from './doctor-detail-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(): void {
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
      ...providePageHead(),
      provideRouter([{ path: 'doctors/:id', component: DoctorDetailPage }]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
    ] as never[],
  });
}

const months = ['2026-08', '2026-09', '2026-10'];
const STATS = (money: boolean): DoctorStats => ({
  doctor: { _id: 'd1', name: 'Dr. Sami', specialty: 'Internal medicine', phone: '0100', commissionEnabled: true, commissionRate: 3 },
  period: { from: '2025-11-01T00:00:00.000Z', to: '2026-10-02T00:00:00.000Z', tz: 'Africa/Cairo' },
  money,
  totals: money ? { visits: 3, patients: 2, billed: 600, commission: 18 } : { visits: 3, patients: 2 },
  monthly: months.map((month, i) => (money ? { month, visits: i, billed: i * 200, commission: i * 6 } : { month, visits: i })),
  topTests: [{ _id: 't1', name: { ar: 'صورة دم', en: 'CBC' }, code: 'CBC', count: 3 }],
});
const REFERRALS = (money: boolean, total = 3) => ({
  data: [
    { visit: 'v3', code: 'V-0003', createdAt: '2026-10-01T09:00:00.000Z', patient: { _id: 'p2', name: 'Sara Ali' }, visitStatus: 'completed', ...(money ? { rate: 3, base: 200, commission: 6 } : {}) },
    { visit: 'v2', code: 'V-0002', createdAt: '2026-09-20T09:00:00.000Z', patient: { _id: 'p1', name: 'Omar Hassan' }, visitStatus: 'cancelled', ...(money ? { rate: 3, base: 0, commission: 0 } : {}) },
  ],
  pagination: { page: 1, per: 10, total },
  money,
});

async function open(money: boolean, total = 3) {
  configure();
  const harness = await RouterTestingHarness.create('/doctors/d1');
  const http = TestBed.inject(HttpTestingController);
  for (const r of http.match((req) => req.url.includes('/doctors/d1/stats'))) r.flush(STATS(money));
  for (const r of http.match((req) => req.url.includes('/doctors/d1/referrals'))) r.flush(REFERRALS(money, total));
  await harness.fixture.whenStable();
  harness.detectChanges();
  return { harness, http, host: harness.routeNativeElement as HTMLElement };
}

/**
 * One doctor's page: what he refers and earns over a period. Money — billed and
 * commission — only when the server sends it (a caller with invoices:view).
 */
describe('a doctor’s page', () => {
  it('shows his referrals, patients, billed and commission, the charts and every referred visit', async () => {
    const { host } = await open(true);
    expect(host.querySelector('[data-doctor-commission-badge]')?.textContent).toContain('lis.doctors.commission.badge');
    expect(host.querySelector('[data-kpi-referrals]')).not.toBeNull();
    expect(host.querySelector('[data-kpi-patients]')).not.toBeNull();
    expect(host.querySelector('[data-kpi-billed]')).not.toBeNull();
    expect(host.querySelector('[data-kpi-commission]')).not.toBeNull();
    expect(host.querySelector('[data-doctor-referrals-chart] app-echart')).not.toBeNull();
    expect(host.querySelector('[data-doctor-money-chart] app-echart')).not.toBeNull();
    expect(host.querySelector('[data-doctor-top-tests] app-echart')).not.toBeNull();

    const rows = host.querySelectorAll('[data-doctor-referral]');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('V-0003');
    expect(rows[0].querySelector('[data-referral-commission]')?.textContent).toContain('6');
    // A cancelled visit is listed, marked, and earned nothing.
    expect(rows[1].hasAttribute('data-cancelled')).toBe(true);
    // Each code leads to the visit.
    expect(rows[0].querySelector('a')?.getAttribute('href')).toContain('/visits?selected=v3');
  });

  it('shows counts only — no money tile, chart or column — to a caller who does not see invoices', async () => {
    const { host } = await open(false);
    expect(host.querySelector('[data-kpi-referrals]')).not.toBeNull();
    expect(host.querySelector('[data-kpi-billed]')).toBeNull();
    expect(host.querySelector('[data-kpi-commission]')).toBeNull();
    expect(host.querySelector('[data-doctor-money-chart]')).toBeNull();
    expect(host.querySelector('[data-referral-commission]')).toBeNull();
  });

  it('reads both again for another period, from page one', async () => {
    const { harness, http } = await open(true);
    const page = harness.routeDebugElement!.componentInstance as { setPeriod(key: string): void };
    page.setPeriod('thisMonth');
    harness.detectChanges();
    await harness.fixture.whenStable();
    const stats = http.match((req) => req.url.includes('/doctors/d1/stats'));
    const referrals = http.match((req) => req.url.includes('/doctors/d1/referrals'));
    expect(stats).toHaveLength(1);
    expect(referrals).toHaveLength(1);
    const expected = doctorPeriod('thisMonth');
    expect(decodeURIComponent(stats[0].request.url)).toContain(`from=${expected.from}`);
    expect(referrals[0].request.url).toContain('page=1');
  });

  it('pages through his visits', async () => {
    const { harness, http, host } = await open(true, 25);
    expect(host.querySelector('[data-referrals-pager]')).not.toBeNull();
    host.querySelector<HTMLButtonElement>('[data-referrals-next] button')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    const next = http.match((req) => req.url.includes('/doctors/d1/referrals'));
    expect(next).toHaveLength(1);
    expect(next[0].request.url).toContain('page=2');
  });
});

describe('the periods a doctor’s page offers', () => {
  const now = new Date(2026, 9, 15, 13, 0); // 15 October 2026, local
  it('reads the last twelve months by default, from the first of the month eleven months back', () => {
    const period = doctorPeriod('last12', now, 'Africa/Cairo');
    expect(new Date(period.from).getTime()).toBe(new Date(2025, 10, 1).getTime());
    expect(new Date(period.to).getTime()).toBe(new Date(2026, 9, 16).getTime());
    expect(period.tz).toBe('Africa/Cairo');
  });

  it('reads last month as the whole of it', () => {
    const period = doctorPeriod('lastMonth', now, 'UTC');
    expect(new Date(period.from).getTime()).toBe(new Date(2026, 8, 1).getTime());
    expect(new Date(period.to).getTime()).toBe(new Date(2026, 9, 1).getTime());
  });
});
