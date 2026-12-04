import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { AuthService } from '../../core/auth/auth.service';
import { Overview, OverviewApi } from './data-access/overview.api';
import { OverviewPage } from './overview-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);

const FULL: Overview = {
  generatedAt: '2026-12-02T10:00:00.000Z',
  tz: 'Africa/Cairo',
  customers: {
    total: 12,
    cloud: { total: 10, active: 9, inactive: 1 },
    offline: 2,
    newThisMonth: 2,
    newLastMonth: 3,
    byType: [{ type: 'lab', count: 11 }, { type: 'pharmacy', count: 1 }],
    byCountry: [{ country: 'EG', count: 12 }],
    recent: [{ _id: 't1', code: 'alnour', name: { ar: 'معمل النور', en: 'Al Nour' }, type: 'lab', hosting: 'cloud', isActive: true, createdAt: '2026-12-01T09:00:00.000Z' }],
  },
  subscriptions: {
    byState: { trial: 2, active: 7, grace: 1, expired: 1, suspended: 0 },
    withoutSubscription: 1,
    byPlan: [],
    endingSoonDays: 14,
    endingSoonCount: 2,
    endingSoon: [
      { tenant: { _id: 't2', code: 'alamal', name: { ar: 'معمل الأمل', en: 'Al Amal' } }, plan: { _id: 'p1', code: 'PRO', name: { ar: 'احترافي', en: 'Pro' } }, state: 'grace', period: 'monthly', endsAt: '2026-11-30T00:00:00.000Z', daysLeft: -2 },
      { tenant: { _id: 't3', code: 'alshifa', name: { ar: 'معمل الشفاء', en: 'Al Shifa' } }, plan: null, state: 'trial', period: null, endsAt: '2026-12-05T00:00:00.000Z', daysLeft: 3 },
    ],
    revenue: {
      months: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
      series: [{ currency: 'EGP', values: [0, 1000, 1500, 1500, 2000, 500] }],
      thisMonth: [{ currency: 'EGP', amount: 500, count: 1 }],
      lastMonth: [{ currency: 'EGP', amount: 2000, count: 3 }],
      pending: [{ currency: 'EGP', amount: 1200, count: 2 }],
    },
  },
  usage: {
    days,
    visits: days.map((_, i) => i),
    total: 435,
    today: 29,
    activeCustomers: 8,
    quietCustomers: 1,
    top: [{ tenant: { _id: 't1', code: 'alnour', name: { ar: 'معمل النور', en: 'Al Nour' } }, visits: 210, lastAt: '2026-12-02T09:00:00.000Z' }],
  },
  attention: { errors: { open: 3, newToday: 1 }, licenceAlerts: 0, suggestions: 2, labSitesDue: 1, leads: 4, prospectsDue: 0 },
  team: { admins: 3, roles: 2 },
};

function configure(answer: () => Observable<Overview>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: AuthService, useValue: { user: () => ({ username: 'owner', name: { ar: 'المالك', en: 'Owner' } }) } },
      { provide: OverviewApi, useValue: { overview: vi.fn(answer) } },
    ] as never[],
  });
}

async function render(answer: () => Observable<Overview>) {
  configure(answer);
  const fixture = TestBed.createComponent(OverviewPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('the portal overview', () => {
  it('asks ONE endpoint, and draws every block it answered', async () => {
    const host = await render(() => of(FULL));
    expect(TestBed.inject(OverviewApi).overview).toHaveBeenCalledTimes(1);

    // What needs an operator: each a link, the zero ones dimmed but present.
    const attention = [...host.querySelectorAll('[data-overview-attention-item]')].map((node) => node.getAttribute('data-overview-attention-item'));
    expect(attention).toEqual(['errors', 'licenceAlerts', 'endingSoon', 'unpaid', 'leads', 'prospectsDue', 'suggestions', 'labSitesDue']);

    const kpis = [...host.querySelectorAll('[data-overview-kpi]')].map((node) => node.getAttribute('data-overview-kpi'));
    expect(kpis).toEqual(['customers', 'newCustomers', 'liveSubscriptions', 'revenue', 'unpaid', 'visits']);

    expect(host.querySelectorAll('[data-overview-visit-bars] > div')).toHaveLength(30);
    expect(host.querySelector('[data-overview-state-bar]')).not.toBeNull();
    expect(host.querySelectorAll('[data-overview-ending-row]')).toHaveLength(2);
    expect(host.querySelector('[data-overview-recent]')?.textContent).toContain('alnour');
    expect(host.querySelector('[data-overview-team]')).not.toBeNull();
  });

  it('draws only what the role was answered — never a zero for a missing block', async () => {
    const host = await render(() => of({ generatedAt: FULL.generatedAt, tz: FULL.tz, attention: { errors: { open: 0, newToday: 0 } } }));
    expect(host.querySelector('[data-overview-kpis]')).toBeNull();
    expect(host.querySelector('[data-overview-usage]')).toBeNull();
    expect(host.querySelector('[data-overview-ending]')).toBeNull();
    // Everything it may see is zero: said as good news.
    expect(host.querySelector('[data-overview-all-clear]')).not.toBeNull();
  });

  it('shows the page’s shape while the first answer is on its way', async () => {
    const host = await render(() => NEVER);
    expect(host.querySelector('[data-overview-skeleton]')).not.toBeNull();
  });

  it('says so when it could not load, with a way to try again', async () => {
    const host = await render(() => throwError(() => new Error('offline')));
    expect(host.querySelector('[data-overview-failed]')).not.toBeNull();
  });

  it('has every word it shows in both languages', () => {
    const keys = (bundle: Record<string, unknown>, prefix = ''): string[] =>
      Object.entries(bundle).flatMap(([key, value]) => (value && typeof value === 'object' ? keys(value as Record<string, unknown>, prefix + key + '.') : [prefix + key]));
    const ar = keys((arBundle as { portal: { overview: Record<string, unknown> } }).portal.overview).sort();
    const en = keys((enBundle as { portal: { overview: Record<string, unknown> } }).portal.overview).sort();
    expect(ar).toEqual(en);
  });
});
