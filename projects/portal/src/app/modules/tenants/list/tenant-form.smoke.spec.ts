import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { COUNTRY_CODES } from '../../../core/models/countries';

import { PlanRow } from '../../plans/data-access/plans.models';
import { TenantsApi } from '../data-access/tenants.api';
import { TenantRow } from '../data-access/tenants.models';
import { subscribable } from '../subscription/set-plan-modal';
import { TenantFormModal } from './tenant-form-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

async function open(value: string, api: Partial<Record<keyof TenantsApi, unknown>>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: TenantsApi, useValue: api },
      { provide: DIALOG_DATA, useValue: { value } },
      { provide: DialogRef, useValue: { disableClose: false, backdropClick: new Subject(), keydownEvents: new Subject(), close: vi.fn(), closed: EMPTY } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(TenantFormModal);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  // The countries the form's list offers — a searchable select now, every Arab country one of them.
  const chips = () => (fixture.componentInstance as unknown as { countries(): string[] }).countries();
  const modal = fixture.componentInstance as unknown as {
    form: { patchValue(v: Record<string, unknown>): void; getRawValue(): Record<string, unknown> };
    store: { save(): void };
  };
  const tap = async (choice: string) => {
    modal.form.patchValue({ country: choice });
    fixture.detectChanges();
    await fixture.whenStable();
  };
  return { el, chips, modal, tap };
}

const NAME = { ar: 'مختبر الرافدين', en: 'Al-Rafidain Lab' };
/** Where we may host a laboratory: not Qatar, the UAE or Saudi Arabia — their health data stays home. */
const HOSTED = COUNTRY_CODES.filter((country) => !['QA', 'AE', 'SA'].includes(country));

describe('A customer’s country — smoke', () => {
  it('a laboratory provisioned on our servers is never in Qatar; its country is sent', async () => {
    const provision = vi.fn((_body: unknown) => of({}));
    const { chips, modal, tap } = await open('new', { provision });
    expect(chips()).toEqual(HOSTED);
    await tap('IQ');
    modal.form.patchValue({ name: NAME, code: 'rafidain', ownerUsername: 'owner', ownerPassword: 'password1', ownerName: NAME });
    modal.store.save();
    expect(provision).toHaveBeenCalledWith(expect.objectContaining({ code: 'rafidain', country: 'IQ' }));
  });

  it('a laboratory reserved for its own server may be in any country — Qatar’s included', async () => {
    const reserve = vi.fn((_body: unknown) => of({}));
    const { chips, modal, tap } = await open('reserve', { reserve });
    expect(chips()).toEqual(COUNTRY_CODES);
    await tap('QA');
    modal.form.patchValue({ name: NAME, code: 'doha-lab' });
    modal.store.save();
    expect(reserve).toHaveBeenCalledWith(expect.objectContaining({ code: 'doha-lab', country: 'QA' }));
  });

  it('opens a customer in its own country — one from before in Egypt — and keeps it on a save', async () => {
    const reserved = { _id: 't1', name: NAME, code: 'doha-lab', country: 'QA', hosting: 'offline', isActive: false, status: 'active' } as unknown as TenantRow;
    const update = vi.fn((_id: unknown, _body: unknown) => of(reserved));
    const offline = await open('t1', { get: () => of(reserved), update });
    expect(offline.chips()).toEqual(COUNTRY_CODES);
    expect(offline.modal.form.getRawValue()['country']).toBe('QA');
    offline.modal.store.save();
    expect(update.mock.calls[0]?.[1]).toMatchObject({ country: 'QA' });

    const older = { _id: 't2', name: NAME, code: 'alnoor', isActive: true, status: 'active' } as unknown as TenantRow;
    const online = await open('t2', { get: () => of(older) });
    expect(online.modal.form.getRawValue()['country']).toBe('EG');
    expect(online.chips()).toEqual(HOSTED);
  });
});

describe('the plan picker', () => {
  const plan = (over: Partial<PlanRow>) => ({ code: 'ONLINE-1', hosting: 'online', ...over }) as PlanRow;

  it('offers a customer its own country’s online packages, and the grandfather plan', () => {
    expect(subscribable(plan({}), undefined)).toBe(true);
    expect(subscribable(plan({ country: 'EG' }), 'IQ')).toBe(false);
    expect(subscribable(plan({ code: 'IQ-ONLINE-1', country: 'IQ' }), 'IQ')).toBe(true);
    expect(subscribable(plan({ code: 'IQ-OFFLINE-1', country: 'IQ', hosting: 'offline' }), 'IQ')).toBe(false);
    expect(subscribable(plan({ code: 'LEGACY', country: 'EG' }), 'QA')).toBe(true);
  });
});
