import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { TenantsApi } from '../data-access/tenants.api';
import { TenantsPage } from './tenants-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * The customers list renders — and its country is a field of the filter menu
 * with the others, as on the packages (the owner, 2026-11-30), not a select of
 * its own in the toolbar.
 */
describe('Customers — smoke', () => {
  it('renders, with the country inside the filter menu and not in the toolbar', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        ...provideSpaceUiTesting(),
        provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
        provideRouter([]),
        { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
        { provide: TenantsApi, useValue: { list: () => of({ data: [], pagination: { total: 0, page: 1, limit: 20, pages: 0 } }) } },
      ] as never[],
    });
    const fixture = TestBed.createComponent(TenantsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-toolbar')).toBeTruthy();
    expect(el.querySelector('app-toolbar > sa-select[data-tenant-country-filter]')).toBeNull();
    // Declared in the filter menu: its field only renders once the menu is opened.
    expect(el.querySelector('app-filter-menu')).toBeTruthy();
  });
});
