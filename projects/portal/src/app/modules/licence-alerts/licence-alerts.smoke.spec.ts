import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { LicenceAlertCountsService } from '../../core/errors/licence-alert-counts.service';
import { TenantsApi } from '../tenants/data-access/tenants.api';
import { LicenceAlerts, LicenceAlertsApi } from './data-access/licence-alerts.api';
import { LicenceAlertsPage } from './licence-alerts-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ALERTS: LicenceAlerts = {
  cancelled: [{ licenceId: 'l1', tenantId: 't1', customer: { code: 'alnour', name: { ar: 'النور', en: 'Al Nour' } }, installation: 'inst-1', releasedAt: '2026-11-29T10:00:00.000Z', canReset: true }],
  copies: [{ _id: 's1', tenantId: 't2', customer: { code: 'shifa', name: { ar: 'الشفاء', en: 'Shifa' } }, installation: 'inst-2', olderServer: false, firstAt: '2026-11-28T10:00:00.000Z', lastAt: '2026-11-29T09:00:00.000Z', count: 3 }],
};

function configure(api: Partial<LicenceAlertsApi>, tenants: Partial<TenantsApi> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: LicenceAlertsApi, useValue: { list: () => of(ALERTS), ...api } },
      { provide: TenantsApi, useValue: tenants },
      { provide: LicenceAlertCountsService, useValue: { refresh: vi.fn(), count: () => 0 } },
    ] as never[],
  });
}

async function render() {
  const fixture = TestBed.createComponent(LicenceAlertsPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('Licence alerts — smoke', () => {
  it('lists a cancellation with its Reset, and a copy', async () => {
    configure({});
    const { el } = await render();
    expect(el.querySelector('[data-cancelled="alnour"] [data-cancelled-reset]')).toBeTruthy();
    expect(el.querySelector('[data-copy="shifa"]')?.textContent).toContain('portal.licenceAlerts.copies.badge');
  });

  it('resets the key — after asking — and counts again', async () => {
    const resetActivation = vi.fn(() => of({ activation: null }));
    const list = vi.fn(() => of(ALERTS));
    configure({ list }, { resetActivation } as never);
    const ask = vi.fn(async (options: { action: () => unknown }) => {
      await options.action();
      return true;
    });
    TestBed.overrideProvider(ConfirmService, { useValue: { ask } });
    const { fixture, el } = await render();
    (el.querySelector('[data-cancelled-reset] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ titleKey: 'portal.licenceAlerts.cancelled.resetTitle' }));
    expect(resetActivation).toHaveBeenCalledWith('t1');
    expect(list).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(LicenceAlertCountsService).refresh).toHaveBeenCalled();
  });

  it('a copy seen leaves the list', async () => {
    const seenCopy = vi.fn(() => of({ seen: true as const }));
    configure({ seenCopy });
    const { el } = await render();
    (el.querySelector('[data-copy-seen] button') as HTMLButtonElement).click();
    expect(seenCopy).toHaveBeenCalledWith('s1');
  });

  it('says so when there is nothing', async () => {
    configure({ list: () => of({ cancelled: [], copies: [] }) });
    const { el } = await render();
    expect(el.querySelector('[data-cancelled-empty]')).toBeTruthy();
    expect(el.querySelector('[data-copies-empty]')).toBeTruthy();
  });

  it('has its words in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const w = bundle['portal']['licenceAlerts'];
      for (const key of ['title', 'hint', 'seen']) expect(w[key]).toBeTruthy();
      for (const key of ['title', 'line', 'reset', 'resetTitle', 'resetMessage', 'resetDone', 'empty']) expect(w.cancelled[key]).toBeTruthy();
      for (const key of ['title', 'badge', 'line', 'olderServer', 'empty']) expect(w.copies[key]).toBeTruthy();
    }
  });
});
