import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { provideModal } from '@space/ui-modal';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { PERM } from '../../core/permissions/perm-keys';
import { MicrobiologyPage } from './microbiology-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const LISTS = {
  organisms: [{ code: 'ECOLI', name: 'Escherichia coli', group: 'gram_negative', panel: 'GN-URINE' }],
  antibiotics: [
    { code: 'NIT', name: 'Nitrofurantoin', family: 'Nitrofurans' },
    { code: 'CIP', name: 'Ciprofloxacin' },
  ],
  panels: [{ code: 'GN-URINE', name: 'Gram-negative — urine', antibiotics: ['NIT', 'CIP'] }],
};

async function render(isDefault: boolean, canEdit = true) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      ...provideModal(),
      { provide: PermissionsService, useValue: { has: (key: string) => canEdit || key !== PERM.testDefinitionsUpdate } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(MicrobiologyPage);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/microbiology')).flush({ ...LISTS, isDefault });
  await fixture.whenStable();
  fixture.detectChanges();
  type Page = { patch(list: string, index: number, change: object): void; save(): void; dirty(): boolean };
  return { fixture, http, host: fixture.nativeElement as HTMLElement, page: fixture.componentInstance as unknown as Page };
}

describe('the microbiology lists page', () => {
  it('shows the three lists in tabs, and says while they are still the standard ones', async () => {
    const { host } = await render(true);
    expect(host.querySelector('[data-micro-default]')).not.toBeNull();
    expect(host.querySelectorAll('[data-micro-organisms] [data-micro-row]')).toHaveLength(1);
    expect(host.textContent).toContain('lis.microbiology.organisms');
    expect(host.textContent).toContain('lis.microbiology.panels');
  });

  it('the standard lists can be saved as they are — saving makes them the lab’s', async () => {
    const { page, http } = await render(true);
    expect(page.dirty()).toBe(true);
    page.save();
    const put = http.expectOne((req) => req.method === 'PUT' && req.url.endsWith('/microbiology'));
    expect(put.request.body).toEqual(LISTS);
  });

  it('a lab’s own lists save only once changed, and whole', async () => {
    const { page, http, fixture, host } = await render(false);
    expect(host.querySelector('[data-micro-default]')).toBeNull();
    expect(page.dirty()).toBe(false);

    page.patch('antibiotics', 1, { family: 'Fluoroquinolones' });
    expect(page.dirty()).toBe(true);
    page.save();
    const put = http.expectOne((req) => req.method === 'PUT');
    expect(put.request.body.antibiotics[1]).toEqual({ code: 'CIP', name: 'Ciprofloxacin', family: 'Fluoroquinolones' });
    expect(put.request.body.organisms).toEqual(LISTS.organisms);

    // Refused: which row, in the list's own numbering.
    put.flush(
      { message: 'Validation failed', errors: { 'panels.0.antibiotics.1': ['not found'] } },
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    await fixture.whenStable();
    fixture.detectChanges();
    const error = host.querySelector('[data-micro-error]');
    expect(error).not.toBeNull();
  });

  it('a role that may not change the catalogue reads them, with nothing to save', async () => {
    const { host } = await render(false, false);
    expect(host.querySelector('[data-micro-save]')).toBeNull();
    expect(host.querySelector('[data-micro-add-organism]')).toBeNull();
    expect(host.querySelectorAll('[data-micro-row]').length).toBeGreaterThan(0);
  });
});
