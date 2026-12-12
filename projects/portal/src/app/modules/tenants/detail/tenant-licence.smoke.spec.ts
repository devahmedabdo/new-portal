import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PlansApi } from '../../plans/data-access/plans.api';
import { FeatureGroup } from '../../plans/data-access/plans.models';
import { TenantsApi } from '../data-access/tenants.api';
import { ActivationKeyState, LicencesOverview, OfflineLicence } from '../data-access/tenants.models';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { IssueLicenceData, IssueLicenceModal, parseActivationRequest } from './issue-licence-modal';
import { TenantLicencePanel } from './tenant-licence-panel';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ID = '0123456789abcdef01234567';
const request = (id = ID, code = 'alnoor') =>
  JSON.stringify({ schema: 1, laboratory: { id, code, name: 'Al Noor' }, installation: 'abcdefghijklmnopqrstuvwxyz', installationKey: 'MCow', createdAt: '2026-10-15T09:00:00.000Z', signature: 'c2ln' });

function configure(api: Partial<Record<keyof TenantsApi, unknown>>, dialog?: IssueLicenceData, extra: unknown[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: TenantsApi, useValue: api },
      ...(dialog
        ? [
            { provide: DIALOG_DATA, useValue: dialog },
            { provide: DialogRef, useValue: { disableClose: false, backdropClick: new Subject(), keydownEvents: new Subject(), close: () => undefined, closed: EMPTY } },
          ]
        : []),
      ...extra,
    ] as never[],
  });
}

const text = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.textContent ?? '';

const OVERVIEW: LicencesOverview = {
  offline: true,
  signer: { configured: true, kid: '2026-1', trusted: true, problem: null },
  defaults: { fromPackage: true, features: ['patients', 'visits'], users: 5, expires: '2027-10-15' },
  licences: [],
};
const LICENCE: OfflineLicence = {
  _id: 'l1',
  licenseId: 'uuid',
  laboratoryId: ID,
  kid: '2026-1',
  edition: 'offline-host',
  features: 'all',
  limits: { maxDevices: 3 },
  issuedAt: '2026-10-15T09:00:00.000Z',
  expiresAt: '2027-10-15T23:59:59.999Z',
  graceDays: 14,
  installation: 'abcdefghijklmnop',
  note: 'contract 41',
};

function panel(overview: LicencesOverview, activation: ActivationKeyState | null = null, extra: unknown[] = []) {
  configure({ licences: () => of(overview), activation: () => of({ activation }) }, undefined, extra);
  const fixture = TestBed.createComponent(TenantLicencePanel);
  fixture.componentRef.setInput('tenantId', ID);
  fixture.componentRef.setInput('code', 'alnoor');
  fixture.detectChanges();
  return fixture;
}

