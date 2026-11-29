import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { SiteCountsService } from '../../core/errors/site-counts.service';
import { LabSiteRow, LabSitesApi } from './data-access/lab-sites.api';
import { LabSiteUntilModal } from './lab-site-until-modal';
import { LabSitesPage } from './lab-sites-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const row = (over: Partial<LabSiteRow> = {}): LabSiteRow => ({
  tenantId: 't1',
  name: { ar: 'معمل النور', en: 'Al Nour' },
  code: 'alnour',
  hosting: 'cloud',
  customerActive: true,
  joinedAt: '2025-11-01T09:00:00.000Z',
  url: 'https://alnour.spacea.dev/',
  siteState: 'published',
  publishedAt: '2025-11-10T09:00:00.000Z',
  until: '2026-11-01T09:00:00.000Z',
  untilSet: false,
  daysLeft: -28,
  state: 'due',
  heldAt: null,
  heldBy: null,
  ...over,
});

function configure(api: Partial<LabSitesApi>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: LabSitesApi, useValue: api },
      { provide: SiteCountsService, useValue: { refresh: vi.fn(), due: () => 0 } },
    ] as never[],
  });
}

async function render() {
  const fixture = TestBed.createComponent(LabSitesPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('Lab websites — smoke', () => {
  it('lists the pages: a year over, a stopped one, each with its own action', async () => {
    configure({ list: () => of([row(), row({ tenantId: 't2', code: 'shifa', name: { ar: 'الشفاء', en: 'Shifa' }, state: 'held', heldAt: '2026-11-29T10:00:00.000Z', heldBy: 'owner', hosting: 'offline' })]) });
    const { el } = await render();
    expect(el.querySelectorAll('[data-lab-site-row]').length).toBe(2);
    expect(el.querySelector('[data-lab-site-row="alnour"] [data-lab-site-state="due"]')).toBeTruthy();
    expect(el.querySelector('[data-lab-site-row="alnour"] [data-lab-site-stop]')).toBeTruthy();
    expect(el.querySelector('[data-lab-site-row="alnour"] a[href="https://alnour.spacea.dev/"]')).toBeTruthy();
    // A stopped page offers "run", and no live link.
    expect(el.querySelector('[data-lab-site-row="shifa"] [data-lab-site-resume]')).toBeTruthy();
    expect(el.querySelector('[data-lab-site-row="shifa"] [data-lab-site-stop]')).toBeNull();
    expect(el.querySelector('[data-lab-site-row="shifa"] a')).toBeNull();
  });

  it('says so when no laboratory has a page', async () => {
    configure({ list: () => of([]) });
    const { el } = await render();
    expect(el.querySelector('[data-lab-sites-empty]')).toBeTruthy();
  });

  it('stops a page — after asking — and counts again', async () => {
    const stop = vi.fn(() => of(row({ state: 'held' })));
    const list = vi.fn(() => of([row()]));
    configure({ list, stop } as never);
    const ask = vi.fn(async (options: { action: () => unknown }) => {
      await options.action();
      return true;
    });
    TestBed.overrideProvider(ConfirmService, { useValue: { ask } });
    const { fixture, el } = await render();
    (el.querySelector('[data-lab-site-stop] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ titleKey: 'portal.labSites.stopTitle', color: 'error' }));
    expect(stop).toHaveBeenCalledWith('t1');
    expect(list).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(SiteCountsService).refresh).toHaveBeenCalled();
  });

  it('offers no change to a role that may only look', async () => {
    configure({ list: () => of([row()]) });
    TestBed.overrideProvider(PermissionsService, {
      useValue: { has: (c: string) => c !== 'tenants:update', hasAny: (cs: string[]) => cs.some((c) => c !== 'tenants:update'), hasAll: () => false },
    });
    const { el } = await render();
    expect(el.querySelector('[data-lab-site-row]')).toBeTruthy();
    expect(el.querySelector('[data-lab-site-stop]')).toBeNull();
    expect(el.querySelector('[data-lab-site-until-open]')).toBeNull();
  });

  it('adds a paid year from the later of today and the current day, and saves it', async () => {
    const setUntil = vi.fn(() => of(row()));
    configure({ setUntil } as never);
    const close = vi.fn();
    const far = new Date();
    far.setFullYear(far.getFullYear() + 2);
    const pad = (n: number) => String(n).padStart(2, '0');
    const farDay = `${far.getFullYear()}-${pad(far.getMonth() + 1)}-${pad(far.getDate())}`;
    TestBed.overrideProvider(DIALOG_DATA, { useValue: { site: row({ until: `${farDay}T00:00:00`, untilSet: true }) } });
    TestBed.overrideProvider(DialogRef, {
      useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY },
    });
    const fixture = TestBed.createComponent(LabSiteUntilModal);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-lab-site-free-year]')).toBeTruthy();
    const modal = fixture.componentInstance as unknown as { addYear(): void; save(v: string | null): void; form: { controls: { until: { value: string } } } };
    modal.addYear();
    expect(modal.form.controls.until.value).toBe(`${far.getFullYear() + 1}-${pad(far.getMonth() + 1)}-${pad(far.getDate())}`);
    modal.save(modal.form.controls.until.value);
    expect(setUntil).toHaveBeenCalledWith('t1', modal.form.controls.until.value);
    expect(close).toHaveBeenCalledWith(true);
  });

  it('has its words in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const s = bundle['portal']['labSites'];
      expect(s.title).toBeTruthy();
      for (const state of ['due', 'soon', 'live', 'held']) expect(s.states[state]).toBeTruthy();
      for (const key of ['stopTitle', 'stopMessage', 'resumeTitle', 'resumeMessage', 'freeYearHint', 'daysLeft', 'daysOver', 'heldLine']) expect(s[key]).toBeTruthy();
    }
  });
});
