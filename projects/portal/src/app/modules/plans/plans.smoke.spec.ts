import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { COUNTRY_CODES } from '../../core/models/countries';
import { PlansApi } from './data-access/plans.api';
import { activeOffer, offlinePriceText, PLAN_HOSTINGS, PLAN_LICENCE_EDITIONS, PlanRow } from './data-access/plans.models';
import { PlanFormModal } from './plan-form-modal';
import { PlansPage } from './plans-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const online: PlanRow = {
  _id: 'p1',
  code: 'ONLINE-1',
  name: { ar: 'أونلاين — فرع واحد', en: 'Online — one branch' },
  features: ['patients'],
  limits: { branches: 1 },
  monthlyPrice: 350,
  yearlyPrice: 3500,
  currency: 'EGP',
  isPublic: true,
  trialDays: 14,
  sortOrder: 1,
  status: 'active',
} as PlanRow;

const offline: PlanRow = {
  ...online,
  _id: 'p2',
  code: 'OFFLINE-2',
  name: { ar: 'أوفلاين — جهازين على شبكة المعمل', en: 'Offline — two PCs' },
  hosting: 'offline',
  licenceEdition: 'offline-host',
  maxDevices: 1,
  monthlyPrice: 0,
  oneTimePrice: 4500,
  offerPrice: 3500,
  offerEndsOn: null,
  yearlyPrice: 1800,
  trialDays: 0,
  sortOrder: 12,
} as PlanRow;

function configure(api: Partial<Record<keyof PlansApi, unknown>>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: PlansApi, useValue: { featureCatalogue: () => of([]), ...api } },
    ] as never[],
  });
}

const dialogRef = () => ({ disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close: vi.fn(), closed: EMPTY });

async function openForm(value: string, api: Partial<Record<keyof PlansApi, unknown>>) {
  configure(api);
  TestBed.overrideProvider(DIALOG_DATA, { useValue: { value } });
  TestBed.overrideProvider(DialogRef, { useValue: dialogRef() });
  const fixture = TestBed.createComponent(PlanFormModal);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const tap = async (selector: string) => {
    el.querySelector<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const modal = fixture.componentInstance as unknown as {
    form: { patchValue(v: Record<string, unknown>): void; getRawValue(): Record<string, unknown> };
    store: { save(): void };
  };
  /** The country is a searchable list now (22 of them): choosing is setting its control. */
  const choose = async (country: string) => {
    modal.form.patchValue({ country });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, el, tap, choose, modal };
}

describe('Packages — smoke', () => {
  it('lists both kinds: where each runs, and an offline one’s offer beside its official price', async () => {
    configure({ list: () => of({ items: [online, offline], pagination: null }) });
    const fixture = TestBed.createComponent(PlansPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-plan-row="ONLINE-1"] [data-plan-hosting]')?.textContent).toContain('portal.plans.hosting.online');
    expect(el.querySelector('[data-plan-row="OFFLINE-2"] [data-plan-hosting]')?.textContent).toContain('portal.plans.hosting.offline');
    const offer = el.querySelector('[data-plan-offer]')?.textContent ?? '';
    expect(offer).toContain('3,500');
    expect(offer).toContain('4,500');
    // Each says where it is sold; one from before says nothing, and is Egypt's.
    expect(el.querySelector('[data-plan-row="OFFLINE-2"] [data-plan-country]')?.getAttribute('data-plan-country')).toBe('EG');
    // The country to filter by is a field of the filter menu, with the others (the owner, 2026-11-29) —
    // no longer a select of its own in the toolbar.
    expect(el.querySelector('app-toolbar > sa-select[data-plan-country-filter]')).toBeNull();
    // …in the package's own line, beside its name — not in a badge apart.
    expect(el.querySelector('[data-plan-row="OFFLINE-2"] [data-plan-country]')?.textContent).toContain('portal.countries.EG');
    // A long description keeps to a narrow column and two lines; the whole of it is on hover.
    for (const description of Array.from(el.querySelectorAll<HTMLElement>('[data-plan-description]'))) {
      expect(description.classList).toContain('max-w-md');
      expect(description.classList).toContain('line-clamp-2');
      expect(description.getAttribute('title')).toBe(description.textContent?.trim());
    }
    // Priced once, it is not "unpriced" for having no month.
    expect(el.textContent).not.toContain('portal.plans.unpriced');
  });

  it('makes an offline package: chosen with a tap, priced once with an offer, a server with its PCs — no features to tick', async () => {
    const create = vi.fn((_body: unknown) => of(offline));
    const { el, tap, modal } = await openForm('new', { create });
    expect(el.querySelector('[data-offline-pricing]')).toBeNull();
    await tap('[data-plan-hosting-choice] [data-choice="offline"]');
    expect(el.querySelector('[data-offline-pricing]')).toBeTruthy();
    expect(el.querySelector('[data-offline-features]')).toBeTruthy();
    expect(el.querySelector('[data-plan-devices]')).toBeTruthy();
    modal.form.patchValue({ name: { ar: 'أوفلاين — جهازين', en: 'Offline — two PCs' }, code: 'offline-2', oneTimePrice: 4500, offerPrice: 3500, maxDevices: 1 });
    modal.store.save();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'OFFLINE-2',
        hosting: 'offline',
        oneTimePrice: 4500,
        offerPrice: 3500,
        offerEndsOn: null,
        licenceEdition: 'offline-host',
        maxDevices: 1,
        monthlyPrice: 0,
        trialDays: 0,
      }),
    );
  });

  it('one PC pairs with nothing: no PC field, and none sent', async () => {
    const create = vi.fn((_body: unknown) => of(offline));
    const { el, tap, modal } = await openForm('new', { create });
    await tap('[data-plan-hosting-choice] [data-choice="offline"]');
    await tap('[data-plan-edition] [data-choice="offline-standalone"]');
    expect(el.querySelector('[data-plan-devices]')).toBeNull();
    modal.form.patchValue({ name: { ar: 'أوفلاين — جهاز', en: 'Offline — one PC' }, code: 'OFFLINE-1', oneTimePrice: 4500, maxDevices: 3 });
    modal.store.save();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ licenceEdition: 'offline-standalone', maxDevices: null, offerPrice: null }));
  });

  it('an online package keeps its month, its trial and its features — and where it runs is not changed on an edit', async () => {
    const update = vi.fn((_id: unknown, _body: unknown) => of(online));
    const { el, modal } = await openForm('p1', { get: () => of(online), update });
    expect(el.querySelector('[data-plan-hosting-choice]')).toBeNull();
    expect(el.querySelector('[data-offline-pricing]')).toBeNull();
    modal.store.save();
    const body = update.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body).toMatchObject({ hosting: 'online', monthlyPrice: 350, trialDays: 14, features: ['patients'] });
    expect('offerPrice' in body).toBe(false);
  });

  it('opens an offline package as it was saved', async () => {
    const { el, modal } = await openForm('p2', { get: () => of(offline) });
    expect(el.querySelector('[data-offline-pricing]')).toBeTruthy();
    expect(modal.form.getRawValue()).toMatchObject({ hosting: 'offline', oneTimePrice: 4500, offerPrice: 3500, maxDevices: 1 });
  });
});

