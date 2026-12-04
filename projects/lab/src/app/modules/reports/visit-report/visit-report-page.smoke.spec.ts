import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ReportOutput, sampleReport } from '@lab-shared/reports';
import { PageHeadService } from '@space/ui';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { provideModal } from '@space/ui-modal';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PERM } from '../../../core/permissions/perm-keys';
import { NO_VISIT_SETTINGS, VisitSettings, VisitSettingsService } from '../../../core/settings/visit-settings';
import { WhatsappResultSender } from '../../whatsapp/send/whatsapp-result-sender';
import { VisitReportPage } from './visit-report-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(perms: string[] | 'all' = 'all', visitSettings: Partial<VisitSettings> = {}) {
  const settings = { ...NO_VISIT_SETTINGS, ...visitSettings };
  const has = (key: string) => perms === 'all' || perms.includes(key);
  const sender = { open: vi.fn(async () => null) };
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
      provideRouter([{ path: 'reports/visits/:visitId', component: VisitReportPage }]),
      ...provideModal(),
      {
        provide: PermissionsService,
        useValue: { has, hasAny: (keys: string[]) => keys.some(has), hasAll: (keys: string[]) => keys.every(has) },
      },
      // Printing and the PDF are the library's; the page only calls them.
      { provide: ReportOutput, useValue: { print: vi.fn(), exportPdf: vi.fn(async () => undefined), pdfBlob: vi.fn() } },
      { provide: WhatsappResultSender, useValue: sender },
      // The laboratory's visit settings: every switch off unless a test says otherwise.
      { provide: VisitSettingsService, useValue: { settings: () => settings, whenLoaded: () => of(settings) } },
    ] as never[],
  });
  return sender;
}

async function open(
  visitStatus: string,
  perms: string[] | 'all' = 'all',
  visitSettings: Partial<VisitSettings> = {},
  report = sampleReport(),
) {
  const sender = configure(perms, visitSettings);
  const harness = await RouterTestingHarness.create('/reports/visits/v1');
  const http = TestBed.inject(HttpTestingController);
  const request = http.expectOne((req) => req.url.includes('/reports/visits/v1'));
  request.flush(report);
  for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
    request.flush({ _id: 'v1', code: 'V-0001', status: visitStatus, patient: 'p1', priority: 'normal' });
  }
  for (const request of http.match((req) => req.url.endsWith('/whatsapp/visits/v1/messages'))) {
    request.flush([
      { _id: 'm2', kind: 'result', phone: '01001234567', deliveryStatus: 'failed', error: 'Not on WhatsApp', createdAt: '2026-09-29T07:10:00.000Z' },
      { _id: 'm1', kind: 'result', phone: '01001234567', deliveryStatus: 'read', createdAt: '2026-09-29T07:05:00.000Z' },
    ]);
  }
  await harness.fixture.whenStable();
  harness.detectChanges();
  return { harness, http, sender, request, host: harness.routeNativeElement as HTMLElement };
}

