import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { provideModal } from '@space/ui-modal';
import { providePageHead } from '@space/ui';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { routes } from '../../../app.routes';
import { PERM } from '../../../core/permissions/perm-keys';
import { PatientsPage } from '../patients-page';
import { PatientDetailPage } from './patient-detail-page';

/**
 * The CLAUDE.md rule: every screen renders, or a template slip ships an empty
 * page. Driven through the router, because the page reads its id from the
 * route and its open tab from `?tab_url=`.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ALL = { has: () => true, hasAny: () => true, hasAll: () => true };

function configure(permissions: unknown = ALL, routeTable: unknown[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter(routeTable as never[]),
      { provide: PermissionsService, useValue: permissions },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      ...provideModal(),
      ...providePageHead(),
    ] as never[],
  });
}

const page = (items: unknown[]) => ({
  data: items,
  pagination: { total: items.length, page: 1, limit: 100, pages: 1 },
});

const PATIENT = {
  _id: '6a0000000000000000000001',
  code: 'P-00001',
  name: 'Sara Mohamed',
  gender: 'female',
  dateOfBirth: '1990-05-14T00:00:00.000Z',
  phone: '01000000000',
  bloodGroup: 'O+',
  nationalId: '29005141234567',
  insuranceCompany: { _id: 'ins1', name: 'Misr Insurance' },
  insuranceCardNumber: 'INS-99',
  status: 'active',
  createdAt: '2025-11-02T09:00:00.000Z',
};

const VISITS = [
  {
    _id: 'v1',
    code: 'V-00042',
    patient: PATIENT._id,
    status: 'completed',
    priority: 'normal',
    doctor: { _id: 'd1', name: 'Dr. Ahmed Ali', specialty: 'Internal medicine' },
    invoice: { _id: 'i1', code: 'INV-00001', status: 'paid', total: 500, remainingAmount: 0 },
    createdAt: '2026-09-01T10:00:00.000Z',
  },
  {
    _id: 'v2',
    code: 'V-00031',
    patient: PATIENT._id,
    status: 'in_progress',
    priority: 'urgent',
    referringDoctor: { ar: 'د. منى', en: 'Dr. Mona' },
    invoice: { _id: 'i2', code: 'INV-00002', status: 'partially_paid', total: 150, remainingAmount: 100 },
    createdAt: '2026-07-10T08:30:00.000Z',
  },
];

const INVOICES = [
  {
    _id: 'i1',
    code: 'INV-00001',
    visit: { _id: 'v1', code: 'V-00042' },
    status: 'paid',
    subtotal: 500,
    discountAmount: 0,
    total: 500,
    insuranceCoverage: 300,
    patientShare: 200,
    paidAmount: 200,
    remainingAmount: 0,
    createdAt: '2026-09-01T10:00:00.000Z',
  },
  {
    _id: 'i2',
    code: 'INV-00002',
    visit: { _id: 'v2', code: 'V-00031' },
    status: 'partially_paid',
    subtotal: 150,
    discountAmount: 0,
    total: 150,
    insuranceCoverage: 0,
    patientShare: 150,
    paidAmount: 50,
    remainingAmount: 100,
    createdAt: '2026-07-10T08:30:00.000Z',
  },
  {
    // Cancelled: listed, and counted in none of the figures.
    _id: 'i3',
    code: 'INV-00003',
    status: 'cancelled',
    subtotal: 900,
    discountAmount: 0,
    total: 900,
    insuranceCoverage: 0,
    patientShare: 900,
    paidAmount: 0,
    remainingAmount: 900,
    createdAt: '2026-06-01T08:30:00.000Z',
  },
];

const PAYMENTS = [
  { _id: 'pay1', invoice: 'i1', amount: 200, method: 'cash', collectedAt: '2026-09-01T10:05:00.000Z', collectedBy: { _id: 'u1', username: 'reception' } },
  { _id: 'pay2', invoice: 'i2', amount: 50, method: 'card', reference: 'TXN-8891', collectedAt: '2026-07-10T08:40:00.000Z' },
];

const RESULTS = [
  {
    _id: 'r1',
    visitItem: 'vi1',
    test: { _id: 't1', name: 'Complete Blood Count', code: 'CBC' },
    patient: PATIENT._id,
    status: 'verified',
    isAmended: false,
    items: [
      { parameter: 'p1', value: '13.2', flag: 'normal' },
      { parameter: 'p2', value: '2.1', flag: 'critical_low' },
      { parameter: 'p3', value: '480', flag: 'high' },
    ],
    performedAt: '2026-09-01T12:00:00.000Z',
    verifiedAt: '2026-09-01T13:00:00.000Z',
    verifiedBy: { _id: 'u2', username: 'supervisor' },
  },
];

async function open(url: string, permissions: unknown = ALL) {
  configure(permissions, [{ path: 'patients/:id', component: PatientDetailPage }]);
  const harness = await RouterTestingHarness.create(url);
  await harness.fixture.whenStable();
  const http = TestBed.inject(HttpTestingController);
  return { harness, http, host: () => harness.routeNativeElement as HTMLElement };
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }
}

/** Answers the patient and the three history lists, checking each is scoped to the patient. */
async function flushHistory(http: HttpTestingController, harness: RouterTestingHarness): Promise<void> {
  http.expectOne((req) => req.url.endsWith(`/patients/${PATIENT._id}`)).flush(PATIENT);

  const visits = http.expectOne((req) => req.url.endsWith('/visits'));
  expect(visits.request.params.get('patient')).toBe(PATIENT._id);
  expect(visits.request.params.get('limit')).toBe('100');
  expect(visits.request.params.get('sort')).toBe('-createdAt');
  visits.flush(page(VISITS));

  const invoices = http.expectOne((req) => req.url.endsWith('/invoices'));
  expect(invoices.request.params.get('patient')).toBe(PATIENT._id);
  invoices.flush(page(INVOICES));
  await settle(harness);

  // Payments carry no patient: they are asked for by the patient's invoices.
  const payments = http.expectOne((req) => req.url.endsWith('/payments'));
  expect(payments.request.params.get('invoice[in]')).toBe('i1,i2,i3');
  payments.flush(page(PAYMENTS));
  await settle(harness);
}

