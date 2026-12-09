import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { provideModal } from '@space/ui-modal';
import { EMPTY, Subject, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { NO_VISIT_SETTINGS, VisitSettings } from '../../core/settings/visit-settings';
import { VisitHistoryModal } from '../visits/history/visit-history-modal';
import { InvoiceSheet } from '../visits/print/invoice-sheet';
import { invoicePage } from '../visits/print/invoice-paper';
import { JobOrderSheet } from '../visits/print/job-order-sheet';
import { VisitItem, VisitRow } from '../visits/data-access/visits.models';
import { VisitSettingsPage } from './visit-settings-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(extra: unknown[] = [], mayEdit = true) {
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
      ...provideModal(),
      { provide: PermissionsService, useValue: { has: () => mayEdit, hasAny: () => mayEdit, hasAll: () => mayEdit } },
      ...extra,
    ] as never[],
  });
}

async function settingsPage(settings: Partial<VisitSettings>) {
  configure();
  const fixture = TestBed.createComponent(VisitSettingsPage);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  for (const request of http.match((req) => req.url.endsWith('/visit-settings') && req.method === 'GET')) {
    request.flush({ ...NO_VISIT_SETTINGS, ...settings });
  }
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, http, host: fixture.nativeElement as HTMLElement };
}

const shownSwitches = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('[data-visit-setting]')).map((node) => node.getAttribute('data-visit-setting'));

/** `/visit-settings` — the laboratory's switches, saved as each is flipped. */
describe('the visit settings page', () => {
  it('renders every switch in its section, and this computer’s invoice paper', async () => {
    const { host } = await settingsPage({});
    expect(host.querySelectorAll('[data-visit-settings-section]').length).toBe(5);
    expect(shownSwitches(host)).toEqual([
      'hideCollect',
      'resultsBeforeCollection',
      'hideApprove',
      'amendWithoutReason',
      'tubePerSection',
      'printBeforeApproval',
      'whatsappBeforeApproval',
      'printJobOrderOnSave',
      'printInvoiceOnSave',
      'invoiceHidePrices',
    ]);
    expect(host.querySelector('[data-invoice-paper]')).not.toBeNull();
  });

  it('leaves out a switch another one makes meaningless', async () => {
    const { host } = await settingsPage({ hideCollect: true, hideApprove: true });
    // Every sample is collected on save; every result is approved as it is saved.
    expect(shownSwitches(host)).toEqual([
      'hideCollect',
      'hideApprove',
      'amendWithoutReason',
      'tubePerSection',
      'printJobOrderOnSave',
      'printInvoiceOnSave',
      'invoiceHidePrices',
    ]);
  });

  it('saves one switch as it is flipped, and only that one', async () => {
    const { fixture, http } = await settingsPage({});
    (fixture.componentInstance as unknown as { save(key: string, value: boolean): void }).save('hideCollect', true);
    const request = http.expectOne((req) => req.url.endsWith('/visit-settings') && req.method === 'PATCH');
    expect(request.request.body).toEqual({ hideCollect: true });
    request.flush({ ...NO_VISIT_SETTINGS, hideCollect: true });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(shownSwitches(fixture.nativeElement as HTMLElement)).not.toContain('resultsBeforeCollection');
  });
});

describe('a visit’s history', () => {
  it('lists each step with who did it — an analyser by its name, a person by theirs', async () => {
    configure([
      { provide: DIALOG_DATA, useValue: { visitId: 'v1', code: 'V-0001' } },
      {
        provide: DialogRef,
        useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close: () => undefined, closed: EMPTY },
      },
    ]);
    const fixture = TestBed.createComponent(VisitHistoryModal);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith('/visits/v1/history'))
      .flush({
        visit: { _id: 'v1', code: 'V-0001', status: 'in_progress' },
        events: [
          { kind: 'registered', at: '2026-12-02T08:00:00Z', by: { _id: 'u1', name: { ar: 'منى', en: 'Mona' }, username: 'mona' } },
          { kind: 'collected', at: '2026-12-02T08:05:00Z', by: { _id: 'u2', name: null, username: 'nurse' }, tests: [{ ar: 'صورة دم', en: 'CBC' }] },
          { kind: 'resultEntered', at: '2026-12-02T09:00:00Z', by: null, tests: ['Glucose'], detail: { analyser: 'BS-240' } },
          { kind: 'paid', at: '2026-12-02T08:01:00Z', by: { _id: 'u1', name: { ar: 'منى', en: 'Mona' } }, detail: { amount: 150, method: 'cash' } },
          { kind: 'rejected', at: '2026-12-02T08:03:00Z', by: null, tests: ['CBC'], detail: { reason: 'clotted' } },
        ],
      });
    await fixture.whenStable();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const kinds = Array.from(host.querySelectorAll('[data-visit-event]')).map((node) => node.getAttribute('data-visit-event'));
    expect(kinds).toEqual(['registered', 'collected', 'resultEntered', 'paid', 'rejected']);
    const by = Array.from(host.querySelectorAll('[data-visit-event-by]')).map((node) => node.textContent?.trim());
    expect(by[0]).toContain('lis.visits.history.by');
    expect(by[2]).toContain('lis.visits.history.byAnalyser');
    expect(by[4]).toContain('lis.visits.history.nobody');
  });
});