/** The visit report page, with its WhatsApp button and trail. */
describe('the visit report page', () => {
  it('renders the report, the send button and the trail of earlier sends', async () => {
    const { host } = await open('completed');
    expect(host.querySelector('lab-report-sheet')).not.toBeNull();
    expect(host.querySelector('[data-send-whatsapp]')?.textContent).toContain('lis.whatsapp.send.action');
    expect(host.querySelectorAll('[data-trail-row]').length).toBe(2);
    expect(host.querySelector('[data-trail-resend]')).not.toBeNull();
  });

  it('sends the report on screen, and a failed row again forced to its number', async () => {
    const { host, sender } = await open('in_progress');
    (host.querySelector('[data-send-whatsapp] button') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(sender.open).toHaveBeenCalledWith(
      expect.objectContaining({ visitId: 'v1', visitStatus: 'in_progress', force: false, report: expect.anything() }),
    );

    sender.open.mockClear();
    (host.querySelector('[data-trail-resend] button') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(sender.open).toHaveBeenCalledWith(expect.objectContaining({ phone: '01001234567', force: true }));
  });

  it('puts "back to visit" at the end of the page head, and the previous-results switch on a line of its own', async () => {
    const { host } = await open('completed');
    // Handed to the layout's page head, not drawn in the page's own toolbar.
    expect(TestBed.inject(PageHeadService).actions()).not.toBeNull();
    expect(host.querySelector('[data-back-to-visit]')).toBeNull();
    const row = host.querySelector('[data-report-previous-row]');
    expect(row?.querySelector('[data-report-previous-toggle]')).not.toBeNull();
    expect(row?.querySelector('sa-btn')).toBeNull();
  });

  it('hides the button for a cancelled visit', async () => {
    const { host } = await open('cancelled');
    expect(host.querySelector('[data-send-whatsapp]')).toBeNull();
  });

  it('shows neither without the WhatsApp permissions, and reads no visit or trail', async () => {
    const { host, http } = await open('completed', [PERM.labReportsView]);
    expect(host.querySelector('[data-send-whatsapp]')).toBeNull();
    expect(host.querySelector('app-whatsapp-visit-trail')).toBeNull();
    expect(http.match((req) => req.url.includes('whatsapp')).length).toBe(0);
  });
});

/**
 * Choosing which tests go on the report. All are in by default; what is
 * ticked is what shows, prints, exports and goes on WhatsApp — one report, so
 * the four never disagree.
 */
describe('choosing the tests on the report', () => {
  /** The picker's rows, opened. They render in the CDK overlay, outside the page. */
  async function openPicker(harness: RouterTestingHarness, host: HTMLElement) {
    host.querySelector<HTMLButtonElement>('[data-report-tests-trigger] button')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();
  }
  const rows = () => Array.from(document.querySelectorAll<HTMLElement>('.cdk-overlay-container [data-report-test]'));
  /** A menu item's click lands on its inner row, which is what emits `clicked`. */
  const press = (item: Element) => (item.querySelector('div') as HTMLElement).click();
  const printed = () => (TestBed.inject(ReportOutput).print as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0];

  it('lists every test, ticked — and prints them all until one is taken out', async () => {
    const { harness, host } = await open('completed');
    const all = sampleReport().tests;
    expect(all.length).toBeGreaterThan(1);

    await openPicker(harness, host);
    expect(rows()).toHaveLength(all.length);
    expect(host.querySelector('[data-report-partial]')).toBeNull();

    host.querySelector<HTMLButtonElement>('sa-btn[icon="print"] button')!.click();
    expect(printed().tests).toHaveLength(all.length);
  });

  it('prints, exports and sends only the tests left ticked, and says so above the sheet', async () => {
    const { harness, host, sender } = await open('completed');
    const all = sampleReport().tests;
    await openPicker(harness, host);
    const first = rows()[0];
    const dropped = first.getAttribute('data-report-test');
    press(first);
    harness.detectChanges();
    await harness.fixture.whenStable();

    expect(host.querySelector('[data-report-partial]')).not.toBeNull();
    const keyOf = (test: { code?: string | null; name: string }) => test.code || test.name;

    host.querySelector<HTMLButtonElement>('sa-btn[icon="print"] button')!.click();
    expect(printed().tests).toHaveLength(all.length - 1);
    expect(printed().tests.map(keyOf)).not.toContain(dropped);

    host.querySelector<HTMLButtonElement>('sa-btn[icon="pdf"] button')!.click();
    await Promise.resolve();
    const exported = (TestBed.inject(ReportOutput).exportPdf as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0];
    expect(exported.tests.map(keyOf)).not.toContain(dropped);

    (host.querySelector('[data-send-whatsapp] button') as HTMLButtonElement).click();
    await Promise.resolve();
    const sent = (sender.open.mock.calls.at(-1) as unknown as [{ report: { tests: { code?: string; name: string }[] } }])[0];
    expect(sent.report.tests.map(keyOf)).not.toContain(dropped);
  });

  it('keeps the last test in, and puts every one back with “All tests”', async () => {
    const { harness, host } = await open('completed');
    const all = sampleReport().tests;
    await openPicker(harness, host);
    // Take out every test but… the last one refuses to go.
    for (const row of rows()) {
      press(row);
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    host.querySelector<HTMLButtonElement>('sa-btn[icon="print"] button')!.click();
    expect(printed().tests).toHaveLength(1);

    press(document.querySelector('.cdk-overlay-container [data-report-tests-all]')!);
    harness.detectChanges();
    await harness.fixture.whenStable();
    host.querySelector<HTMLButtonElement>('sa-btn[icon="print"] button')!.click();
    expect(printed().tests).toHaveLength(all.length);
    expect(host.querySelector('[data-report-partial]')).toBeNull();
  });
});

/** A culture still on the bench, reported before its result — opened from the cultures page. */
describe('a preliminary culture report', () => {
  it('asks for that culture alone, and prints its preliminary band', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/reports/visits/v1?preliminary=item7');
    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne((req) => req.url.includes('/reports/visits/v1'));
    expect(request.request.urlWithParams).toContain('?preliminary=item7');
    request.flush({
      ...sampleReport(),
      tests: [{ name: 'Urine Culture', category: 'Microbiology', isAmended: false, template: null, parameters: [], preliminary: { stage: 'no_growth_yet', hours: 24 } }],
    });
    for (const other of http.match((req) => req.url.endsWith('/visits/v1'))) {
      other.flush({ _id: 'v1', code: 'V-0001', status: 'in_progress', patient: 'p1', priority: 'normal' });
    }
    for (const other of http.match((req) => req.url.endsWith('/whatsapp/visits/v1/messages'))) other.flush([]);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const host = harness.routeNativeElement as HTMLElement;
    expect(host.querySelector('[data-report-preliminary-text]')!.textContent).toContain('24');
  });
});

/**
 * The laboratory's visit settings (2026-12-02): printing before approval asks
 * for the entered results too and says how many are not approved; WhatsApp
 * sends them only where sending before approval is allowed as well.
 */
describe('a laboratory that prints before approval', () => {
  /** The sample report with its first test entered and not approved yet. */
  function partlyApproved() {
    const report = sampleReport();
    return { ...report, tests: report.tests.map((test, index) => (index === 0 ? { ...test, verifiedAt: null } : test)) };
  }

  it('asks for results not approved yet only where it prints them', async () => {
    const off = await open('in_progress');
    expect(off.request.request.urlWithParams).not.toContain('unverified');

    const on = await open('in_progress', 'all', { printBeforeApproval: true }, partlyApproved());
    expect(on.request.request.urlWithParams).toContain('unverified=true');
    expect(on.host.querySelector('[data-report-unapproved]')?.textContent).toContain('lis.visitSettings.report.unapproved');
  });

  it('prints them, but sends on WhatsApp only the approved ones unless that is allowed too', async () => {
    const all = partlyApproved().tests.length;
    const { host, sender } = await open('in_progress', 'all', { printBeforeApproval: true }, partlyApproved());
    host.querySelector<HTMLButtonElement>('sa-btn[icon="print"] button')!.click();
    expect((TestBed.inject(ReportOutput).print as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0].tests).toHaveLength(all);

    (host.querySelector('[data-send-whatsapp] button') as HTMLButtonElement).click();
    await Promise.resolve();
    const sent = (sender.open.mock.calls.at(-1) as unknown as [{ report: { tests: unknown[] } }])[0];
    expect(sent.report.tests).toHaveLength(all - 1);

    const both = await open('in_progress', 'all', { printBeforeApproval: true, whatsappBeforeApproval: true }, partlyApproved());
    (both.host.querySelector('[data-send-whatsapp] button') as HTMLButtonElement).click();
    await Promise.resolve();
    const sentAll = (both.sender.open.mock.calls.at(-1) as unknown as [{ report: { tests: unknown[] } }])[0];
    expect(sentAll.report.tests).toHaveLength(all);
  });
});
