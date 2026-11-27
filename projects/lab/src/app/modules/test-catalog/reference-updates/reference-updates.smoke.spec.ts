import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { firstValueFrom, isObservable, Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import arBundle from '../../../../../public/i18n/ar.json';
import enBundle from '../../../../../public/i18n/en.json';
import { PERM } from '../../../core/permissions/perm-keys';
import { CatalogueApi } from '../data-access/catalogue.api';
import { criticalText, rangeText, ReferenceUpdate, searchKey } from '../data-access/reference-updates.models';
import { ReferenceUpdatesPage } from './reference-updates-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** PTT as a laboratory imported it — one row whose words are the whole table — and as the platform has it now. */
const ptt: ReferenceUpdate = {
  parameter: 'p-ptt',
  code: '144',
  name: { ar: 'زمن الثرومبوبلاستين', en: 'PTT' },
  unit: 'sec',
  platformUnit: 'sec',
  sameUnit: true,
  platformChangedAt: '2026-10-12T07:01:02.000Z',
  labChangedAt: '2026-09-14T23:15:11.000Z',
  changedHere: false,
  validatedHere: false,
  newGroups: true,
  lab: [
    {
      profile: { code: 'ALL', name: { ar: 'كل المرضى', en: 'All patients' } },
      normalFrom: 0,
      normalTo: 79.4,
      displayText: 'Neonate: Full-term\n  1 Days: Up to 49\nPremature\n  1 Day :Up to 70\nMale: Up to 40\nFemale: Up to 40',
      isValidated: false,
    },
  ],
  platform: [
    { profile: { code: 'ALL', name: { ar: 'كل المرضى', en: 'All patients' } }, normalFrom: 25, normalTo: 35, criticalHigh: 100 },
    { profile: { code: 'PED-2-14D', name: { ar: 'حديث الولادة', en: 'Newborn 2 - 14 days' } }, normalFrom: 25.4, normalTo: 59.8 },
  ],
};
/** A difference of words only — possibly the lab's own; listed under "all". */
const ldh: ReferenceUpdate = {
  ...ptt,
  parameter: 'p-ldh',
  code: '675',
  name: { ar: 'LDH', en: 'LDH' },
  unit: 'U/l',
  platformUnit: 'U/L',
  newGroups: false,
  changedHere: true,
  lab: [{ profile: { code: 'ALL', name: 'All patients' }, displayText: 'Up to : 50' }],
  platform: [{ profile: { code: 'ALL', name: 'All patients' }, normalTo: 39.9 }],
};
/** Reported in another unit: shown, never takeable. */
const tlc: ReferenceUpdate = {
  ...ptt,
  parameter: 'p-tlc',
  code: '136',
  name: { ar: 'كرات الدم البيضاء', en: 'WBC' },
  unit: 'X 10^3 /ml',
  platformUnit: '10^3/µL',
  sameUnit: false,
};

class FakeApi {
  answer: () => Observable<ReferenceUpdate[]> = () => of([ptt, ldh, tlc]);
  taken: string[][] = [];
  referenceUpdates() {
    return this.answer();
  }
  takeReferences(ids: string[]) {
    this.taken.push(ids);
    return of({ updated: ids.length, profilesCreated: 1, skipped: [] });
  }
}

/** Confirms at once, running the action the way the dialog would. */
class FakeConfirm {
  asked = 0;
  async ask(options: { action?: () => Observable<unknown> | Promise<unknown> }) {
    this.asked++;
    const work = options.action?.();
    if (work) await (isObservable(work) ? firstValueFrom(work) : work);
    return true;
  }
}

let fixture: ComponentFixture<ReferenceUpdatesPage> | null = null;
afterEach(() => {
  fixture?.destroy();
  fixture = null;
});

async function render(api: FakeApi, perms: string[] = [PERM.catalogueView, PERM.catalogueImport]) {
  const confirm = new FakeConfirm();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideRouter([]),
      { provide: CatalogueApi, useValue: api },
      { provide: ConfirmService, useValue: confirm },
      { provide: PermissionsService, useValue: { has: (key: string) => perms.includes(key) } },
    ] as never[],
  });
  const f = TestBed.createComponent(ReferenceUpdatesPage);
  fixture = f;
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
  return { f, confirm, host: f.nativeElement as HTMLElement };
}

const click = async (f: ComponentFixture<unknown>, el: Element | null) => {
  expect(el).toBeTruthy();
  (el as HTMLElement).querySelector('button')?.click() ?? (el as HTMLElement).click();
  await f.whenStable();
  f.detectChanges();
};