const VISIT = {
  _id: 'v1',
  code: 'V-00042',
  status: 'pending',
  priority: 'urgent',
  createdAt: '2026-12-02T08:00:00Z',
  patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', phone: '01000000000', gender: 'female', dateOfBirth: '1990-01-01' },
  doctor: { _id: 'd1', name: 'Dr. Hany' },
  insuranceCompany: { _id: 'ins1', name: 'Engineers Syndicate' },
  invoice: { _id: 'inv1', code: 'INV-0009', remainingAmount: 60 },
  notes: 'Fasting since 10 pm',
} as unknown as VisitRow;
const ITEMS = [
  {
    _id: 'i1', visit: 'v1', status: 'sample_collected', price: 120,
    test: { _id: 't1', name: { ar: 'صورة دم', en: 'CBC' }, code: 'CBC', sampleType: 'blood', tubes: ['whole_blood_edta'], turnaroundTime: 24, category: { _id: 'c1', name: 'Haematology' } },
    sample: { collectedAt: '2026-12-02T08:10:00Z', barcode: 'V-00042', collectedBy: { _id: 'u1', username: 'nurse', name: { ar: 'منى', en: 'Mona' } } },
  },
  { _id: 'i2', visit: 'v1', status: 'pending', price: 60, test: { _id: 't2', name: { ar: 'سكر', en: 'Glucose' }, code: 'GLU', sampleType: 'blood', tubes: ['plasma_fluoride'], turnaroundTime: 2, category: { _id: 'c2', name: 'Chemistry' } } },
  { _id: 'i3', visit: 'v1', status: 'pending', price: 60, test: { _id: 't3', name: { ar: 'سكر تراكمي', en: 'HbA1c' }, code: 'HBA', sampleType: 'blood', tubes: ['whole_blood_edta'], turnaroundTime: 24, category: { _id: 'c2', name: 'Chemistry' } } },
] as unknown as VisitItem[];
const LAB = { name: 'Al-Andalus Lab', logo: null, phone: '0123', address: 'Cairo', taxNumber: null };

