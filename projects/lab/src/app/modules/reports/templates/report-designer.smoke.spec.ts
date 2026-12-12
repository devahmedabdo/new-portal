import { DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { printPageCss } from '@space/core-print';
import { Letterhead, PX_PER_MM, ReportPreview, letterheadPreset, reportFileName, sampleReport } from '@lab-shared/reports';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ReportTemplateRow } from '../data-access/reports.models';
import { LetterheadLibraryModal } from '../letterhead/letterhead-library-modal';
import { LetterheadPage } from '../letterhead/letterhead-page';
import { ReportLibraryModal } from './report-library-modal';
import { ReportTemplatePage } from './report-template-page';
import { ReportTemplatesPage } from './report-templates-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(routes: Routes = [], extra: unknown[] = []): void {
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
      provideRouter(routes),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      ...extra,
    ] as never[],
  });
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  // Twice: a load settles the form, and the form's new value then redraws the preview.
  for (let pass = 0; pass < 2; pass++) {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }
}

function template(id: string, name: string, tests: ReportTemplateRow['tests']): ReportTemplateRow {
  return { _id: id, name: { ar: name, en: name }, isDefault: false, tests, status: 'active' } as unknown as ReportTemplateRow;
}

const CBC = { _id: 'cbc', name: 'Complete Blood Count', code: 'CBC' };

/** A letterhead whose header is one line of the lab's own words. */
function letterheadSaying(words: string): Letterhead {
  const minimal = letterheadPreset('minimal');
  return {
    ...minimal,
    header: {
      ...minimal.header,
      rows: [
        { start: [{ type: 'text', html: `<p>${words}</p>` }], center: [], end: [], startAlign: 'start', centerAlign: 'center', endAlign: 'end', divider: false },
      ],
    },
  };
}

const part = (host: Element | null | undefined, name: string) =>
  host?.querySelector(`[data-report-part="${name}"]`) as HTMLElement | null;

