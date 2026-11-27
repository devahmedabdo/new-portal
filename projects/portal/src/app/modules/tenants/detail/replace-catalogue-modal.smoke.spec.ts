import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { ReplaceCatalogueModal } from './replace-catalogue-modal';

/**
 * Replacing a customer's catalogue: the preview first, naming what will go,
 * and nothing sent until the customer's code is typed.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const PREVIEW = {
  platform: 900,
  update: 640,
  revive: 3,
  add: 260,
  remove: [{ _id: 'a', code: 'MINE-1', name: 'Mine 1' }],
  deactivate: [{ _id: 'b', code: 'MINE-2', name: 'Mine 2', visits: 12 }],
};

async function render() {
  const closed: unknown[] = [];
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
      { provide: DIALOG_DATA, useValue: { tenantId: 't-1', code: 'royal', name: { ar: 'رويال', en: 'Royal' } } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: (value: unknown) => closed.push(value),
          closed: EMPTY,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(ReplaceCatalogueModal);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/tenants/t-1/catalogue/replace')).flush(PREVIEW);
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, http, closed, host: fixture.nativeElement as HTMLElement };
}

describe('replacing a customer’s catalogue with the platform’s', () => {
  it('previews what will change, naming the analyses of its own that go', async () => {
    const { host } = await render();
    expect(host.querySelector('[data-replace-update]')!.textContent).toContain('portal.tenants.replaceCatalogue.update');
    expect(host.querySelector('[data-replace-remove-list]')!.textContent).toContain('MINE-1');
    expect(host.querySelector('[data-replace-deactivate-list]')!.textContent).toContain('MINE-2');
  });

  it('sends nothing until the customer’s code is typed — then sends that code', async () => {
    const { fixture, host, http, closed } = await render();
    const confirm = () => host.querySelector<HTMLButtonElement>('[data-replace-confirm] button')!;
    expect(confirm().disabled).toBe(true);

    const form = fixture.componentInstance as unknown as { confirmCode: { setValue(v: string): void } };
    form.confirmCode.setValue('ROYAL ');
    fixture.detectChanges();
    expect(confirm().disabled).toBe(false);
    confirm().click();

    const request = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/tenants/t-1/catalogue/replace'));
    expect(request.request.body).toEqual({ code: 'ROYAL' });
    request.flush({
      backup: 'x',
      tests: { updated: 640, revived: 3, added: 260, deleted: 1, deactivated: 1 },
      parameters: { updated: 0, added: 0, deleted: 0 },
      links: { updated: 0, added: 0, hidden: 0, keptForReadings: 0 },
      priced: 260,
      deleted: [],
      deactivated: [],
    });
    expect(closed).toEqual([true]);
  });
});