describe('the printed job order and invoice', () => {
  async function jobOrder(inputs: Record<string, unknown> = {}) {
    configure();
    const fixture = TestBed.createComponent(JobOrderSheet);
    fixture.componentRef.setInput('visit', VISIT);
    fixture.componentRef.setInput('items', ITEMS);
    fixture.componentRef.setInput('lab', LAB);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('a job order, as the sampling sheet: the visit and the patient, then each test under its tube', async () => {
    const host = await jobOrder({ printedBy: 'Reception desk', showMoney: true });
    expect(host.querySelector('[data-job-order-code]')?.textContent).toContain('V-00042');
    const info = host.querySelector('[data-job-order-patient]')!.textContent ?? '';
    expect(info).toContain('Sara Ali');
    expect(info).toContain('P-0001'); //            patient number
    expect(info).toContain('Engineers Syndicate'); // contract
    expect(info).toContain('lis.visitPrint.jobOrder.ageYmd'); // age in years, months and days
    expect(host.querySelector('[data-job-order-remaining]')?.textContent).toContain('60');

    // One row per test; the tube and its sample ID span the tests drawn into it.
    const rows = [...host.querySelectorAll('[data-job-order-test]')];
    expect(rows).toHaveLength(3);
    const tubes = [...host.querySelectorAll('[data-job-order-tube]')];
    expect(tubes).toHaveLength(2);
    expect(tubes[0].textContent).toContain('EDTA');
    expect(tubes[0].getAttribute('rowspan')).toBe('2');
    expect(host.querySelectorAll('[data-job-order-sample-id]')).toHaveLength(2);
    // The section and when the result is due (created + turnaround).
    expect(rows[0].textContent).toContain('Haematology');
    expect(rows[0].textContent).toContain('03-12-2026');
    // No test codes (the owner, 2026-12-02).
    expect(host.textContent).not.toContain('GLU');

    // What each section draws, by cap colour: Chemistry draws two tubes.
    const sections = host.querySelector('[data-job-order-sections]')!;
    expect(sections.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(sections.querySelectorAll('[data-job-order-section-tube]')).toHaveLength(3);

    // Comments, who collected, who printed — and urgent stands out.
    expect(host.querySelector('[data-job-order-comments]')?.textContent).toContain('Fasting since 10 pm');
    expect(host.querySelector('[data-job-order-collected]')?.textContent).toContain('lis.visitPrint.jobOrder.collectedByName');
    expect(host.textContent).toContain('Reception desk');
    expect(host.querySelector('[data-job-order-priority]')).not.toBeNull();
  });

  it('names the laboratory without its number, and gives the sections the whole width with nothing postponed (2026-12-03)', async () => {
    const host = await jobOrder();
    expect(host.textContent).toContain('Al-Andalus Lab');
    expect(host.textContent).not.toContain('0123');
    expect(host.querySelector('[data-job-order-held]')).toBeNull();
    expect(host.querySelector('[data-job-order-below]')?.classList.contains('job__below--split')).toBe(false);
  });

  it('lists the postponed samples beside the sections — never under a tube drawn today', async () => {
    const held = { ...ITEMS[1], collectLater: true } as unknown as VisitItem;
    const host = await jobOrder({ items: [ITEMS[0], held, ITEMS[2]] });

    const rows = [...host.querySelectorAll('[data-job-order-test]')];
    expect(rows).toHaveLength(2);
    const names = rows.map((row) => row.querySelector('.job__test-name')?.textContent?.trim());
    expect(names.some((name) => name === 'سكر' || name === 'Glucose')).toBe(false);
    const postponed = host.querySelector('[data-job-order-held]')!;
    const heldRows = [...postponed.querySelectorAll('[data-job-order-held-test]')];
    expect(heldRows).toHaveLength(1);
    expect(['سكر', 'Glucose']).toContain(heldRows[0].querySelector('.job__test-name')?.textContent?.trim());
    expect(host.querySelector('[data-job-order-below]')?.classList.contains('job__below--split')).toBe(true);
  });

  it('prints what is owed only to whoever may see the money', async () => {
    const host = await jobOrder({ showMoney: false });
    expect(host.querySelector('[data-job-order-remaining]')).toBeNull();
  });

  it('an invoice prints the lines and the server’s totals, and leaves a cancelled payment out', async () => {
    configure();
    const fixture = TestBed.createComponent(InvoiceSheet);
    fixture.componentRef.setInput('visit', VISIT);
    fixture.componentRef.setInput('items', ITEMS);
    fixture.componentRef.setInput('lab', LAB);
    fixture.componentRef.setInput('invoice', {
      _id: 'inv1', code: 'INV-0009', status: 'partial', subtotal: 180, discountAmount: 20, insuranceCoverage: 0,
      patientShare: 160, total: 160, paidAmount: 100, remainingAmount: 60,
    });
    fixture.componentRef.setInput('payments', [
      { _id: 'pay1', invoice: 'inv1', amount: 100, method: 'cash', collectedAt: '2026-12-02T08:01:00Z' },
      { _id: 'pay2', invoice: 'inv1', amount: 50, method: 'card', cancelledAt: '2026-12-02T08:02:00Z' },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-invoice-line]').length).toBe(ITEMS.length);
    expect(host.querySelector('[data-invoice-remaining]')?.textContent).toContain('60');
    expect(host.querySelectorAll('[data-invoice-payments] tbody tr').length).toBe(1);
    expect(host.querySelectorAll('[data-invoice-line-price]').length).toBe(ITEMS.length);

    // The laboratory hides each test’s price (`invoiceHidePrices`): the tests and the totals stay.
    fixture.componentRef.setInput('hidePrices', true);
    fixture.detectChanges();
    expect(host.querySelectorAll('[data-invoice-line]').length).toBe(ITEMS.length);
    expect(host.querySelector('[data-invoice-line-price]')).toBeNull();
    expect(host.querySelector('[data-invoice-remaining]')?.textContent).toContain('60');
  });

  it('a receipt roll gets a page as long as the receipt; a sheet keeps its name', () => {
    expect(invoicePage('A5', 10, 2)).toEqual({ size: 'A5', margin: '10mm' });
    const short = invoicePage('receipt80', 2, 0).size!;
    const long = invoicePage('receipt80', 20, 3).size!;
    expect(short.startsWith('80mm ')).toBe(true);
    expect(parseFloat(long.split(' ')[1])).toBeGreaterThan(parseFloat(short.split(' ')[1]));
  });
});