describe('printing paper', () => {
  it('turns a template page into the print job @page rule', () => {
    const css = printPageCss({
      size: 'A5',
      orientation: 'landscape',
      margin: '5mm 6mm 7mm 8mm',
      pageNumbers: 'Page {page} of {pages}',
    });
    expect(css).toContain('size: A5 landscape;');
    expect(css).toContain('margin: 5mm 6mm 7mm 8mm;');
    expect(css).toContain('content: "Page " counter(page) " of " counter(pages);');
  });

  it('cannot be closed early by a value', () => {
    const css = printPageCss({ margin: '1mm} body{display:none' });
    expect(css.match(/\{/g)).toHaveLength(1);
  });

  it('names the file after the visit', () => {
    expect(reportFileName(sampleReport())).toBe('report-V-0001');
  });
});

/**
 * The template designer. A template no longer draws a header or footer of its
 * own — it prints the lab's letterhead or not — so the preview must show the
 * letterhead the lab saved, redrawn from the form as it is edited.
 */
describe('the template designer', () => {
  const routes: Routes = [
    { path: 'report-templates', component: ReportTemplatesPage },
    { path: 'report-templates/:id', component: ReportTemplatePage },
  ];

  it('opens a new template with a live preview, the letterhead switches and every settings tab, and asks for a save before linking tests', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-templates/new');
    const host = harness.routeNativeElement as HTMLElement;
    expect(host.textContent).toContain('reportDesign.preview.title');
    expect(host.textContent).toContain('lis.reportTemplates.tabs.letterhead');
    expect(host.textContent).toContain('lis.reportTemplates.tabs.page');
    expect(host.textContent).toContain('lis.reportTemplates.tests.saveFirst');
    // The default letterhead until the lab's own arrives.
    expect(part(host, 'header')?.textContent).toContain('Sample Medical Laboratory');
  });

  it('sets the patient block on the letterhead tab, where it prints, and draws it in the repeating head', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-templates/new');
    const host = harness.routeNativeElement as HTMLElement;
    // Each tab is a pane of its own; two settings share a tab when they share one.
    const pane = (selector: string) => host.querySelector(selector)?.closest('[item]') ?? null;

    expect(host.querySelector('[data-patient-settings]')).not.toBeNull();
    // With the header's own switches…
    expect(pane('[data-patient-settings]')).toBe(pane('[formGroupName="header"]'));
    // …and no longer among the table settings.
    expect(pane('[data-patient-settings]')).not.toBe(pane('[data-row-border]'));

    // And the preview draws it where it will print: the head that repeats.
    const patient = host.querySelector('[data-report-patient]') as HTMLElement;
    expect(part(host, 'page-head')?.contains(patient)).toBe(true);
  });

  it('previews the lab letterhead, and redraws the page from the form before anything is saved', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-templates/new');
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('/report-templates/letterhead'))) {
      request.flush({ ...letterheadSaying('Al Mehwar Lab'), saved: true });
    }
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(part(host, 'header')?.textContent).toContain('Al Mehwar Lab');

    const page = harness.routeDebugElement?.componentInstance as {
      form: { get(path: string): { setValue(value: unknown): void } };
    };
    page.form.get('header.show').setValue(false);
    page.form.get('page.orientation').setValue('landscape');
    await settle(harness);

    expect(part(host, 'header')).toBeNull();
    expect(part(host, 'footer')).not.toBeNull();
    // The preview cuts pages from a sheet laid out at the content box's width:
    // a landscape A4 less its two 10 mm margins.
    const sheet = host.querySelector('lab-report-pages lab-report-sheet') as HTMLElement;
    expect((sheet.parentElement as HTMLElement).style.width).toBe(`${Math.round((297 - 10 - 10) * PX_PER_MM)}px`);
  });

  it('previews the printed look from the print settings', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-templates/new');
    const page = harness.routeDebugElement?.componentInstance as {
      form: { get(path: string): { setValue(value: unknown): void } };
    };
    const host = harness.routeNativeElement as HTMLElement;

    page.form.get('print.hideHeader').setValue(true);
    await settle(harness);
    // A PDF preview still shows the header it will always carry.
    expect(part(host, 'header')).not.toBeNull();

    const preview = harness.routeDebugElement?.query(By.directive(ReportPreview)).componentInstance as ReportPreview;
    preview.printed.set(true);
    await settle(harness);
    expect(part(host, 'header')).toBeNull();
    expect(part(host, 'header-space')).not.toBeNull();
    // The switch that keeps the header's room shows once the header is hidden; the footer's does not.
    expect(host.querySelector('[formControlName="reserveHeaderSpace"]')).not.toBeNull();
    expect(host.querySelector('[formControlName="reserveFooterSpace"]')).toBeNull();
  });

  it('lists the tests a template prints, and warns before moving one from another template', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-templates/t1');
    const http = TestBed.inject(HttpTestingController);

    for (const request of http.match((req) => req.url.endsWith('/report-templates/t1'))) {
      request.flush(template('t1', 'Haematology', [CBC]));
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
    for (const request of http.match((req) => req.url.endsWith('/report-templates'))) {
      request.flush({ data: [template('t1', 'Haematology', ['cbc']), template('t2', 'Chemistry', ['glu'])] });
    }
    await harness.fixture.whenStable();
    harness.detectChanges();

    const host = harness.routeNativeElement as HTMLElement;
    expect(host.textContent).toContain('CBC');
    expect(host.textContent).toContain('lis.reportTemplates.tests.unlink');
    expect(host.textContent).not.toContain('lis.reportTemplates.tests.saveFirst');

    const page = harness.routeDebugElement?.componentInstance as { pickedTest: { set(id: string): void } };
    page.pickedTest.set('glu');
    harness.detectChanges();
    expect(host.textContent).toContain('lis.reportTemplates.tests.movesFrom');

    page.pickedTest.set('cbc');
    harness.detectChanges();
    expect(host.textContent).toContain('lis.reportTemplates.tests.alreadyHere');
  });

  it('names the tests each template prints in the list, beside the letterhead and the library', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-templates');
    const http = TestBed.inject(HttpTestingController);

    const many = ['A', 'B', 'C', 'D', 'E'].map((code) => ({ _id: code, name: code, code }));
    for (const request of http.match((req) => req.url.endsWith('/report-templates'))) {
      request.flush({ data: [template('t1', 'Haematology', many), template('t2', 'Empty', [])] });
    }
    await harness.fixture.whenStable();
    harness.detectChanges();

    const text = harness.routeNativeElement?.textContent ?? '';
    expect(text).toContain('Haematology');
    expect(text).toContain('lis.reportTemplates.moreTests');
    expect(text).toContain('lis.reportTemplates.noTests');
    expect(text).toContain('lis.letterhead.title');
    expect(text).toContain('lis.reportTemplates.library.action');
  });
});

