import { DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { CatalogueImportModal } from './catalogue-import-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render() {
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
      provideRouter([]),
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: () => undefined,
          closed: EMPTY,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(CatalogueImportModal);
  fixture.detectChanges();
  return fixture;
}

/**
 * The laboratory's import screen renders in each of its three states — before
 * the catalogue arrives, with it, and after an import — because each branch of
 * its template is a separate place a mistyped binding can throw.
 */
describe('the catalogue import screen renders', () => {
  it('renders before the catalogue arrives', () => {
    expect(render()).toBeTruthy();
  });

  it('renders the catalogue, then the result of an import', async () => {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);

    for (const request of http.match((req) => req.url.includes('catalogue/available'))) {
      request.flush({
        categories: [
          { _id: 'c1', code: 'HAEM', name: 'Haematology', tests: 12, imported: 4 },
        ],
        tests: [],
        totals: { tests: 12, imported: 4 },
      });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('lis.catalogueImport.all');

    // Run it, and answer with a result that carries links and drift — the two
    // blocks that only appear when the server reports them.
    (fixture.componentInstance as unknown as { runImport(): void }).runImport();
    for (const request of http.match((req) => req.url.includes('catalogue/import'))) {
      expect(request.request.body).toEqual({ all: true, addToPriceList: true });
      request.flush({
        profiles: { created: 1, skipped: 0 },
        categories: { created: 1, skipped: 0 },
        tests: { created: 8, skipped: 4 },
        parameters: { created: 7, skipped: 1 },
        links: { created: 8, skipped: 0 },
        priced: 8,
        outdated: 2,
        deprecated: 0,
      });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.textContent).toContain('lis.catalogueImport.counts.links');
    expect(host.textContent).toContain('lis.catalogueImport.driftHint');
    // Out of date is not a dead end: it leads to where the corrections are taken.
    expect(host.querySelector('[data-review-updates]')).toBeTruthy();
    expect(host.textContent).not.toContain('[object Object]');
  });

  it('asks for the platform’s version only when switched on, and says what it rewrote', async () => {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('catalogue/available'))) {
      request.flush({ categories: [], tests: [], totals: { tests: 12, imported: 12 } });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-take-platform]')).toBeTruthy();
    const modal = fixture.componentInstance as unknown as { takePlatform: { set(on: boolean): void }; runImport(): void };
    modal.takePlatform.set(true);
    fixture.detectChanges();
    // The “additive, never replaced” line would contradict the switch.
    expect(host.textContent).not.toContain('lis.catalogueImport.hint');

    modal.runImport();
    for (const request of http.match((req) => req.url.includes('catalogue/import'))) {
      expect(request.request.body).toEqual({ all: true, addToPriceList: true, takePlatform: true });
      request.flush({
        profiles: { created: 0, skipped: 1 },
        categories: { created: 0, skipped: 1 },
        tests: { created: 0, skipped: 12 },
        parameters: { created: 0, skipped: 20 },
        priced: 0,
        platform: { tests: 12, parameters: 20, links: { updated: 20, added: 0, hidden: 0, keptForReadings: 0 }, backup: 'b1' },
      });
    }
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[data-platform-taken]')?.textContent).toContain('lis.catalogueImport.platformDone');
  });
});
