import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PATIENT_CALL } from '../../core/http/patient-call';
import {
  PatientLinkAnswer,
  PatientSession,
  dayRangeInstants,
  labFromHost,
  sessionUsable,
  timeLeft,
  visitReadiness,
} from './data-access/patient-access.models';
import { PATIENT_SESSION_KEY } from './data-access/patient-session';
import { PAGE_HOST } from './data-access/page-host';
import { PatientLinkPage } from './link/patient-link-page';
import { PatientResultsPage } from './results/patient-results-page';
import { OnlineResultsPage } from './settings/online-results-page';
import { referenceText } from './shared/patient-report-view';
import { PatientSignInPage } from './sign-in/patient-sign-in-page';
import { PatientSignInCode } from './shared/patient-sign-in-code';

/**
 * Every patient screen, and the laboratory's settings screen, rendered for
 * real — the only check that catches a template that compiles and then throws
 * (CLAUDE.md, "formControlName takes ONE control name").
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const LAB = { code: 'alnour', name: { ar: 'معامل النور', en: 'Al Nour Labs' }, logo: null };
const REPORT = {
  patient: { name: 'منى أحمد', code: 'P-00001', gender: 'female', dateOfBirth: '1990-01-01' },
  visit: { code: 'V-00012', createdAt: '2026-11-20T08:00:00.000Z' },
  tests: [
    {
      name: 'CBC',
      isAmended: false,
      parameters: [
        { name: 'Haemoglobin', reportKey: 'HGB', value: '10.1', unit: 'g/dL', flag: 'low', normalFrom: 12, normalTo: 16 },
        { name: 'WBC', value: '6.2', unit: '10^3/µL', flag: 'normal', normalFrom: 4, normalTo: 11 },
      ],
    },
  ],
  access: { url: 'https://lab.spacea.dev/r/x', qr: null },
};

function setUp(component: unknown, query: Record<string, string> = {}, params: Record<string, string> = {}, pageHost = 'localhost') {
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
      {
        provide: ActivatedRoute,
        useValue: { queryParamMap: of(convertToParamMap(query)), paramMap: of(convertToParamMap(params)) },
      },
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
    ] as never[],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(component as never);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController), navigate, host: fixture.nativeElement as HTMLElement };
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
};

const session = (over: Partial<PatientSession> = {}): PatientSession => ({
  access_token: 'patient-token',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  lab: LAB,
  patients: [
    { _id: 'p1', name: 'منى أحمد', code: 'P-00001' },
    { _id: 'p2', name: 'يوسف', code: 'P-00002' },
  ],
  ...over,
});

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('the patient sign-in', () => {
  it('opens on the laboratory the link names, and asks for the phone', async () => {
    const { fixture, http, host } = setUp(PatientSignInPage, { lab: 'alnour' });
    const lab = http.expectOne((req) => req.url.endsWith('/patient-access/labs/alnour'));
    expect(lab.request.context.get(PATIENT_CALL)).toBe(true);
    lab.flush({ lab: LAB, signIn: true });
    await settle(fixture);

    expect(host.querySelector('[data-patient-lab-name]')?.textContent).toContain('معامل النور');
    expect(host.querySelector('[data-patient-step="phone"]')).toBeTruthy();
    http.verify();
  });

  it('sends the code, then signs in with it and keeps the session apart from the staff one', async () => {
    const { fixture, http, host, navigate } = setUp(PatientSignInPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, signIn: true });
    await settle(fixture);

    const page = fixture.componentInstance as any;
    page.phone.setValue('010 1234 5678');
    page.sendCode();
    const code = http.expectOne((req) => req.url.endsWith('/patient-access/code'));
    expect(code.request.body).toEqual({ lab: 'alnour', phone: '010 1234 5678' });
    code.flush({ sentTo: '•••• 5678', expiresInSeconds: 600, resendInSeconds: 60 });
    await settle(fixture);
    expect(host.querySelector('[data-patient-step="code"]')).toBeTruthy();

    page.code.setValue('123456');
    page.signIn();
    const signIn = http.expectOne((req) => req.url.endsWith('/patient-access/sign-in'));
    expect(signIn.request.body).toEqual({ lab: 'alnour', phone: '010 1234 5678', code: '123456' });
    signIn.flush(session());

    expect(JSON.parse(localStorage.getItem(PATIENT_SESSION_KEY) ?? '{}').access_token).toBe('patient-token');
    expect(navigate).toHaveBeenCalledWith(['/patient/results'], { replaceUrl: true });
  });

  it('asks for the code when the FORM is submitted — and the browser does not reload the page', async () => {
    const { fixture, http, host } = setUp(PatientSignInPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, signIn: true });
    await settle(fixture);
    (fixture.componentInstance as any).phone.setValue('01012345678');
    await settle(fixture);

    // What the button does: submits its form. Angular must own it and cancel the browser's
    // submit — a bare <form> let it through, and the page reloaded with nothing sent.
    const submit = new Event('submit', { cancelable: true });
    host.querySelector('[data-patient-step="phone"]')!.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    http.expectOne((req) => req.url.endsWith('/patient-access/code')).flush({ sentTo: '•••• 5678', expiresInSeconds: 600, resendInSeconds: 60 });
    await settle(fixture);

    const code = new Event('submit', { cancelable: true });
    (fixture.componentInstance as any).code.setValue('123456');
    host.querySelector('[data-patient-step="code"]')!.dispatchEvent(code);
    expect(code.defaultPrevented).toBe(true);
    http.expectOne((req) => req.url.endsWith('/patient-access/sign-in'));
  });

  it('says plainly when the laboratory cannot send a code', async () => {
    const { fixture, http, host } = setUp(PatientSignInPage, { lab: 'alnour' });
    http.expectOne((req) => req.url.endsWith('/labs/alnour')).flush({ lab: LAB, signIn: false });
    await settle(fixture);
    expect(host.querySelector('[data-patient-no-sign-in]')).toBeTruthy();
    expect(host.querySelector('[data-patient-phone]')).toBeNull();
  });

  it('asks for the laboratory’s code when the link names none', () => {
    const { host, http } = setUp(PatientSignInPage);
    expect(host.querySelector('[data-patient-step="lab"]')).toBeTruthy();
    http.verify();
  });

  it('knows the laboratory from its own host, with no code in the link', async () => {
    const { fixture, http, host } = setUp(PatientSignInPage, {}, {}, 'almehwar.spacea.dev');
    http.expectOne((req) => req.url.endsWith('/patient-access/labs/almehwar')).flush({ lab: LAB, signIn: true });
    await settle(fixture);
    expect(host.querySelector('[data-patient-step="phone"]')).toBeTruthy();
    expect(host.querySelector('[data-patient-step="lab"]')).toBeNull();
  });

  it('goes straight to the results of a patient already signed in here', () => {
    localStorage.setItem(PATIENT_SESSION_KEY, JSON.stringify(session()));
    const { navigate, http } = setUp(PatientSignInPage, { lab: 'alnour' });
    expect(navigate).toHaveBeenCalledWith(['/patient/results'], { replaceUrl: true });
    http.verify();
  });
});

describe('the link and the QR', () => {
  const answer = (over: Partial<PatientLinkAnswer> = {}): PatientLinkAnswer => ({
    lab: LAB,
    visit: { _id: 'v1', code: 'V-00012', createdAt: '2026-11-20T08:00:00.000Z', patient: { name: 'منى أحمد', code: 'P-00001' } },
    withheld: false,
    report: REPORT as never,
    signIn: true,
    ...over,
  });

  it('opens the visit’s results, marks what is out of range, and offers the PDF', async () => {
    const { fixture, http, host } = setUp(PatientLinkPage, {}, { token: 'AbCdEfGhIjKlMnOpQrStUv' });
    http.expectOne((req) => req.url.endsWith('/patient-access/links/AbCdEfGhIjKlMnOpQrStUv')).flush(answer());
    await settle(fixture);

    expect(host.querySelector('[data-patient-name]')?.textContent).toContain('منى أحمد');
    expect(host.querySelectorAll('[data-patient-test]').length).toBe(1);
    expect(host.querySelectorAll('[data-out-of-range]').length).toBe(1);
    expect(host.querySelector('[data-patient-download]')).toBeTruthy();
    expect(host.querySelector('[data-patient-all-results]')).toBeTruthy();
    // Two readings: each named — by its short key where it has one.
    expect(Array.from(host.querySelectorAll('[data-patient-reading]')).map((p) => p.textContent?.trim())).toEqual(['HGB', 'WBC']);
  });

  it('does not name an analysis’s only reading twice', async () => {
    const single = { ...REPORT, tests: [{ name: 'ADA', isAmended: false, parameters: [{ name: 'ADA', value: '5', unit: 'U/l', flag: 'normal', normalTo: 50 }] }] };
    const { fixture, http, host } = setUp(PatientLinkPage, {}, { token: 't' });
    http.expectOne((req) => req.url.endsWith('/links/t')).flush(answer({ report: single as never }));
    await settle(fixture);
    expect(host.querySelector('[data-patient-reading]')).toBeNull();
    expect(host.querySelector('[data-patient-test]')?.textContent).toContain('< 50');
  });

  it('says a held-back visit is ready, and shows nothing of it', async () => {
    const { fixture, http, host } = setUp(PatientLinkPage, {}, { token: 't' });
    http.expectOne((req) => req.url.endsWith('/links/t')).flush(answer({ withheld: true, report: null }));
    await settle(fixture);
    expect(host.querySelector('[data-patient-withheld]')).toBeTruthy();
    expect(host.querySelector('[data-patient-test]')).toBeNull();
  });

  it('says a visit with nothing verified is not ready yet', async () => {
    const { fixture, http, host } = setUp(PatientLinkPage, {}, { token: 't' });
    http.expectOne((req) => req.url.endsWith('/links/t')).flush(answer({ report: null }));
    await settle(fixture);
    expect(host.querySelector('[data-patient-not-ready]')).toBeTruthy();
  });

  it('shows the server’s words for a link that opens nothing', async () => {
    const { fixture, http, host } = setUp(PatientLinkPage, {}, { token: 't' });
    http
      .expectOne((req) => req.url.endsWith('/links/t'))
      .flush({ success: false, message: 'هذا الرابط لا يفتح أي نتائج.' }, { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    expect(host.querySelector('[data-patient-error]')).toBeTruthy();
  });
});

describe('the signed-in patient’s results', () => {
  it('sends a visitor with no session to the sign-in', () => {
    const { navigate, http } = setUp(PatientResultsPage);
    expect(navigate).toHaveBeenCalledWith(['/patient'], { replaceUrl: true });
    http.verify();
  });

  it('lists the number’s visits with the patient token, naming whose each is', async () => {
    localStorage.setItem(PATIENT_SESSION_KEY, JSON.stringify(session()));
    const { fixture, http, host } = setUp(PatientResultsPage);
    const list = http.expectOne((req) => req.url.endsWith('/patient-access/me/visits'));
    expect(list.request.headers.get('Authorization')).toBe('Bearer patient-token');
    expect(list.request.context.get(PATIENT_CALL)).toBe(true);
    list.flush({
      lab: LAB,
      patients: session().patients,
      visits: [
        { _id: 'v1', code: 'V-00012', createdAt: '2026-11-20T08:00:00.000Z', visitStatus: 'completed', patient: session().patients[0], tests: 2, ready: 2, withheld: false },
        { _id: 'v2', code: 'V-00013', createdAt: '2026-11-21T08:00:00.000Z', visitStatus: 'in_progress', patient: session().patients[1], tests: 3, ready: 0, withheld: false },
      ],
      truncated: false,
    });
    await settle(fixture);

    expect(host.querySelectorAll('[data-patient-visit]').length).toBe(2);
    expect(host.querySelector('[data-patient-state="ready"]')).toBeTruthy();
    expect(host.querySelector('[data-patient-state="waiting"]')).toBeTruthy();

    (host.querySelector('[data-patient-visit="V-00012"] button') as HTMLButtonElement).click();
    const report = http.expectOne((req) => req.url.endsWith('/patient-access/me/visits/v1/report'));
    expect(report.request.headers.get('Authorization')).toBe('Bearer patient-token');
    report.flush({ withheld: false, report: REPORT });
    await settle(fixture);
    expect(host.querySelector('[data-patient-visit-open] [data-patient-download]')).toBeTruthy();
  });

  it('asks again by the dates picked, as the day’s start and end on this phone', async () => {
    localStorage.setItem(PATIENT_SESSION_KEY, JSON.stringify(session()));
    const { fixture, http } = setUp(PatientResultsPage);
    http.expectOne((req) => req.url.endsWith('/me/visits')).flush({ lab: LAB, patients: [], visits: [], truncated: false });
    await settle(fixture);

    (fixture.componentInstance as any).setRange({ from: '2026-11-01', to: '2026-11-30' });
    const filtered = http.expectOne((req) => req.url.endsWith('/me/visits'));
    const expected = dayRangeInstants({ from: '2026-11-01', to: '2026-11-30' });
    expect(filtered.request.params.get('from')).toBe(expected.from);
    expect(filtered.request.params.get('to')).toBe(expected.to);
  });

  it('signs out when the week is over', async () => {
    localStorage.setItem(PATIENT_SESSION_KEY, JSON.stringify(session()));
    const { fixture, http, navigate } = setUp(PatientResultsPage);
    http.expectOne((req) => req.url.endsWith('/me/visits')).flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle(fixture);
    expect(localStorage.getItem(PATIENT_SESSION_KEY)).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/patient'], { queryParams: { lab: 'alnour' }, replaceUrl: true });
  });
});

describe('the laboratory’s settings', () => {
  const SETTINGS = {
    available: true,
    enabled: true,
    withholdUnpaid: false,
    printQr: true,
    signInUrl: 'https://lab.spacea.dev/patient?lab=alnour',
    signIn: false,
  };

  it('shows the switches, the sign-in page, and what phone sign-in still needs', async () => {
    const { fixture, http, host } = setUp(OnlineResultsPage);
    http.expectOne((req) => req.url.endsWith('/patient-access/settings')).flush(SETTINGS);
    await settle(fixture);

    expect(host.querySelector('[data-online-results-enabled]')).toBeTruthy();
    expect(host.querySelector('[data-online-results-qr]')).toBeTruthy();
    expect(host.querySelector('[data-online-results-withhold]')).toBeTruthy();
    expect(host.querySelector('[data-online-results-url]')?.textContent).toContain('patient?lab=alnour');
    expect(host.querySelector('[data-online-results-no-whatsapp]')).toBeTruthy();
  });

  it('saves a switch as it is flipped', async () => {
    const { fixture, http } = setUp(OnlineResultsPage);
    http.expectOne((req) => req.url.endsWith('/patient-access/settings')).flush(SETTINGS);
    await settle(fixture);

    (fixture.componentInstance as any).save('withholdUnpaid', true);
    const save = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/patient-access/settings'));
    expect(save.request.body).toEqual({ withholdUnpaid: true });
  });

  it('offers nothing on a laboratory’s own server, and says why', async () => {
    const { fixture, http, host } = setUp(OnlineResultsPage);
    http.expectOne((req) => req.url.endsWith('/patient-access/settings')).flush({ ...SETTINGS, available: false, signInUrl: null });
    await settle(fixture);
    expect(host.querySelector('[data-online-results-unavailable]')).toBeTruthy();
    expect(host.querySelector('[data-online-results-enabled]')).toBeNull();
  });
});

describe('the helpers', () => {
  it('names where a visit stands', () => {
    expect(visitReadiness({ tests: 3, ready: 3, withheld: false })).toBe('ready');
    expect(visitReadiness({ tests: 3, ready: 1, withheld: false })).toBe('partial');
    expect(visitReadiness({ tests: 3, ready: 0, withheld: false })).toBe('waiting');
    expect(visitReadiness({ tests: 3, ready: 3, withheld: true })).toBe('withheld');
  });

  it('writes a reference range as the report would', () => {
    expect(referenceText({ normalFrom: 12, normalTo: 16 })).toBe('12 – 16');
    expect(referenceText({ normalTo: 200 })).toBe('< 200');
    expect(referenceText({ normalFrom: 40 })).toBe('> 40');
    expect(referenceText({ displayText: 'Negative', normalFrom: 1 })).toBe('Negative');
    expect(referenceText({})).toBe('');
  });

  it('keeps a session only while it has more than a minute left', () => {
    const now = Date.parse('2026-11-27T12:00:00Z');
    expect(sessionUsable({ expiresAt: '2026-11-27T12:05:00Z' }, now)).toBe(true);
    expect(sessionUsable({ expiresAt: '2026-11-27T12:00:30Z' }, now)).toBe(false);
    expect(sessionUsable(null, now)).toBe(false);
  });

  it('reads the laboratory off its own host, and off no other', () => {
    expect(labFromHost('almehwar.spacea.dev')).toBe('almehwar');
    expect(labFromHost('AlMehwar.SpaceA.dev.')).toBe('almehwar');
    // The platform's own hosts, the bare domain, a deeper name, a LAN address, another domain.
    for (const host of ['lab.spacea.dev', 'portal.spacea.dev', 'www.spacea.dev', 'spacea.dev', 'a.b.spacea.dev', '192.168.1.10', 'almehwar.example.com', '']) {
      expect(labFromHost(host)).toBeNull();
    }
  });

  it('reads an open end of a range as open', () => {
    expect(dayRangeInstants({ from: null, to: null })).toEqual({ from: null, to: null });
    expect(dayRangeInstants({ from: '2026-11-01', to: 'nonsense' }).to).toBeNull();
  });
});

describe('the code on the patient’s page', () => {
  async function card(answer: object) {
    const { fixture, http, host } = setUp(PatientSignInCode);
    fixture.componentRef.setInput('patientId', 'p1');
    fixture.detectChanges();
    expect(host.querySelector('[data-sign-in-code]')).toBeNull(); // hidden until asked for
    (host.querySelector('[data-sign-in-code-reveal] button') as HTMLButtonElement).click();
    const request = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/patient-access/patients/p1/code'));
    request.flush(answer);
    await settle(fixture);
    return host;
  }

  it('shows the valid code, how long it lasts, and the rule for reading it out', async () => {
    const host = await card({ code: '390635', expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), sentTo: '•••• 5441' });
    expect(host.querySelector('[data-sign-in-code]')?.textContent?.trim()).toBe('390635');
    expect(host.querySelector('[data-sign-in-code-warning]')).toBeTruthy();
    expect(host.textContent).toContain('lis.patients.detail.signInCode.expires');
  });

  it('says there is none to read out', async () => {
    const host = await card({ code: null, reason: 'none' });
    expect(host.querySelector('[data-sign-in-code-none]')).toBeTruthy();
    expect(host.querySelector('[data-sign-in-code-warning]')).toBeNull();
  });

  it('stops showing a code the moment it expires', async () => {
    const host = await card({ code: '390635', expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(host.querySelector('[data-sign-in-code]')).toBeNull();
    expect(host.querySelector('[data-sign-in-code-expired]')).toBeTruthy();
  });

  it('counts down as mm:ss', () => {
    const now = Date.parse('2026-11-28T10:00:00Z');
    expect(timeLeft('2026-11-28T10:09:05Z', now)).toBe('09:05');
    expect(timeLeft('2026-11-28T09:59:59Z', now)).toBeNull();
    expect(timeLeft(undefined, now)).toBeNull();
  });
});