/** The one letterhead every template prints. */
describe('the lab letterhead page', () => {
  const routes: Routes = [{ path: 'report-letterhead', component: LetterheadPage }];

  it('opens on the letterhead reports print today, and says when it is only derived from the default template', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-letterhead');
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith('/report-templates/letterhead')).flush({
      ...letterheadPreset('bilingual'),
      saved: false,
    });
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(host.textContent).toContain('lis.letterhead.derived');
    expect(host.querySelector('lab-letterhead-designer')).not.toBeNull();
    // The rows the form was given are the rows the preview draws.
    expect(part(host, 'header')?.textContent).toContain('معمل تجريبي للتحاليل الطبية');
  });

  it('saves the letterhead as designed, rows and all', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-letterhead');
    const http = TestBed.inject(HttpTestingController);
    const loaded = letterheadPreset('classic');
    http.expectOne((req) => req.url.endsWith('/report-templates/letterhead')).flush({ ...loaded, saved: true });
    await settle(harness);

    const page = harness.routeDebugElement?.componentInstance as {
      form: { get(path: string): { setValue(value: unknown): void } };
      store: { save(): void };
    };
    page.form.get('header.bgColor').setValue('#123456');
    page.store.save();

    const put = http.expectOne((req) => req.method === 'PUT' && req.url.endsWith('/report-templates/letterhead'));
    const body = put.request.body as Letterhead;
    expect(body.header.bgColor).toBe('#123456');
    expect(body.header.rows).toHaveLength(loaded.header.rows.length);
    expect(body.footer.rows).toHaveLength(loaded.footer.rows.length);
  });

  it('offers the fields the lab added to its profile, and previews one placed on the letterhead', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-letterhead');
    const http = TestBed.inject(HttpTestingController);
    const minimal = letterheadPreset('minimal');
    http.expectOne((req) => req.url.endsWith('/report-templates/letterhead')).flush({
      ...minimal,
      header: {
        ...minimal.header,
        rows: [
          { start: [], center: [{ type: 'customField', key: 'cr', label: 'C.R.' }], end: [], centerAlign: 'center', divider: false },
        ],
      },
      saved: true,
    });
    http.expectOne((req) => req.url.endsWith('/lab-profile')).flush({
      _id: 't1',
      name: { ar: 'معمل المحور', en: 'Al Mehwar Lab' },
      code: 'almehwar',
      signatures: [],
      customFields: [{ key: 'cr', label: 'Commercial register', kind: 'text', text: '123456' }],
    });
    await settle(harness);

    const designer = harness.routeDebugElement?.query(By.css('lab-letterhead-designer')).componentInstance as {
      customFields(): unknown;
    };
    expect(designer.customFields()).toEqual([{ key: 'cr', label: 'Commercial register', kind: 'text' }]);

    const host = harness.routeNativeElement as HTMLElement;
    expect(host.querySelector('[data-custom-field-key]')).not.toBeNull();
    expect(part(host, 'header')?.textContent).toContain('C.R. 123456');
  });

  it('previews the stamp where the letterhead places it — the sample belongs to no template to switch it on', async () => {
    configure(routes);
    const harness = await RouterTestingHarness.create('/report-letterhead');
    const http = TestBed.inject(HttpTestingController);
    const minimal = letterheadPreset('minimal');
    http.expectOne((req) => req.url.endsWith('/report-templates/letterhead')).flush({
      ...minimal,
      footer: {
        ...minimal.footer,
        rows: [{ start: [], center: [], end: [{ type: 'stamp' }], centerAlign: 'center', divider: false }],
      },
      saved: true,
    });
    http.expectOne((req) => req.url.endsWith('/lab-profile')).flush({
      _id: 't1',
      name: { ar: 'معمل تجريبي', en: 'Sample Lab' },
      code: 'sample',
      signatures: [],
      stamp: 'data:image/png;base64,iVBORw0KGgo=',
    });
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(part(host, 'footer')?.querySelector('[data-letterhead-stamp]')).not.toBeNull();
  });
});

