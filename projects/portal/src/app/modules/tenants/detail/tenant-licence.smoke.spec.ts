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
import { describe, expect, it } from 'vitest';

import { TenantsApi } from '../data-access/tenants.api';
import { LicencesOverview, OfflineLicence } from '../data-access/tenants.models';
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

function configure(api: Partial<Record<keyof TenantsApi, unknown>>, dialog?: IssueLicenceData) {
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

function panel(overview: LicencesOverview) {
  configure({ licences: () => of(overview) });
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
    configure({ licences: () => ({ pipe: () => ({ subscribe: (o: { error: (e: unknown) => void }) => o.error({ status: 403 }) }) }) });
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