describe('an offline laboratory’s licences, in the portal', () => {
  it('a reservation offers to issue one, and lists none yet', () => {
    const fixture = panel(OVERVIEW);
    expect(text(fixture)).toContain('portal.tenants.licence.title');
    expect(text(fixture)).toContain('portal.tenants.licence.issue');
    expect(text(fixture)).toContain('portal.tenants.licence.none');
  });

  it('lists what was issued, each to be saved again', () => {
    const fixture = panel({ ...OVERVIEW, licences: [LICENCE] });
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    expect(text(fixture)).toContain('portal.tenants.licence.editions.offline-host');
    expect(text(fixture)).toContain('contract 41');
    expect(text(fixture)).toContain('abcdefgh…');
    expect(text(fixture)).toContain('portal.tenants.licence.download');
  });

  it('says why it cannot issue, and the button cannot be pressed', () => {
    const fixture = panel({ ...OVERVIEW, signer: { configured: false, kid: null, trusted: false, problem: 'Licence issuing is not set up on this platform.' } });
    expect(text(fixture)).toContain('portal.tenants.licence.unavailable');
    expect(text(fixture)).toContain('Licence issuing is not set up on this platform.');
    const button = fixture.nativeElement.querySelector('sa-btn button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('a customer that never ran on its own server shows nothing', () => {
    expect(text(panel({ ...OVERVIEW, offline: false })).trim()).toBe('');
  });

  it('nothing at all without licences:view (the request is refused)', () => {
    const refused = () => ({ pipe: () => ({ subscribe: (o: { error: (e: unknown) => void }) => o.error({ status: 403 }) }) });
    configure({ licences: refused, activation: refused });
    const fixture = TestBed.createComponent(TenantLicencePanel);
    fixture.componentRef.setInput('tenantId', ID);
    fixture.detectChanges();
    expect(text(fixture).trim()).toBe('');
  });
});

describe('issuing a licence from an activation request', () => {
  const data: IssueLicenceData = { tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults };
  function modal() {
    configure({}, data);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    return fixture;
  }
  type Modal = { form: { controls: Record<string, { setValue(v: unknown): void; valid: boolean; value: unknown }> } };

  it('renders, with the package’s terms filled in', () => {
    const fixture = modal();
    const form = (fixture.componentInstance as unknown as Modal).form;
    expect(fixture.nativeElement.querySelector('textarea')).not.toBeNull();
    expect(form.controls['expires'].value).toBe('2027-10-15');
    expect(form.controls['featureSource'].value).toBe('package');
    expect(form.controls['users'].value).toBe(5);
    expect(text(fixture)).toContain('portal.tenants.licence.fromPackage');
  });

  it('an offline package fills the terms: the edition, the PCs paired, no end, every feature — and its price is said', () => {
    // The packages are the portal's own (Packages, hosting offline), from GET /plans.
    const offline3 = {
      _id: 'p3',
      code: 'OFFLINE-3',
      name: { ar: 'أوفلاين — 3 أجهزة على شبكة المعمل', en: 'Offline — three PCs' },
      hosting: 'offline',
      licenceEdition: 'offline-host',
      maxDevices: 2,
      oneTimePrice: 5250,
      offerPrice: 4250,
      offerEndsOn: null,
      yearlyPrice: 1800,
      limits: { branches: 1 },
      features: [],
      monthlyPrice: 0,
      currency: 'EGP',
      isPublic: true,
      trialDays: 0,
      sortOrder: 13,
      status: 'active',
    };
    configure({}, data, [{ provide: PlansApi, useValue: { featureCatalogue: () => of([]), offlinePackages: () => of([offline3]) } }]);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const page = fixture.componentInstance as unknown as Modal & {
      package: { setValue(v: string): void };
      packages(): readonly { id: string }[];
    };
    expect(page.packages().map((p) => p.id)).toEqual(['plan:OFFLINE-3', 'trial', 'no-space-link']);
    page.package.setValue('plan:OFFLINE-3');
    fixture.detectChanges();
    const form = page.form;
    expect(form.controls['edition'].value).toBe('offline-host');
    expect(form.controls['maxDevices'].value).toBe(2); // three PCs: the server and two paired with it
    expect(form.controls['branches'].value).toBe(1);
    expect(form.controls['noEnd'].value).toBe(true);
    expect(form.controls['featureSource'].value).toBe('all');
    // The offer is what is said, beside the official price it is taken from.
    const price = fixture.nativeElement.querySelector('[data-package-price]')?.textContent ?? '';
    expect(price).toContain('4,250');
    expect(price).toContain('5,250');

    page.package.setValue('trial');
    fixture.detectChanges();
    expect(form.controls['noEnd'].value).toBe(false);
    expect(form.controls['expires'].value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('offers the customer’s own country’s packages — Egypt’s for one that says none', () => {
    const offlinePackages = vi.fn((_country: string) => of([]));
    configure({}, { ...data, country: 'IQ' }, [{ provide: PlansApi, useValue: { featureCatalogue: () => of([]), offlinePackages } }]);
    TestBed.createComponent(IssueLicenceModal).detectChanges();
    expect(offlinePackages).toHaveBeenCalledWith('IQ');

    offlinePackages.mockClear();
    configure({}, data, [{ provide: PlansApi, useValue: { featureCatalogue: () => of([]), offlinePackages } }]);
    TestBed.createComponent(IssueLicenceModal).detectChanges();
    expect(offlinePackages).toHaveBeenCalledWith('EG');
  });

  it('reads the request, and says what is wrong with one in words', () => {
    const fixture = modal();
    const form = (fixture.componentInstance as unknown as Modal).form;

    form.controls['request'].setValue('not json');
    fixture.detectChanges();
    expect(form.controls['request'].valid).toBe(false);
    expect(text(fixture)).toContain('portal.tenants.licence.requestInvalid');

    form.controls['request'].setValue(request('6a3a23fb5248934a9c821eff', 'other'));
    fixture.detectChanges();
    expect(form.controls['request'].valid).toBe(false);
    expect(text(fixture)).toContain('portal.tenants.licence.requestOther');

    form.controls['request'].setValue(request());
    fixture.detectChanges();
    expect(form.controls['request'].valid).toBe(true);
    expect(text(fixture)).toContain('alnoor');
    expect(text(fixture)).toContain('abcdefghijklmnop…');
  });

  it('asks how many PCs only for a server that serves them, and no date for no end', () => {
    const fixture = modal();
    const form = (fixture.componentInstance as unknown as Modal).form;
    expect(text(fixture)).not.toContain('portal.tenants.licence.fields.maxDevices');
    form.controls['edition'].setValue('offline-host');
    fixture.detectChanges();
    expect(text(fixture)).toContain('portal.tenants.licence.fields.maxDevices');

    expect(fixture.nativeElement.querySelector('sa-datepicker')).not.toBeNull();
    form.controls['noEnd'].setValue(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('sa-datepicker')).toBeNull();
    expect(text(fixture)).toContain('portal.tenants.licence.noEndHint');
  });

  it('sends what the admin API takes: the request as JSON, the package’s features, no PCs for one PC, no date for no end', async () => {
    const sent: unknown[] = [];
    configure({ issueLicence: (_id: string, payload: unknown) => (sent.push(payload), of({ licence: LICENCE, file: '{}', fileName: 'x.slic' })) }, data);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const instance = fixture.componentInstance as unknown as Modal & { store: { save(): void } };
    const form = instance.form;
    form.controls['request'].setValue(request());
    form.controls['maxDevices'].setValue(4);
    form.controls['noEnd'].setValue(true);
    form.controls['note'].setValue('  contract 41  ');
    instance.store.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([
      {
        request: JSON.parse(request()),
        edition: 'offline-standalone',
        expires: null,
        features: ['patients', 'visits'],
        linkUntil: null,
        users: 5,
        graceDays: 14,
        note: 'contract 41',
      },
    ]);

    form.controls['edition'].setValue('offline-host');
    form.controls['noEnd'].setValue(false);
    form.controls['featureSource'].setValue('all');
    form.controls['users'].setValue('');
    instance.store.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent[1]).toMatchObject({ edition: 'offline-host', maxDevices: 4, expires: '2027-10-15', features: 'all' });
    expect(sent[1]).not.toHaveProperty('users');
  });

  it('knows an activation request when it sees one', () => {
    expect(parseActivationRequest(request())?.laboratory.code).toBe('alnoor');
    expect(parseActivationRequest('{"schema":1}')).toBeNull();
    expect(parseActivationRequest('')).toBeNull();
  });
});

describe('the activation key (serial key), in the portal', () => {
  const KEY: ActivationKeyState = {
    _id: 'k1',
    keyHint: 'ABCD',
    terms: { edition: 'offline-host', expires: '2027-10-15', features: 'all', maxDevices: 2, graceDays: 14 },
    createdAt: '2026-10-26T10:00:00.000Z',
    activatedAt: '2026-10-26T12:00:00.000Z',
    installation: 'fedcba9876543210',
    licenceId: 'l1',
    activations: 1,
    resetAt: null,
  };
  const keyText = (fixture: { nativeElement: HTMLElement }) => (fixture.nativeElement.querySelector('[data-activation]') as HTMLElement | null)?.textContent ?? '';

  it('a reservation with no key yet offers to create one', () => {
    const fixture = panel(OVERVIEW);
    expect(fixture.nativeElement.querySelector('[data-activation]')).not.toBeNull();
    expect(keyText(fixture)).toContain('portal.tenants.activation.create');
    expect(fixture.nativeElement.querySelector('[data-no-key]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-reset-key]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-revoke-key]')).toBeNull();
  });

  it('a key in use: by its last four only, activated, on which installation, its terms; reset and revoke', () => {
    const fixture = panel(OVERVIEW, KEY);
    expect(keyText(fixture)).toContain('SLK-…ABCD');
    expect(keyText(fixture)).toContain('portal.tenants.activation.activated');
    expect(keyText(fixture)).toContain('fedcba98…');
    expect(keyText(fixture)).toContain('portal.tenants.licence.editions.offline-host');
    expect(keyText(fixture)).toContain('portal.tenants.activation.replace');
    expect(fixture.nativeElement.querySelector('[data-reset-key]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-revoke-key]')).not.toBeNull();
  });

  it('a key not used yet: no reset (there is nothing to reset)', () => {
    const fixture = panel(OVERVIEW, { ...KEY, activatedAt: null, installation: null, licenceId: null, activations: 0 });
    expect(keyText(fixture)).toContain('portal.tenants.activation.waiting');
    expect(fixture.nativeElement.querySelector('[data-reset-key]')).toBeNull();
  });

  it('cannot make a key the platform could not sign for', () => {
    const fixture = panel({ ...OVERVIEW, signer: { configured: false, kid: null, trusted: false, problem: 'not set up' } });
    expect((fixture.nativeElement.querySelector('[data-create-key] button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a key just made is shown this once, to copy — and replacing a live one asks first', async () => {
    let asked = 0;
    const made = { key: 'SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81', activation: { ...KEY, keyHint: '5CJ81'.slice(-4), activatedAt: null, installation: null, licenceId: null, activations: 0 } };
    const fixture = panel(OVERVIEW, KEY, [
      { provide: ModalService, useValue: { open: () => ({ closed: of(made) }) } },
      { provide: ConfirmService, useValue: { ask: async () => (asked++, true) } },
    ]);
    await (fixture.componentInstance as unknown as { createKey(): Promise<void> }).createKey();
    fixture.detectChanges();
    expect(asked).toBe(1);
    expect((fixture.nativeElement.querySelector('[data-new-key]') as HTMLElement).textContent?.trim()).toBe(made.key);
    expect(keyText(fixture)).toContain('portal.tenants.activation.keyOnce');
    expect(keyText(fixture)).toContain('portal.tenants.activation.waiting');
  });
});

describe('making an activation key: the same terms, no request', () => {
  const data: IssueLicenceData = { tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'activation' };
  type Modal = { form: { valid: boolean; controls: Record<string, { setValue(v: unknown): void }> }; store: { save(): void } };

  it('asks for no activation request, and is valid without one', () => {
    configure({}, data);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    expect(text(fixture)).toContain('portal.tenants.activation.createHint');
    expect((fixture.componentInstance as unknown as Modal).form.valid).toBe(true);
  });

  it('sends the terms to the key, never a request', async () => {
    const sent: unknown[] = [];
    configure({ createActivation: (_id: string, payload: unknown) => (sent.push(payload), of({ key: 'SLK-…', activation: null })), issueLicence: () => { throw new Error('issued a licence'); } }, data);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const instance = fixture.componentInstance as unknown as Modal;
    instance.form.controls['edition'].setValue('offline-host');
    instance.form.controls['maxDevices'].setValue(3);
    instance.store.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([{ edition: 'offline-host', maxDevices: 3, expires: '2027-10-15', features: ['patients', 'visits'], linkUntil: null, users: 5, graceDays: 14 }]);
  });
});

describe('changing a running laboratory’s terms: a feature added, no request', () => {
  const CATALOGUE: FeatureGroup[] = [
    { group: { ar: 'المعامل', en: 'Laboratory' }, features: [{ code: 'labs.core', name: { ar: 'الأساسي', en: 'Core' }, modules: [] }] },
    { group: { ar: 'التكاملات', en: 'Integrations' }, features: [{ code: 'integrations.whatsapp', name: { ar: 'واتساب', en: 'WhatsApp' }, modules: [] }] },
  ];
  const CURRENT: OfflineLicence = { ...LICENCE, features: ['labs.core'], limits: { maxDevices: 3, users: 8 }, graceDays: 10 };
  const data: IssueLicenceData = { tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'reissue', current: CURRENT };
  const plans = { provide: PlansApi, useValue: { featureCatalogue: () => of(CATALOGUE), offlinePackages: () => of([]) } };
  type Modal = {
    form: { valid: boolean; hasError(code: string): boolean; controls: Record<string, { setValue(v: unknown): void; value: unknown }> };
    store: { save(): void };
  };

  it('is offered once the customer has a licence, and only then', () => {
    expect(panel(OVERVIEW).nativeElement.querySelector('[data-reissue]')).toBeNull();
    const fixture = panel({ ...OVERVIEW, licences: [LICENCE] });
    expect(fixture.nativeElement.querySelector('[data-reissue]')).not.toBeNull();
    expect(text(fixture)).toContain('portal.tenants.licence.reissue');
  });

  it('opens on a licence the API lists with no limits at all — one PC, any number of users', () => {
    // Mongoose drops an empty `limits` when it saves: such a row came back without one, and
    // reading `limits.maxDevices` off it threw — the form never opened.
    const { limits: _none, ...unlimited } = { ...LICENCE, edition: 'offline-standalone' as const };
    configure({}, { ...data, current: unlimited }, [plans]);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    expect(() => fixture.detectChanges()).not.toThrow();
    const form = (fixture.componentInstance as unknown as Modal).form;
    expect(form.controls['edition'].value).toBe('offline-standalone');
    expect(form.controls['maxDevices'].value).toBeNull();
    expect(form.controls['users'].value).toBeNull();
    // …and the list draws the row too.
    const list = panel({ ...OVERVIEW, licences: [unlimited, { ...unlimited, _id: 'l2', licenseId: 'uuid-2', edition: 'offline-host' }] });
    expect(text(list)).toContain('portal.tenants.licence.noLimit');
  });

  it('starts from the current licence’s terms, asks for no request, and ticks its features', () => {
    configure({}, data, [plans]);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const form = (fixture.componentInstance as unknown as Modal).form;
    expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-reissue]')).not.toBeNull();
    expect(form.controls['edition'].value).toBe('offline-host');
    expect(form.controls['maxDevices'].value).toBe(3);
    expect(form.controls['users'].value).toBe(8);
    expect(form.controls['graceDays'].value).toBe(10);
    expect(form.controls['expires'].value).toBe('2027-10-15');
    expect(form.controls['featureSource'].value).toBe('custom');
    expect(form.valid).toBe(true);
    expect(fixture.nativeElement.querySelector('[data-feature-picker]')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('[data-feature]').length).toBe(2);
  });

  it('sends the new terms for THAT server — WhatsApp added — to the re-issue, never a request', async () => {
    const sent: unknown[] = [];
    configure(
      {
        reissueLicence: (_id: string, payload: unknown) => (sent.push(payload), of({ licence: LICENCE, file: '{}', fileName: 'x.slic' })),
        issueLicence: () => {
          throw new Error('issued from a request');
        },
      },
      data,
      [plans],
    );
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const instance = fixture.componentInstance as unknown as Modal & { toggle(code: string, on: boolean): void };
    instance.toggle('integrations.whatsapp', true);
    instance.store.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([
      {
        edition: 'offline-host',
        expires: '2027-10-15',
        features: ['integrations.whatsapp', 'labs.core'],
        linkUntil: null,
        maxDevices: 3,
        users: 8,
        graceDays: 10,
        installation: CURRENT.installation,
      },
    ]);
  });

  it('a hand-picked list must name a feature', () => {
    configure({}, data, [plans]);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const instance = fixture.componentInstance as unknown as Modal & { toggle(code: string, on: boolean): void };
    instance.toggle('labs.core', false);
    fixture.detectChanges();
    expect(instance.form.valid).toBe(false);
    expect(text(fixture)).toContain('portal.tenants.licence.noFeatures');
  });

  it('a licence of every feature, re-issued, stays every feature until the operator changes it', () => {
    configure({}, { ...data, current: { ...CURRENT, features: 'all', expiresAt: null } }, [plans]);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const form = (fixture.componentInstance as unknown as Modal).form;
    expect(form.controls['featureSource'].value).toBe('all');
    expect(form.controls['noEnd'].value).toBe(true);
    expect(fixture.nativeElement.querySelector('sa-datepicker')).toBeNull();
    expect(form.valid).toBe(true);
  });
  it('after the package changed: the window takes the PACKAGE’s features and limits, keeps the edition and PCs', () => {
    configure({}, { ...data, takePackage: true }, [plans]);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const form = (fixture.componentInstance as unknown as Modal).form;
    expect(form.controls['featureSource'].value).toBe('package');
    expect(form.controls['features'].value).toEqual(['patients', 'visits']);
    expect(form.controls['users'].value).toBe(5);
    expect(form.controls['expires'].value).toBe('2027-10-15');
    expect(form.controls['edition'].value).toBe('offline-host');
    expect(form.controls['maxDevices'].value).toBe(3);
    expect(form.controls['graceDays'].value).toBe(10);
  });

  it('after the package changed: asks, then opens the new terms filled from the package — only once there is a licence', async () => {
    const opened: IssueLicenceData[] = [];
    let asked = 0;
    const extra = [
      { provide: ModalService, useValue: { open: (_c: unknown, config: { data: IssueLicenceData }) => (opened.push(config.data), { closed: of(undefined) }) } },
      { provide: ConfirmService, useValue: { ask: async () => (asked++, true) } },
    ];

    const none = panel(OVERVIEW, null, extra);
    none.componentInstance.offerPackageTerms();
    await none.whenStable();
    expect(asked).toBe(0);

    const fixture = panel({ ...OVERVIEW, licences: [CURRENT] }, null, extra);
    fixture.componentInstance.offerPackageTerms();
    await fixture.whenStable();
    expect(asked).toBe(1);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({ mode: 'reissue', takePackage: true, current: CURRENT });
  });
});

describe('Space Link: a yearly subscription with its own last day (2026-12-04)', () => {
  const CATALOGUE: FeatureGroup[] = [
    { group: { ar: 'المعامل', en: 'Laboratory' }, features: [{ code: 'labs.core', name: { ar: 'الأساسي', en: 'Core' }, modules: [] }] },
    {
      group: { ar: 'التكاملات', en: 'Integrations' },
      features: [
        { code: 'integrations.whatsapp', name: { ar: 'واتساب', en: 'WhatsApp' }, modules: [] },
        { code: 'integrations.link', name: { ar: 'سبيس لينك', en: 'Space Link' }, modules: [] },
      ],
    },
  ];
  const plans = { provide: PlansApi, useValue: { featureCatalogue: () => of(CATALOGUE), offlinePackages: () => of([]) } };
  type Modal = {
    form: { valid: boolean; controls: Record<string, { setValue(v: unknown): void; value: unknown; enabled: boolean }> };
    store: { save(): void };
  };
  const ahead = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

  function open(data: IssueLicenceData, api: Partial<Record<keyof TenantsApi, unknown>> = {}) {
    configure(api, data, [plans]);
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    return { fixture, instance: fixture.componentInstance as unknown as Modal };
  }

  it('a new licence or key leaves it out: no day asked, null sent', async () => {
    const sent: unknown[] = [];
    const { fixture, instance } = open({ tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'activation' }, { createActivation: (_id: string, payload: unknown) => (sent.push(payload), of({ key: 'SLK-…', activation: null })) });
    expect(fixture.nativeElement.querySelector('[data-space-link]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-link-off]')).not.toBeNull();
    expect(instance.form.controls['link'].value).toBe(false);
    expect(instance.form.valid).toBe(true);
    instance.store.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent[0]).toMatchObject({ linkUntil: null });
  });

  it('ticked, it asks for its last day — a year ahead to start — and sends it', async () => {
    const sent: unknown[] = [];
    const { fixture, instance } = open({ tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'activation' }, { createActivation: (_id: string, payload: unknown) => (sent.push(payload), of({ key: 'SLK-…', activation: null })) });
    instance.form.controls['link'].setValue(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-space-link] sa-datepicker')).not.toBeNull();
    expect(instance.form.controls['linkUntil'].value).toBe(ahead(365));
    instance.form.controls['linkUntil'].setValue('2027-12-31');
    instance.store.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent[0]).toMatchObject({ linkUntil: '2027-12-31' });
    // A day is required while it is ticked.
    instance.form.controls['linkUntil'].setValue('');
    expect(instance.form.valid).toBe(false);
  });

  it('a re-issue keeps the subscription the licence has, until its day', () => {
    const until = `${ahead(200)}T23:59:59.999Z`;
    const { fixture, instance } = open({ tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'reissue', current: { ...LICENCE, featureEnds: { 'integrations.link': until } } });
    expect(instance.form.controls['link'].value).toBe(true);
    expect(instance.form.controls['linkUntil'].value).toBe(ahead(200));
    expect(fixture.nativeElement.querySelector('[data-link-legacy]')).toBeNull();
  });

  it('a licence from before, with Space Link and no end: starts OFF, and says so', () => {
    const { fixture, instance } = open({ tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'reissue', current: LICENCE });
    expect(instance.form.controls['link'].value).toBe(false);
    expect(fixture.nativeElement.querySelector('[data-link-legacy]')).not.toBeNull();
    expect(text(fixture)).toContain('portal.tenants.licence.linkLegacy');
  });

  it('«after Space Link ended» keeps every feature — WhatsApp too — and turns Space Link off', () => {
    const until = `${ahead(200)}T23:59:59.999Z`;
    const { instance } = open({ tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'reissue', current: { ...LICENCE, featureEnds: { 'integrations.link': until } } });
    expect(instance.form.controls['link'].value).toBe(true);
    (instance as unknown as { package: { setValue(v: string): void } }).package.setValue('no-space-link');
    expect(instance.form.controls['featureSource'].value).toBe('all');
    expect(instance.form.controls['link'].value).toBe(false);
  });

  it('is not in the feature list to tick — its own box decides', () => {
    const { fixture } = open({ tenantId: ID, code: 'alnoor', defaults: OVERVIEW.defaults, mode: 'reissue', current: { ...LICENCE, features: ['labs.core'] } });
    const ticks = [...fixture.nativeElement.querySelectorAll('[data-feature]')].map((el) => (el as HTMLElement).getAttribute('data-feature'));
    expect(ticks).toEqual(['labs.core', 'integrations.whatsapp']);
  });

  it('the licence list says until when, not included, or included with no end', () => {
    const fixture = panel({
      ...OVERVIEW,
      licences: [
        { ...LICENCE, _id: 'a', featureEnds: { 'integrations.link': '2027-06-30T23:59:59.999Z' } },
        { ...LICENCE, _id: 'b', featureEnds: { 'integrations.link': LICENCE.issuedAt } },
        { ...LICENCE, _id: 'c' },
      ],
    });
    const cells = [...fixture.nativeElement.querySelectorAll('[data-licence-link]')].map((el) => (el as HTMLElement).textContent?.trim());
    expect(cells[0]).toMatch(/2027/);
    expect(cells[1]).toBe('portal.tenants.licence.linkNone');
    expect(cells[2]).toBe('portal.tenants.licence.linkLegacyShort');
  });
});

describe('branch servers (D40), in the portal', () => {
  const BRANCH = {
    ...LICENCE,
    _id: 'l2',
    licenseId: 'uuid-2',
    edition: 'offline-branch',
    installation: 'branchinstall0001',
    issuedAt: '2026-12-11T09:00:00.000Z',
    featureEnds: { 'integrations.link': '2027-06-30T23:59:59.999Z' },
  } as OfflineLicence;
  const servers = (limit: number | null, reserved = 0) => ({
    servers: [{ installation: 'branchinstall0001', licenseId: 'uuid-2', issuedAt: BRANCH.issuedAt, expiresAt: null, linkUntil: '2027-06-30T23:59:59.999Z', machine: null }],
    reserved,
    limit,
    mainInstallation: LICENCE.installation,
  });
  const section = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.querySelector('[data-branch-servers]') as HTMLElement | null;

  it('counts them against the main licence’s branches, each with its Space Link', () => {
    const fixture = panel({ ...OVERVIEW, licences: [BRANCH, LICENCE], branchServers: servers(3, 1) });
    expect(section(fixture)).not.toBeNull();
    expect(section(fixture)?.textContent).toContain('portal.tenants.branchServers.count');
    expect(section(fixture)?.textContent).toContain('portal.tenants.branchServers.reserved');
    expect(section(fixture)?.querySelectorAll('[data-branch-server]').length).toBe(1);
    expect(section(fixture)?.textContent).toContain('branchin…');
    expect(fixture.nativeElement.querySelector('[data-branch-full]')).toBeNull();
  });

  it('every place taken: says so, and offers no more keys or licences', () => {
    const fixture = panel({ ...OVERVIEW, licences: [BRANCH, LICENCE], branchServers: servers(1) });
    expect(fixture.nativeElement.querySelector('[data-branch-full]')).not.toBeNull();
    expect((fixture.nativeElement.querySelector('[data-create-branch-key] button') as HTMLButtonElement).disabled).toBe(true);
    expect((fixture.nativeElement.querySelector('[data-issue-branch] button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('the main’s *Change the terms* changes the main’s licence, never a newer branch’s', () => {
    const fixture = panel({ ...OVERVIEW, licences: [BRANCH, LICENCE], branchServers: servers(3) });
    expect((fixture.componentInstance as unknown as { mainLicence(): OfflineLicence | null }).mainLicence()?._id).toBe('l1');
  });

  it('a branch licence: its edition fixed, Space Link required with its day, PCs asked, no branches of its own, no packages', async () => {
    const sent: unknown[] = [];
    configure(
      { issueLicence: (_id: string, payload: unknown) => (sent.push(payload), of({ licence: BRANCH, file: '{}', fileName: 'x.slic' })) },
      { tenantId: ID, code: 'alnoor', defaults: { ...OVERVIEW.defaults, branches: 4 }, branch: true },
    );
    const fixture = TestBed.createComponent(IssueLicenceModal);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[data-branch-edition]')).not.toBeNull();
    expect(element.querySelector('[data-branch-terms]')).not.toBeNull();
    expect(element.querySelector('[data-offline-package]')).toBeNull();
    expect(element.querySelector('[data-branch-link]')).not.toBeNull();
    const instance = fixture.componentInstance as unknown as { form: { controls: Record<string, { setValue(v: unknown): void }> }; store: { save(): void } };
    instance.form.controls['request'].setValue(request());
    instance.form.controls['maxDevices'].setValue(2);
    instance.store.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent[0]).toMatchObject({ edition: 'offline-branch', maxDevices: 2, linkUntil: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(sent[0]).not.toHaveProperty('branches');
  });
});
