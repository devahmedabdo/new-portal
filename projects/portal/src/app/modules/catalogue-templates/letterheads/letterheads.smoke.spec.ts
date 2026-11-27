import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { By } from '@angular/platform-browser';
import { PermissionsService } from '@space/core-permissions';
import {
  Letterhead,
  LetterheadDesigner,
  SAMPLE_LAB_LOGO,
  letterheadPreset,
} from '@lab-shared/reports';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { TemplateLetterheadPage } from './template-letterhead-page';
import { TemplateLetterheadsPage } from './template-letterheads-page';
import { TemplateReportDesignPage } from '../report-designs/template-report-design-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const routes: Routes = [
  { path: 'catalogue/letterheads', component: TemplateLetterheadsPage },
  { path: 'catalogue/letterheads/:id', component: TemplateLetterheadPage },
  { path: 'catalogue/report-designs/:id', component: TemplateReportDesignPage },
];

function configure(): void {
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
      {
        provide: PermissionsService,
        useValue: { has: () => true, hasAny: () => true, hasAll: () => true },
      },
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
 * The platform's letterhead library: the list, the designer, and the design
 * page's pointer at one.
 *
 * Rendered rather than unit-tested, because the failures this class of screen
 * has — a `formControlName` naming a nested group, a designer whose FormArrays
 * were never seeded — compile, pass `ng build`, and leave a blank page.
 */
describe('letterheads', () => {
  it('renders the list', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/letterheads');
    expect(harness.routeNativeElement?.textContent).toContain('portal.catalogue.letterheads.add');
  });

  it('opens a new letterhead with the designer and a live preview', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/letterheads/new');
    await settle(harness);
    const host = harness.routeNativeElement as HTMLElement;
    expect(host.querySelector('lab-letterhead-designer')).not.toBeNull();
    expect(part(host, 'header')?.textContent).toContain('Sample Medical Laboratory');

    // The portal reads no lab profile, so it hands the designer a made-up one.
    // Without it the designer drops the `customField` element type entirely and
    // a platform letterhead could not place a QR code at all.
    const designer = harness.routeDebugElement!.query(By.directive(LetterheadDesigner))
      .componentInstance as { customFields(): readonly { key: string }[] | null };
    expect(designer.customFields()?.map((field) => field.key)).toEqual(['cr', 'qr']);
  });

  it('loads one, previews it, and saves it back with its rows', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/letterheads/l1');
    const http = TestBed.inject(HttpTestingController);
    const letterhead: Letterhead = letterheadPreset('bilingual');
    http.expectOne((req) => req.url.endsWith('/catalogue-templates/letterheads/l1')).flush({
      _id: 'l1',
      name: { ar: 'ترويسة ثنائية', en: 'Bilingual' },
      code: 'BILINGUAL',
      isActive: true,
      letterhead,
      status: 'active',
    });
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(part(host, 'header')?.textContent).toContain('معمل تجريبي للتحاليل الطبية');
    // This preset places the lab's logo, and the sample lab carries one — an
    // operator judging a header cannot judge a blank space where it goes. It is
    // inlined, so it survives into a print job and a PDF export too.
    const logo = part(host, 'header')?.querySelector('img');
    expect(logo?.getAttribute('src')).toBe(SAMPLE_LAB_LOGO);
    expect(SAMPLE_LAB_LOGO.startsWith('data:image/png;base64,')).toBe(true);

    const page = harness.routeDebugElement?.componentInstance as {
      form: { get(path: string): { setValue(value: unknown): void } };
      store: { save(): void; dirty(): boolean };
    };
    // What was loaded is the saved state: nothing to save yet.
    expect(page.store.dirty()).toBe(false);

    page.form.get('code').setValue('bilingual-2');
    page.store.save();

    const patch = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.endsWith('/catalogue-templates/letterheads/l1'),
    );
    const body = patch.request.body as { code: string; letterhead: Letterhead };
    expect(body.code).toBe('BILINGUAL-2');
    expect(body.letterhead.header.rows).toHaveLength(letterhead.header.rows.length);
  });
});

/**
 * A design points at a letterhead, and may override it. The rule is the
 * server's (`resolveDesignLetterhead`), and the preview has to apply the same
 * one — a preview that draws the design's own block while the laboratory would
 * be given the library's is worse than no preview.
 */
describe('a report design pointing at a library letterhead', () => {
  it('previews the library letterhead, not the block drawn on the design', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/report-designs/d2');
    const http = TestBed.inject(HttpTestingController);

    http.expectOne((req) => req.url.endsWith('/catalogue-templates/report-designs/d2')).flush({
      _id: 'd2',
      name: { ar: 'كلاسيك', en: 'Classic' },
      code: 'CLASSIC',
      isActive: true,
      letterheadId: 'l9',
      overrideLetterhead: false,
      // Its own block says one thing…
      letterhead: letterheadPreset('band'),
      body: {},
      page: {},
      print: {},
      status: 'active',
    });

    // …and the letterhead it points at says another. The second is what prints.
    http
      .expectOne((req) => req.url.endsWith('/catalogue-templates/letterheads/l9'))
      .flush({
        _id: 'l9',
        name: { ar: 'ترويسة ثنائية', en: 'Bilingual' },
        code: 'BILINGUAL',
        letterhead: letterheadPreset('bilingual'),
        status: 'active',
      });

    await settle(harness);
    const host = harness.routeNativeElement as HTMLElement;
    // The bilingual preset is the only one of the two that prints the Arabic name.
    expect(part(host, 'header')?.textContent).toContain('معمل تجريبي للتحاليل الطبية');
  });

  it('sends the pointer and the override switch on save', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/catalogue/report-designs/new');
    await settle(harness);

    const page = harness.routeDebugElement?.componentInstance as {
      form: { get(path: string): { setValue(value: unknown): void } };
      store: { save(): void };
    };
    page.form.get('name.ar').setValue('كلاسيك');
    page.form.get('name.en').setValue('Classic');
    page.form.get('code').setValue('classic');
    page.form.get('letterheadId').setValue('l9');
    await settle(harness);

    const http = TestBed.inject(HttpTestingController);
    // Picking one fetches it for the preview; that is not the save.
    http.expectOne((req) => req.url.endsWith('/catalogue-templates/letterheads/l9')).flush({
      _id: 'l9',
      name: { ar: 'ترويسة', en: 'Letterhead' },
      code: 'BILINGUAL',
      letterhead: letterheadPreset('bilingual'),
      status: 'active',
    });

    page.store.save();
    const post = http.expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('/catalogue-templates/report-designs'),
    );
    const body = post.request.body as { letterheadId: string; overrideLetterhead: boolean };
    expect(body.letterheadId).toBe('l9');
    expect(body.overrideLetterhead).toBe(false);
  });
});
