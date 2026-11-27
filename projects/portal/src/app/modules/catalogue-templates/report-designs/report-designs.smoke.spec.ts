import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import {
  Letterhead,
  ReportOutput,
  ReportTemplateConfig,
  VisitReport,
  letterheadPreset,
} from '@lab-shared/reports';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { TemplateReportDesignPage } from './template-report-design-page';
import { TemplateReportDesignsPage } from './template-report-designs-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const routes: Routes = [
  { path: 'catalogue/report-designs', component: TemplateReportDesignsPage },
  { path: 'catalogue/report-designs/:id', component: TemplateReportDesignPage },
];

/** A saved design, as the API answers it. */
const CLASSIC = (letterhead: Letterhead) => ({
  _id: 'd1',
  name: { ar: 'كلاسيك', en: 'Classic' },
  code: 'CLASSIC',
  description: 'A blue band',
  isActive: true,
  letterhead,
  body: { showFlag: false },
  page: { size: 'A5' },
  print: {},
  status: 'active',
});

function configure(extra: unknown[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...extra,
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter(routes),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
    ] as never[],
  });
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let pass = 0; pass < 2; pass++) {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }
}

const part = (host: Element | null | undefined, name: string) =>
  host?.querySelector(`[data-report-part="${name}"]`) as HTMLElement | null;

/**
 * The portal's report designs: the list, and the designer built on the same
 * `@lab-shared/reports` components a laboratory uses — rendered, because a
 * template mistake there compiles and leaves a blank page.
 */
describe('report designs', () => {
  it('renders the list', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/report-designs');
    expect(harness.routeNativeElement?.textContent).toContain('portal.catalogue.reportDesigns.add');
  });

  it('opens a new design with every settings tab and a live preview', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/report-designs/new');
    await settle(harness);
    const host = harness.routeNativeElement as HTMLElement;
    expect(host.textContent).toContain('portal.catalogue.reportDesigns.tabs.letterhead');
    expect(host.textContent).toContain('portal.catalogue.reportDesigns.tabs.page');
    expect(part(host, 'header')?.textContent).toContain('Sample Medical Laboratory');
  });

  it('sets the patient block beside the letterhead, and draws it in the repeating head', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/report-designs/new');
    await settle(harness);
    const host = harness.routeNativeElement as HTMLElement;
    // Each tab is a pane of its own; the block's settings belong with the
    // letterhead because the block prints at the top of every sheet with it.
    const pane = (selector: string) => host.querySelector(selector)?.closest('[item]') ?? null;

    expect(host.querySelector('[data-patient-settings]')).not.toBeNull();
    expect(pane('[data-patient-settings]')).toBe(pane('lab-letterhead-designer'));
    expect(pane('[data-patient-settings]')).not.toBe(pane('[data-row-border]'));

    const patient = host.querySelector('[data-report-patient]') as HTMLElement;
    expect(part(host, 'page-head')?.contains(patient)).toBe(true);
  });

  it('loads a design, previews its letterhead, and saves it back with its rows', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/report-designs/d1');
    const http = TestBed.inject(HttpTestingController);
    const letterhead: Letterhead = letterheadPreset('bilingual');
    http.expectOne((req) => req.url.endsWith('/catalogue-templates/report-designs/d1')).flush({
      _id: 'd1',
      name: { ar: 'كلاسيك', en: 'Classic' },
      code: 'CLASSIC',
      isActive: true,
      letterhead,
      body: { showFlag: false },
      page: {},
      print: {},
      status: 'active',
    });
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(part(host, 'header')?.textContent).toContain('معمل تجريبي للتحاليل الطبية');

    const page = harness.routeDebugElement?.componentInstance as {
      form: { get(path: string): { setValue(value: unknown): void } };
      store: { save(): void; dirty(): boolean };
    };
    // What was loaded is the saved state: nothing to save yet.
    expect(page.store.dirty()).toBe(false);

    page.form.get('code').setValue('classic-2');
    page.store.save();

    const patch = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.endsWith('/catalogue-templates/report-designs/d1'),
    );
    const body = patch.request.body as { code: string; letterhead: Letterhead; body: { showFlag: boolean } };
    expect(body.code).toBe('CLASSIC-2');
    expect(body.letterhead.header.rows).toHaveLength(letterhead.header.rows.length);
    expect(body.body.showFlag).toBe(false);
    expect(body.body).not.toHaveProperty('parameterOrder');
  });
});

/**
 * Duplicating a design.
 *
 * There is no duplicate ENDPOINT, deliberately: the copy is the create page
 * opened over an existing design, so nothing is written until the operator
 * saves and every field — the letterhead included — is in front of them first.
 * What has to hold is that the save CREATES rather than overwrites, and that
 * the page opens saveable: a copy that opens looking "saved" has a disabled
 * save button and no way to explain itself.
 */
