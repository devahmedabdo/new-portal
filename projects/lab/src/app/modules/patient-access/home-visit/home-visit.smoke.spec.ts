import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PATIENT_CALL } from '../../../core/http/patient-call';
import { PAGE_HOST } from '../data-access/page-host';
import { PATIENT_SESSION_KEY } from '../data-access/patient-session';
import { PatientResultsPage } from '../results/patient-results-page';
import { PatientSignInPage } from '../sign-in/patient-sign-in-page';
import { asciiDigits, bookingDays, codeDigits, localDay, mapEmbedUrl, mapsLink } from './home-visit.helpers';
import { PatientHomeVisitPage } from './patient-home-visit-page';

/**
 * Booking a home visit, and the sign-in page's door to it — rendered for real
 * (CLAUDE.md: a template that compiles can still throw while rendering).
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const LAB = { code: 'alnour', name: { ar: 'معامل النور', en: 'Al Nour Labs' }, logo: null };
const OFFER = { fee: 50, money: { ar: 'ج.م', en: 'EGP' }, note: 'نغطي الدقي والمهندسين', dialCode: '20' };

function setUp(component: unknown, query: Record<string, string> = {}, pageHost = 'localhost') {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: PAGE_HOST, useValue: pageHost },
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap(query)), paramMap: of(convertToParamMap({})) } },
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
    ] as never[],
  });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(component as never);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController), host: fixture.nativeElement as HTMLElement };
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
};

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('booking a home visit', () => {
  it('opens on the laboratory, its charge and its note, with the days to choose from', async () => {
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/patient-access/labs/alnour')).flush({ lab: LAB, results: true, signIn: true, homeVisit: OFFER });
    await settle(fixture);
    expect(host.querySelector('[data-patient-lab-name]')?.textContent).toContain('معامل النور');
    expect(host.querySelector('[data-home-visit-form]')).toBeTruthy();
    expect(host.querySelector('[data-home-visit-fee]')).toBeTruthy();
    expect(host.querySelector('[data-home-visit-note]')?.textContent).toContain('الدقي');
    expect(host.querySelectorAll('[data-home-visit-day]').length).toBe(14);
    expect(host.querySelectorAll('[data-home-visit-period]').length).toBe(3);
  });

  it('says so where the laboratory takes no home visits', async () => {
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, results: true, signIn: true, homeVisit: null });
    await settle(fixture);
    expect(host.querySelector('[data-home-visit-unavailable]')).toBeTruthy();
    expect(host.querySelector('[data-home-visit-form]')).toBeNull();
  });

  it('asks for the address, the name and the number before sending anything', async () => {
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, homeVisit: OFFER, signIn: true });
    await settle(fixture);
    const submit = new Event('submit', { cancelable: true });
    host.querySelector('[data-home-visit-form]')!.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    http.expectNone((req) => req.url.endsWith('/patient-access/home-visits'));
    await settle(fixture);
    expect(host.querySelector('[data-home-visit-error]')).toBeTruthy();
  });

  it('sends the booking — the day picked, the people, the point, Arabic digits made ASCII — without the staff token', async () => {
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, homeVisit: OFFER, signIn: true });
    await settle(fixture);
    const page = fixture.componentInstance as any;
    page.form.controls.address.controls.line.setValue('١٢ شارع التحرير');
    page.form.controls.address.controls.floor.setValue('3');
    page.form.controls.name.setValue('منى أحمد');
    page.form.controls.phone.setValue('٠١٠١٢٣٤٥٦٧٨');
    const tomorrow = page.days[1].value;
    page.pickDay(tomorrow);
    page.pickPeriod('evening');
    page.step(1);
    page.point.set({ lat: 30.04, lng: 31.21, accuracy: 12 });
    page.submit();

    const request = http.expectOne((req) => req.url.endsWith('/patient-access/home-visits'));
    expect(request.request.context.get(PATIENT_CALL)).toBe(true);
    expect(request.request.body).toMatchObject({
      lab: 'alnour',
      name: 'منى أحمد',
      phone: '01012345678',
      persons: 2,
      address: { line: '١٢ شارع التحرير', floor: '3' },
      location: { lat: 30.04, lng: 31.21, accuracy: 12 },
      preferredDate: tomorrow,
      preferredPeriod: 'evening',
      prescription: null,
      website: '',
    });
    request.flush({ ref: 'K7M4QX', preferredDate: tomorrow, preferredPeriod: 'evening' });
    await settle(fixture);
    expect(host.querySelector('[data-home-visit-booked]')).toBeTruthy();
    expect(host.querySelector('[data-home-visit-ref]')?.textContent?.trim()).toBe('K7M4QX');
  });

  it('fills the address from the map, and never over what the patient typed', async () => {
    const { fixture, http } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, homeVisit: OFFER, signIn: true });
    await settle(fixture);
    const page = fixture.componentInstance as any;
    page.form.controls.address.controls.area.setValue('المهندسين');
    page.fillAddress({ lat: 30.04, lng: 31.21, accuracy: 10 });
    const ask = http.expectOne((req) => req.url.includes('/patient-access/geocode'));
    expect(ask.request.params.get('lat')).toBe('30.04');
    ask.flush({ address: { line: 'شارع التحرير', area: 'الدقي', city: 'الجيزة', full: '' }, attribution: '© OpenStreetMap contributors' });
    await settle(fixture);
    expect(page.form.controls.address.controls.line.value).toBe('شارع التحرير، الجيزة');
    expect(page.form.controls.address.controls.area.value).toBe('المهندسين');
    expect(fixture.nativeElement.querySelector('[data-home-visit-attribution]')).toBeTruthy();
  });

  it('shows the map once the phone said where it is', async () => {
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, homeVisit: OFFER, signIn: true });
    await settle(fixture);
    (fixture.componentInstance as any).point.set({ lat: 30.04, lng: 31.21, accuracy: 12 });
    await settle(fixture);
    expect(host.querySelector('[data-home-visit-map] iframe')?.getAttribute('src')).toContain('openstreetmap.org/export/embed.html');
  });
});

const signedIn = () =>
  localStorage.setItem(
    PATIENT_SESSION_KEY,
    JSON.stringify({
      access_token: 'patient-token',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      lab: LAB,
      patients: [{ _id: 'p1', name: 'منى أحمد', code: 'P-00001' }],
    }),
  );

describe('the way around the patient pages', () => {
  it('goes back to the results from the booking, for a patient signed in here', async () => {
    signedIn();
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, homeVisit: OFFER, signIn: true });
    await settle(fixture);
    expect(host.querySelector('[data-patient-back]')?.getAttribute('href')).toBe('/patient/results');
    // Signed in: the name is already known.
    expect((fixture.componentInstance as any).form.controls.name.value).toBe('منى أحمد');
  });

  it('goes back to the laboratory\'s page for anyone else', async () => {
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, homeVisit: OFFER, signIn: true });
    await settle(fixture);
    expect(host.querySelector('[data-patient-back]')?.getAttribute('href')).toBe('/patient?lab=alnour');
  });

  it('offers the booking on the results page, which is all a signed-in patient sees', async () => {
    signedIn();
    const { fixture, http, host } = setUp(PatientResultsPage);
    http.expectOne((req) => req.url.endsWith('/patient-access/me/visits')).flush({ lab: LAB, patients: [], visits: [], truncated: false });
    http.expectOne((req) => req.url.endsWith('/patient-access/labs/alnour')).flush({ lab: LAB, results: true, signIn: true, homeVisit: OFFER });
    await settle(fixture);
    expect(host.querySelector('[data-patient-home-visit]')?.getAttribute('href')).toBe('/patient/home-visit?lab=alnour');
  });

  it('switches dark mode from the page itself', async () => {
    const { fixture, http, host } = setUp(PatientHomeVisitPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, homeVisit: OFFER, signIn: true });
    await settle(fixture);
    const theme = TestBed.inject(ThemeService);
    theme.set('light');
    (host.querySelector('[data-patient-theme]') as HTMLButtonElement).click();
    expect(theme.mode()).toBe('dark');
    await settle(fixture);
    (host.querySelector('[data-patient-theme]') as HTMLButtonElement).click();
    expect(theme.mode()).toBe('light');
  });
});

describe('the sign-in page as the laboratory\'s door', () => {
  it('offers the home visit beside the sign-in', async () => {
    const { fixture, http, host } = setUp(PatientSignInPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, results: true, signIn: true, homeVisit: OFFER });
    await settle(fixture);
    expect(host.querySelector('[data-patient-home-visit]')?.getAttribute('href')).toContain('/patient/home-visit?lab=alnour');
    expect(host.querySelector('[data-patient-step="phone"]')).toBeTruthy();
  });

  it('opens for the home visit alone where results are not shown online', async () => {
    const { fixture, http, host } = setUp(PatientSignInPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, results: false, signIn: false, homeVisit: OFFER });
    await settle(fixture);
    expect(host.querySelector('[data-patient-home-visit]')).toBeTruthy();
    expect(host.querySelector('[data-patient-results-off]')).toBeTruthy();
    expect(host.querySelector('[data-patient-phone]')).toBeNull();
  });

  it('reads a code typed on an Arabic keyboard, and signs in at the sixth digit', async () => {
    const { fixture, http } = setUp(PatientSignInPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, signIn: true });
    await settle(fixture);
    const page = fixture.componentInstance as any;
    page.phone.setValue('01012345678');
    page.sendCode();
    http.expectOne((req) => req.url.endsWith('/patient-access/code')).flush({ sentTo: '•••• 5678', expiresInSeconds: 600, resendInSeconds: 60 });
    await settle(fixture);
    page.code.setValue('١٢٣ ٤٥٦');
    expect(page.code.value).toBe('123456');
    const signIn = http.expectOne((req) => req.url.endsWith('/patient-access/sign-in'));
    expect(signIn.request.body.code).toBe('123456');
  });
});

describe('the booking\'s helpers', () => {
  it('offers fourteen days from today, on this phone\'s calendar', () => {
    const days = bookingDays(new Date(2026, 10, 30, 23, 30), 'en');
    expect(days).toHaveLength(14);
    expect(days[0]).toMatchObject({ value: '2026-11-30', relative: 'today' });
    expect(days[1]).toMatchObject({ value: '2026-12-01', relative: 'tomorrow' });
    expect(days[2].relative).toBeNull();
    expect(localDay(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('reads Arabic and Persian digits as digits', () => {
    expect(asciiDigits('٠١٠ ۱۲۳')).toBe('010 123');
    expect(codeDigits(' ١٢-٣٤ ٥٦٧ ')).toBe('123456');
  });

  it('builds the map and the directions from numbers alone', () => {
    expect(mapEmbedUrl(30.04, 31.21)).toMatch(/^https:\/\/www\.openstreetmap\.org\/export\/embed\.html\?bbox=[-\d.,]+&layer=mapnik&marker=30\.040000,31\.210000$/);
    expect(mapsLink(30.04, 31.21)).toBe('https://www.google.com/maps/search/?api=1&query=30.040000,31.210000');
  });
});
