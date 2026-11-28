import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
import { addressText, HomeVisitRow } from './data-access/home-visits.models';
import { HomeVisitModal } from './home-visit-modal';
import { HomeVisitSettingsCard } from './home-visit-settings';
import { HomeVisitsPage } from './home-visits-page';

/**
 * The laboratory's side of home visits, rendered for real: the list, one
 * request, and the settings (CLAUDE.md — every screen and modal gets a smoke test).
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ROW: HomeVisitRow = {
  _id: '6b0a0e611d6d7ce2757d9206',
  ref: 'K7M4QX',
  name: 'منى أحمد',
  phone: '01012345678',
  waNumber: '201012345678',
  persons: 2,
  address: { line: 'شارع التحرير ١٢', area: 'الدقي', building: '5', floor: '3', apartment: '7', landmark: 'بجوار الصيدلية' },
  location: { lat: 30.04, lng: 31.21, accuracy: 12 },
  preferredDate: '2026-11-29',
  preferredPeriod: 'morning',
  tests: 'CBC',
  notes: '',
  hasPrescription: true,
  lang: 'ar',
  requestStatus: 'new',
  scheduledAt: null,
  staffNote: '',
  handledBy: null,
  handledAt: null,
  createdAt: '2026-11-28T18:00:00.000Z',
};

function setUp<T>(component: Type<T>, extra: unknown[] = [], perms: 'all' | string[] = 'all') {
  const has = (key: string) => perms === 'all' || perms.includes(key);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: {
          queryParamMap: of(convertToParamMap({})),
          paramMap: of(convertToParamMap({})),
          snapshot: { queryParamMap: convertToParamMap({}), paramMap: convertToParamMap({}), queryParams: {} },
        },
      },
      { provide: PermissionsService, useValue: { has, hasAny: (keys: string[]) => keys.some(has), hasAll: (keys: string[]) => keys.every(has) } },
      { provide: AuthService, useValue: { tenantInfo: signal({ code: 'alnour', name: { ar: 'معامل النور', en: 'Al Nour Labs' } }), user: signal(null), token: signal(null) } },
      ...extra,
    ] as never[],
  });
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController), host: fixture.nativeElement as HTMLElement };
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
};

function modal(row: HomeVisitRow = ROW, perms: 'all' | string[] = 'all') {
  const close = vi.fn();
  const ref = { close, disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>() };
  return {
    close,
    ...setUp(HomeVisitModal, [
      { provide: DialogRef, useValue: ref },
      { provide: DIALOG_DATA, useValue: { id: row._id, row } },
    ], perms),
  };
}

describe('the home-visit requests', () => {
  it('lists them, with the request\'s status', async () => {
    const { fixture, http, host } = setUp(HomeVisitsPage);
    http.expectOne((req) => req.url.includes('/home-visits')).flush({ data: [ROW], pagination: { total: 1, page: 1, limit: 20, pages: 1 } });
    await settle(fixture);
    expect(host.textContent).toContain('منى أحمد');
    expect(host.querySelector('[data-home-visit-status="new"]')).toBeTruthy();
  });
});

describe('one request', () => {
  it('shows who, where on the map, and the call and WhatsApp a tap away', async () => {
    const { fixture, http, host } = modal();
    http.expectOne((req) => req.url.endsWith(`/home-visits/${ROW._id}`)).flush(ROW);
    await settle(fixture);
    expect(host.querySelector('[data-home-visit-call]')?.getAttribute('href')).toBe('tel:01012345678');
    expect(host.querySelector('[data-home-visit-whatsapp]')?.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/201012345678\?text=/);
    expect(host.querySelector('[data-home-visit-directions]')?.getAttribute('href')).toContain('30.040000,31.210000');
    expect(host.querySelector('[data-home-visit-address]')?.textContent).toContain('الدقي');
    expect(host.querySelector('[data-home-visit-show-prescription]')).toBeTruthy();
    expect(host.querySelector('[data-home-visit-confirm]')).toBeTruthy();
  });

  it('confirms with the time agreed, sent as an instant', async () => {
    const { fixture, http } = modal();
    http.expectOne((req) => req.url.endsWith(`/home-visits/${ROW._id}`)).flush(ROW);
    await settle(fixture);
    const page = fixture.componentInstance as any;
    page.form.controls.scheduledAt.setValue('2026-11-29T10:30:00');
    page.save('confirmed');
    const update = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith(`/home-visits/${ROW._id}`));
    expect(update.request.body).toEqual({
      requestStatus: 'confirmed',
      scheduledAt: new Date(2026, 10, 29, 10, 30).toISOString(),
      staffNote: '',
    });
    update.flush({ ...ROW, requestStatus: 'confirmed', scheduledAt: new Date(2026, 10, 29, 10, 30).toISOString() });
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-home-visit-done]')).toBeTruthy();
    page.close();
    // Something changed: the list asks again.
  });

  it('names the patients already on the number, linked to their pages — or says the number is new', async () => {
    const known = modal();
    known.http.expectOne((req) => req.url.endsWith(`/home-visits/${ROW._id}`)).flush({ ...ROW, patients: [{ _id: 'p1', name: 'منى أحمد', code: 'P-00012' }] });
    await settle(known.fixture);
    expect(known.host.querySelector('[data-home-visit-patient="P-00012"]')?.getAttribute('href')).toBe('/patients/p1');

    const fresh = modal();
    fresh.http.expectOne((req) => req.url.endsWith(`/home-visits/${ROW._id}`)).flush({ ...ROW, patients: [] });
    await settle(fresh.fixture);
    expect(fresh.host.querySelector('[data-home-visit-new-number]')).toBeTruthy();
    expect(fresh.host.querySelector('[data-home-visit-known]')).toBeNull();
  });

  it('says when the photo goes, and that it went', async () => {
    const kept = modal();
    kept.http.expectOne((req) => req.url.endsWith(`/home-visits/${ROW._id}`)).flush({ ...ROW, prescriptionUntil: new Date(Date.now() + 5 * 86_400_000).toISOString() });
    await settle(kept.fixture);
    expect(kept.host.querySelector('[data-home-visit-prescription-until]')).toBeTruthy();
    expect(kept.host.querySelector('[data-home-visit-show-prescription]')).toBeTruthy();

    const gone = modal();
    gone.http.expectOne((req) => req.url.endsWith(`/home-visits/${ROW._id}`)).flush({ ...ROW, prescriptionUntil: new Date(Date.now() - 1000).toISOString() });
    await settle(gone.fixture);
    expect(gone.host.querySelector('[data-home-visit-prescription-gone]')).toBeTruthy();
    expect(gone.host.querySelector('[data-home-visit-show-prescription]')).toBeNull();
  });

  it('offers no answer to a role that may only look', async () => {
    const { fixture, http, host } = modal(ROW, ['visits:view']);
    http.expectOne((req) => req.url.endsWith(`/home-visits/${ROW._id}`)).flush(ROW);
    await settle(fixture);
    expect(host.querySelector('[data-home-visit-answer]')).toBeNull();
    expect(host.querySelector('[data-home-visit-confirm]')).toBeNull();
  });

  it('writes the address on one line, as a driver reads it', () => {
    expect(addressText(ROW.address, { building: 'عمارة', floor: 'دور', apartment: 'شقة' })).toBe('شارع التحرير ١٢، الدقي، عمارة 5، دور 3، شقة 7');
  });
});

describe('the laboratory\'s choices', () => {
  it('shows the switch, the charge and the booking link, and saves the switch as it is flipped', async () => {
    const settings = { available: true, enabled: true, fee: 50, note: '', money: { ar: 'ج.م', en: 'EGP' }, bookingUrl: 'https://alnour.spacea.dev/patient/home-visit' };
    const { fixture, http, host } = setUp(HomeVisitSettingsCard);
    http.expectOne((req) => req.url.endsWith('/home-visits/settings')).flush(settings);
    await settle(fixture);
    expect(host.querySelector('[data-home-visit-enabled]')).toBeTruthy();
    expect(host.querySelector('[data-home-visit-fee-field]')).toBeTruthy();
    expect(host.querySelector('[data-home-visit-booking-url]')?.textContent).toContain('alnour.spacea.dev/patient/home-visit');
    (fixture.componentInstance as any).toggle(false);
    const save = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/home-visits/settings'));
    expect(save.request.body).toEqual({ enabled: false });
  });
});