describe('copying a report design', () => {
  it('opens the create page over its data, renamed, re-coded and saveable', async () => {
    configure();
    const harness = await RouterTestingHarness.create(
      '/catalogue/report-designs/new?copyOf=d1',
    );
    const http = TestBed.inject(HttpTestingController);
    const letterhead = letterheadPreset('bilingual');
    // Read from the design it copies — the same GET the designer uses.
    http.expectOne((req) => req.url.endsWith('/catalogue-templates/report-designs/d1')).flush(
      CLASSIC(letterhead),
    );
    await settle(harness);

    const page = harness.routeDebugElement?.componentInstance as {
      form: { getRawValue(): Record<string, any>; get(path: string): any };
      store: { save(): void; dirty(): boolean };
      isNew(): boolean;
    };

    expect(page.isNew()).toBe(true);
    const value = page.form.getRawValue();
    expect(value['id']).toBeNull();
    expect(value['name']).toEqual({ ar: 'كلاسيك (نسخة)', en: 'Classic (copy)' });
    expect(value['code']).toBe('CLASSIC-COPY');
    // The settings came with it, not just the name.
    expect(value['page'].size).toBe('A5');
    expect(value['body'].showFlag).toBe(false);
    // A copy has something to save the moment it opens.
    expect(page.store.dirty()).toBe(true);

    page.store.save();
    const request = http.expectOne(
      (req) => req.url.endsWith('/catalogue-templates/report-designs') && req.method === 'POST',
    );
    const body = request.request.body as {
      code: string;
      letterhead: Letterhead;
      page: { size: string };
    };
    // POST, not PATCH: the design it was taken from is untouched.
    expect(body.code).toBe('CLASSIC-COPY');
    expect(body.page.size).toBe('A5');
    // The drawn letterhead travels too — its rows are FormArrays, which a
    // patch cannot grow, so this is the part a copy silently loses.
    expect(body.letterhead.header.rows).toHaveLength(letterhead.header.rows.length);
  });
});

/**
 * What the look is judged OVER.
 *
 * A design meant for a urine analysis was previewed over the made-up blood
 * count, which says nothing about how twenty short answers will sit on the
 * page. Picking analyses draws their real columns, sections and intervals —
 * the readings stay made up, because the platform has none — and printing puts
 * the same sheet on paper, which is the only place paper size and margins are
 * actually visible.
 */
describe('previewing a design over chosen analyses', () => {
  const URINE = {
    _id: 't1',
    name: 'Urine Analysis',
    code: 'URINE',
    category: { _id: 'c1', name: { ar: 'تحاليل البول', en: 'Urinalysis' } },
    sampleType: 'urine',
    sections: [{ _id: 's1', name: 'Microscopic examination' }],
    status: 'active',
  };
  const COLUMNS = [
    {
      _id: 'l1',
      parameter: 'p1',
      order: 0,
      section: 's1',
      required: true,
      visible: true,
      name: 'Pus Cells',
      code: 'PUS',
      reportKey: 'Pus',
      unit: '/HPF',
      valueType: 'numeric',
      references: [{ profile: 'r1', normalFrom: 0, normalTo: 5 }],
    },
    {
      _id: 'l2',
      parameter: 'p2',
      order: 1,
      section: 's1',
      required: false,
      visible: true,
      name: 'Epithelial Cells',
      code: 'EPI',
      unit: '/HPF',
      valueType: 'numeric',
      references: [{ profile: 'r1', normalFrom: 0, normalTo: 3 }],
    },
  ];

  it('draws the picked analysis, and prints the sheet the preview is drawing', async () => {
    const printPreview = vi.fn();
    configure([{ provide: ReportOutput, useValue: { printPreview } }]);
    const harness = await RouterTestingHarness.create('/catalogue/report-designs/new');
    await settle(harness);

    const page = harness.routeDebugElement?.componentInstance as {
      previewPick: { setValue(value: string[]): void };
      form: { get(path: string): { setValue(value: unknown): void } };
      print(): void;
    };
    page.previewPick.setValue(['t1']);

    // Two reads: the analysis for its sections and category, and its columns
    // composed with the definitions behind them — the units and intervals only
    // that read resolves.
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith('/catalogue-templates/tests/t1')).flush(URINE);
    http
      .expectOne((req) => req.url.endsWith('/catalogue-templates/tests/t1/parameters'))
      .flush(COLUMNS);
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    const body = host.querySelector('[data-report-part="body"]') as HTMLElement;
    // Its own name, under the heading of the category it belongs to.
    expect(body.textContent).toContain('Urine Analysis');
    expect(body.textContent).toContain('Urinalysis');
    // The column prints its REPORT KEY where it has one — `Pus`, not `Pus Cells`
    // — and its name where it has none.
    expect(body.textContent).toContain('Pus ');
    expect(body.textContent).not.toContain('Pus Cells');
    expect(body.textContent).toContain('Epithelial Cells');
    // The analysis's own grouping, copied to a laboratory on import.
    expect(body.textContent).toContain('Microscopic examination');
    // The made-up blood count is gone: the pick replaced it, it did not join it.
    expect(body.textContent).not.toContain('Complete Blood Count');

    // Printing takes the look explicitly — a preview's analyses belong to no
    // template, so reading the paper off them would print the defaults.
    page.form.get('page.size').setValue('A5');
    page.print();
    const [report, chrome] = printPreview.mock.calls[0] as [VisitReport, ReportTemplateConfig];
    expect(report.tests[0].name).toBe('Urine Analysis');
    expect(chrome.page.size).toBe('A5');
  });
});