describe('Packages — by country', () => {
  it('makes an Iraqi package: chosen from the list, priced in dinars', async () => {
    const create = vi.fn((_body: unknown) => of(offline));
    const { el, tap, choose, modal } = await openForm('new', { create });
    await choose('IQ');
    expect(modal.form.getRawValue()['currency']).toBe('IQD');
    await tap('[data-plan-hosting-choice] [data-choice="offline"]');
    expect(el.querySelector('[data-offline-pricing]')).toBeTruthy();
    modal.form.patchValue({ name: { ar: 'أوفلاين — جهاز', en: 'Offline — one PC' }, code: 'IQ-OFFLINE-1', oneTimePrice: 450000, offerPrice: 350000 });
    modal.store.save();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ country: 'IQ', currency: 'IQD', hosting: 'offline', oneTimePrice: 450000, offerPrice: 350000 }));
  });

  it('sells nothing online in Qatar: choosing it leaves offline alone, and chooses it', async () => {
    const { el, choose, modal } = await openForm('new', {});
    expect(el.querySelector('[data-plan-hosting-choice] [data-choice="online"]')).toBeTruthy();
    await choose('QA');
    expect(el.querySelector('[data-plan-hosting-choice] [data-choice="online"]')).toBeNull();
    expect(modal.form.getRawValue()).toMatchObject({ country: 'QA', currency: 'QAR', hosting: 'offline' });
    expect(el.querySelector('[data-offline-pricing]')).toBeTruthy();
  });

  it('opens a package in its own country, which an edit does not offer to change', async () => {
    const { el, modal } = await openForm('p2', { get: () => of({ ...offline, country: 'IQ', currency: 'IQD' } as PlanRow) });
    expect(el.querySelector('[data-plan-country-choice]')).toBeNull();
    expect(el.querySelector('[data-plan-country]')?.textContent).toContain('portal.countries.IQ');
    expect(modal.form.getRawValue()).toMatchObject({ country: 'IQ', currency: 'IQD' });
  });

  it('says an Iraqi offer in dinars, and the Space Link year too', () => {
    const iraqi = { ...offline, country: 'IQ', currency: 'IQD', oneTimePrice: 450000, offerPrice: 350000, yearlyPrice: 120000 } as PlanRow;
    const said = offlinePriceText(iraqi, '2026-11-27');
    expect(said.ar).toContain('350,000 د.ع');
    expect(said.ar).toContain('450,000');
    expect(said.ar).toContain('120,000 د.ع في السنة');
    expect(said.ar).toContain('المختبر');
    expect(said.en).toContain('350,000 IQD once');
    expect(offlinePriceText({ ...iraqi, country: 'QA', currency: 'QAR', oneTimePrice: 4500, offerPrice: 3500, yearlyPrice: 1800 } as PlanRow, '2026-11-27').en).toContain('3,500 QAR once');
  });

  it('says a Yemeni offer in dollars — the rial has two rates', () => {
    const yemeni = { ...offline, country: 'YE', currency: 'USD', oneTimePrice: 150, offerPrice: 120, yearlyPrice: 40 } as PlanRow;
    const said = offlinePriceText(yemeni, '2026-11-28');
    expect(said.ar).toContain('120 دولار مرة واحدة');
    expect(said.ar).toContain('40 دولار في السنة');
    expect(said.ar).toContain('المختبر');
    expect(said.en).toContain('120 USD once');
  });
});