/** The platform's ready designs. */
describe('the design library', () => {
  it('previews a design, and imports it without replacing the letterhead unless asked', async () => {
    const close = vi.fn();
    configure(
      [],
      [
        {
          provide: DialogRef,
          useValue: {
            disableClose: false,
            backdropClick: new Subject<MouseEvent>(),
            keydownEvents: new Subject<KeyboardEvent>(),
            close,
            closed: EMPTY,
          },
        },
      ],
    );
    const fixture = TestBed.createComponent(ReportLibraryModal);
    fixture.detectChanges();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith('/report-templates/library')).flush([
      {
        _id: 'd1',
        name: { ar: 'كلاسيك', en: 'Classic' },
        code: 'CLASSIC',
        description: 'A blue band',
        letterhead: letterheadSaying('Library Letterhead'),
        body: {},
        page: {},
        print: {},
        importedCount: 2,
      },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('CLASSIC');
    expect(host.textContent).toContain('lis.reportTemplates.library.imported');
    expect(part(host, 'header')?.textContent).toContain('Library Letterhead');

    (fixture.componentInstance as unknown as { importSelected(): void }).importSelected();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/report-templates/library/d1/import'));
    expect(post.request.body).toEqual({ isDefault: false, applyLetterhead: false });
    post.flush({ _id: 't9' });

    expect(close).toHaveBeenCalledWith({ _id: 't9' });
  });
});

/**
 * The platform's ready LETTERHEADS, offered without a design.
 *
 * A separate decision from importing a design, and a heavier one: it replaces
 * the header every template prints, with no undo. The modal says so, and the
 * import is one call that answers the lab's new letterhead.
 */
describe('the letterhead library', () => {
  it('previews a platform letterhead and imports it onto the lab', async () => {
    const close = vi.fn();
    configure(
      [],
      [
        {
          provide: DialogRef,
          useValue: {
            disableClose: false,
            backdropClick: new Subject<MouseEvent>(),
            keydownEvents: new Subject<KeyboardEvent>(),
            close,
            closed: EMPTY,
          },
        },
      ],
    );
    const fixture = TestBed.createComponent(LetterheadLibraryModal);
    fixture.detectChanges();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith('/report-templates/letterhead-library')).flush([
      {
        _id: 'l1',
        name: { ar: 'ترويسة زرقاء', en: 'Blue band' },
        code: 'BLUE',
        description: 'A blue band',
        letterhead: letterheadSaying('Platform Letterhead'),
      },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('BLUE');
    // The warning is not a footnote: this replaces every template's header.
    expect(host.textContent).toContain('lis.letterhead.library.replaceWarning');
    expect(part(host, 'header')?.textContent).toContain('Platform Letterhead');

    (fixture.componentInstance as unknown as { importSelected(): void }).importSelected();
    const post = http.expectOne(
      (req) =>
        req.method === 'POST' &&
        req.url.endsWith('/report-templates/letterhead-library/l1/import'),
    );
    const saved = { ...letterheadSaying('Platform Letterhead'), language: 'en', saved: true };
    post.flush(saved);

    // Closed WITH the lab's new letterhead, which the page sets into its form
    // rather than reloading.
    expect(close).toHaveBeenCalledWith(saved);
  });
});