describe('the patient page', () => {
  it('is routed, and the list renders with a way into it', () => {
    const shell = routes.find((route) => route.path === '' && !!route.children)!.children ?? [];
    const paths = shell.map((route) => route.path);
    expect(paths).toContain('patients/:id');
    expect(paths.indexOf('patients')).toBeLessThan(paths.indexOf('patients/:id'));

    configure();
    const fixture = TestBed.createComponent(PatientsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement).toBeTruthy();
  });

  it('opens on who the patient is and what they owe — cancelled invoices counted in nothing', async () => {
    const { harness, http, host } = await open(`/patients/${PATIENT._id}`);
    await flushHistory(http, harness);

    const el = host();
    expect(el.querySelector('[data-patient-name]')?.textContent).toContain('Sara Mohamed');
    const card = el.querySelector('[data-patient-card]')?.textContent ?? '';
    expect(card).toContain('P-00001');
    expect(card).toContain('Misr Insurance');
    expect(card).toContain('O+');

    expect(el.querySelector('[data-kpi-visits]')?.textContent).toContain('2');
    // 200 + 150; the cancelled 900 is nobody's debt.
    expect(el.querySelector('[data-kpi-billed]')?.textContent).toContain('350.00');
    expect(el.querySelector('[data-kpi-paid]')?.textContent).toContain('250.00');
    expect(el.querySelector('[data-kpi-outstanding]')?.textContent).toContain('100.00');

    // The overview is the first tab, and draws every card it has data for.
    expect(el.querySelector('[data-overview-money]')).toBeTruthy();
    expect(el.querySelector('[data-overview-visits]')).toBeTruthy();
    const methods = [...el.querySelectorAll('[data-overview-method]')].map((line) => line.textContent ?? '');
    expect(methods).toHaveLength(2);
    // 200 of 250 in cash, 50 by card — in the fixed method order.
    expect(methods[0]).toContain('80%');
    expect(methods[1]).toContain('20%');
    expect(el.querySelectorAll('[data-overview-stage]')).toHaveLength(2);

    http.verify();
  });

  it('lists the visits, newest first, each with its doctor and what is left to pay', async () => {
    const { harness, http, host } = await open(`/patients/${PATIENT._id}?tab_url=visits`);
    await flushHistory(http, harness);

    const rows = [...host().querySelectorAll('[data-visit-row]')].map((row) => row.textContent ?? '');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('V-00042');
    expect(rows[0]).toContain('Dr. Ahmed Ali');
    expect(rows[1]).toContain('V-00031');
    expect(rows[1]).toContain('100.00');
  });

  it('lists every invoice, the cancelled one too', async () => {
    const { harness, http, host } = await open(`/patients/${PATIENT._id}?tab_url=invoices`);
    await flushHistory(http, harness);

    const rows = [...host().querySelectorAll('[data-invoice-row]')];
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('INV-00001'),
      expect.stringContaining('INV-00002'),
      expect.stringContaining('INV-00003'),
    ]);
    expect(rows[2].classList.contains('opacity-60')).toBe(true);
  });

  it('names each payment’s invoice, which the payment carries only by id', async () => {
    const { harness, http, host } = await open(`/patients/${PATIENT._id}?tab_url=payments`);
    await flushHistory(http, harness);

    const rows = [...host().querySelectorAll('[data-payment-row]')].map((row) => row.textContent ?? '');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('INV-00001');
    expect(rows[0]).toContain('reception');
    expect(rows[1]).toContain('INV-00002');
    expect(host().querySelector('[data-payments-total]')?.textContent).toContain('250.00');
  });

  it('reads the results only when their tab is opened, criticals counted apart', async () => {
    const { harness, http, host } = await open(`/patients/${PATIENT._id}?tab_url=results`);
    await flushHistory(http, harness);

    const results = http.expectOne((req) => req.url.endsWith('/results'));
    expect(results.request.params.get('patient')).toBe(PATIENT._id);
    results.flush({ data: RESULTS, pagination: { total: 1, page: 1, limit: 20, pages: 1 } });
    await settle(harness);

    const row = host().querySelector('[data-result-row]')?.textContent ?? '';
    expect(row).toContain('Complete Blood Count');
    expect(row).toContain('lis.results.queue.critical');
    expect(row).toContain('lis.results.queue.abnormal');
    expect(row).toContain('supervisor');
  });

  it('asks for no money at all from someone who may not see invoices', async () => {
    const noInvoices = { has: (key: string) => key !== PERM.invoicesView, hasAny: () => true, hasAll: () => true };
    const { harness, http, host } = await open(`/patients/${PATIENT._id}`, noInvoices);
    http.expectOne((req) => req.url.endsWith(`/patients/${PATIENT._id}`)).flush(PATIENT);
    http.expectOne((req) => req.url.endsWith('/visits')).flush(page(VISITS));
    await settle(harness);

    http.expectNone((req) => req.url.endsWith('/invoices'));
    http.expectNone((req) => req.url.endsWith('/payments'));
    const el = host();
    expect(el.querySelector('[data-kpi-visits]')).toBeTruthy();
    expect(el.querySelector('[data-kpi-billed]')).toBeNull();
    expect(el.querySelector('[data-overview-money]')).toBeNull();
    expect(el.querySelector('[data-overview-visits]')).toBeTruthy();
  });

  it('says so when the patient cannot be read', async () => {
    const { harness, http, host } = await open(`/patients/${PATIENT._id}`);
    http
      .expectOne((req) => req.url.endsWith(`/patients/${PATIENT._id}`))
      .flush({ message: 'not found' }, { status: 404, statusText: 'Not Found' });
    await settle(harness);
    expect(host().querySelector('[data-load-error]')).toBeTruthy();
  });
});