describe('an offer', () => {
  it('lasts to its last day, then the official price is the price', () => {
    expect(activeOffer({ offerPrice: 3500, offerEndsOn: '2026-12-31' }, '2026-12-31')).toBe(3500);
    expect(activeOffer({ offerPrice: 3500, offerEndsOn: '2026-12-31' }, '2027-01-01')).toBeNull();
    expect(activeOffer({ offerPrice: 3500, offerEndsOn: null }, '2030-01-01')).toBe(3500);
    expect(activeOffer({ offerPrice: null, offerEndsOn: null })).toBeNull();
  });

  it('is said with the price it is taken from, and the yearly plan after the first year', () => {
    const said = offlinePriceText({ ...offline, offerEndsOn: '2026-12-31' }, '2026-11-27');
    expect(said.ar).toContain('3,500');
    expect(said.ar).toContain('4,500');
    expect(said.ar).toContain('2026-12-31');
    expect(said.ar).toContain('1,800');
    expect(offlinePriceText(offline, '2026-11-27').en).toContain('3,500 EGP once');
    expect(offlinePriceText({ ...offline, offerPrice: null }, '2026-11-27').en).toMatch(/^4,500 EGP once\./);
  });

  it('says WhatsApp comes with the program, and Space Link is a yearly subscription of its own (2026-12-04)', () => {
    const said = offlinePriceText(offline, '2026-11-27');
    expect(said.ar).toContain('يشمل إرسال النتائج على واتساب');
    expect(said.ar).toContain('اشتراك سنوي منفصل بـ 1,800');
    expect(said.ar).not.toContain('سنة أولى');
    expect(said.en).toContain('Results on WhatsApp included');
    expect(offlinePriceText({ ...offline, yearlyPrice: 0 }, '2026-11-27').ar).not.toContain('سبيس لينك');
  });
});

describe('the words', () => {
  it('has both kinds, both editions and every new field in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const p = bundle['portal']['plans'];
      for (const key of PLAN_HOSTINGS) expect(p['hosting'][key], key).toBeTruthy();
      for (const key of PLAN_LICENCE_EDITIONS) expect(p['editions'][key], key).toBeTruthy();
      for (const key of ['hosting', 'oneTimePrice', 'spaceLinkPrice', 'offerPrice', 'offerEndsOn', 'licenceEdition', 'maxDevices']) expect(p['fields'][key], key).toBeTruthy();
      for (const key of ['hostingHint', 'offlinePricingHint', 'licenceTitle', 'offlineFeatures', 'offerUntil', 'offerOpen', 'spaceLinkYearly']) expect(p[key], key).toBeTruthy();
      expect(p['period']['once']).toBeTruthy();
      expect(p['countryHint']).toBeTruthy();
      for (const key of [...COUNTRY_CODES, 'label']) expect(bundle['portal']['countries'][key], key).toBeTruthy();
    }
  });
});