describe('the Platform updates screen', () => {
  it('opens on what a patient sees: the parameters the platform splits by sex and age', async () => {
    const { host } = await render(new FakeApi());
    const shown = host.querySelectorAll('[data-reference-update]');
    expect(shown).toHaveLength(2); // PTT and WBC; the LDH wording is under "all"
    expect(host.textContent).toContain('Premature');
    expect(host.querySelectorAll('[data-side="platform"] [data-range-row]').length).toBeGreaterThan(0);
    expect(host.textContent).toContain('25 – 35');
    expect(host.textContent).not.toContain('[object Object]');
  });

  it('shows every difference under "all", and finds one by code', async () => {
    const { f, host } = await render(new FakeApi());
    await click(f, host.querySelector('[data-filter="all"]'));
    expect(host.querySelectorAll('[data-reference-update]')).toHaveLength(3);
    expect(host.querySelector('[data-badge="changed-here"]')).toBeTruthy();

    (f.componentInstance as unknown as { setSearch(v: string): void }).setSearch('675');
    f.detectChanges();
    expect(host.querySelectorAll('[data-reference-update]')).toHaveLength(1);
  });

  it('never offers a parameter reported in another unit', async () => {
    const { f, host } = await render(new FakeApi());
    const sections = [...host.querySelectorAll('[data-reference-update]')];
    const wbc = sections.find((s) => s.textContent?.includes('136'))!;
    expect(wbc.querySelector('[data-unit-differs]')).toBeTruthy();
    expect(wbc.querySelector('[data-take-one]')).toBeNull();

    // "Select everything shown" picks only what can be taken.
    await click(f, host.querySelector('[data-select-shown] input') ?? host.querySelector('[data-select-shown]'));
    const page = f.componentInstance as unknown as { picked(): ReadonlySet<string> };
    expect([...page.picked()]).toEqual(['p-ptt']);
  });

  it('takes one parameter after asking, then lists again', async () => {
    const api = new FakeApi();
    const { f, host, confirm } = await render(api);
    const pttSection = [...host.querySelectorAll('[data-reference-update]')].find((s) => s.textContent?.includes('144'))!;
    await click(f, pttSection.querySelector('[data-take-one]'));
    await f.whenStable();
    expect(confirm.asked).toBe(1);
    expect(api.taken).toEqual([['p-ptt']]);
  });

  it('shows the rows to whoever may only look, without a way to take them', async () => {
    const { host } = await render(new FakeApi(), [PERM.catalogueView]);
    expect(host.querySelectorAll('[data-reference-update]').length).toBeGreaterThan(0);
    expect(host.querySelector('[data-take-one]')).toBeNull();
    expect(host.querySelector('[data-take-selected]')).toBeNull();
  });

  it('says when the copy matches the platform, and when the list could not be loaded', async () => {
    const none = new FakeApi();
    none.answer = () => of([]);
    expect((await render(none)).host.querySelector('[data-updates-none]')).toBeTruthy();

    const failing = new FakeApi();
    failing.answer = () => throwError(() => new Error('offline'));
    expect((await render(failing)).host.querySelector('[data-updates-failed]')).toBeTruthy();
  });
});

describe('a range as the report prints it', () => {
  it('prefers the words, then the bounds, then the normal answers', () => {
    const profile = { code: 'ALL', name: 'All' };
    expect(rangeText({ profile, normalFrom: 1, normalTo: 2, displayText: ' Adults\r\n 1 - 2 ' })).toBe('Adults\n1 - 2');
    expect(rangeText({ profile, normalFrom: 25, normalTo: 35 })).toBe('25 – 35');
    expect(rangeText({ profile, normalTo: 40 })).toBe('≤ 40');
    expect(rangeText({ profile, normalFrom: 0 })).toBe('≥ 0');
    expect(rangeText({ profile, textOptions: ['Negative', 'Nil'] })).toBe('Negative / Nil');
    expect(criticalText({ profile, criticalLow: 6.1, criticalHigh: 21.4 })).toBe('< 6.1 · > 21.4');
    expect(criticalText({ profile })).toBe('');
  });

  it('searches Arabic names however the letters are written', () => {
    expect(searchKey('الهيموجلوبين أ')).toBe(searchKey('الهيموجلوبين ا'));
  });
});

describe('the Platform updates copy', () => {
  const keys = (node: unknown, prefix = ''): string[] =>
    node && typeof node === 'object'
      ? Object.entries(node).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
      : [prefix];

  it('is in both languages', () => {
    type Bundle = { lis: { referenceUpdates: unknown; catalogueImport: Record<string, unknown> } };
    const ar = arBundle as unknown as Bundle;
    const en = enBundle as unknown as Bundle;
    expect(keys(en.lis.referenceUpdates).sort()).toEqual(keys(ar.lis.referenceUpdates).sort());
    expect(ar.lis.catalogueImport['reviewUpdates']).toBeTruthy();
    expect(en.lis.catalogueImport['reviewUpdates']).toBeTruthy();
  });
});
