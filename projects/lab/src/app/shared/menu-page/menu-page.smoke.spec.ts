import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { SidebarConfigService } from '../../core/layout/dashboard/components/sidebar/services/sidebar-config.service';
import { menuRoute } from '../../core/navigation/menu-crumbs';
import { MENUS } from '../../core/navigation/menus';
import { PERM } from '../../core/permissions/perm-keys';
import { ApiService } from '../../core/services/api.service';
import { FeaturesService, InitResponse } from '../../core/system/features.service';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * A menu page draws its menu's screens as cards, by the sidebar's rules — a
 * card for what the role may open, and nothing else.
 */
async function open(path: string, granted: Record<string, boolean>, init?: Partial<InitResponse>) {
  const permissions: WritableSignal<Record<string, boolean>> = signal(granted);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'en', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([menuRoute(MENUS.accounting), menuRoute(MENUS.catalogue), menuRoute(MENUS.settings)]),
      // No `init`: `/init` has not answered, so nothing gated by deployment shows yet.
      { provide: ApiService, useValue: { get: () => (init ? of(init as InitResponse) : new Subject<InitResponse>().asObservable()) } },
      { provide: ViewportService, useValue: { isMobile: signal(false) } },
      { provide: SidebarConfigService, useValue: { isLoaded: signal(true), config: signal(null) } },
      { provide: PermissionsService, useValue: { has: (key: string) => !!permissions()[key] } },
    ] as never[],
  });
  // What `SystemInitService` does once per session.
  if (init) TestBed.inject(FeaturesService).load();
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(path);
  harness.detectChanges();
  const root = harness.routeNativeElement as HTMLElement;
  // Read from the page on screen NOW: each menu is a route of its own, and a new page is built for it.
  const links = () => [...(harness.routeNativeElement as HTMLElement).querySelectorAll('[data-menu-link]')].map((card) => card.getAttribute('data-menu-link'));
  return { harness, root, links, permissions };
}

describe('a menu page', () => {
  it('shows the screens the role may open, under their headings', async () => {
    const { root, links } = await open('/catalogue', { [PERM.testDefinitionsView]: true, [PERM.labParametersView]: true, [PERM.priceListsView]: true });
    // The microbiology lists are part of the test catalogue, under its permission.
    expect(links()).toEqual(['/test-definitions', '/lab-parameters', '/microbiology', '/price-lists']);
    expect([...root.querySelectorAll('[data-menu-section]')].map((s) => s.getAttribute('data-menu-section'))).toEqual(['tests', 'prices']);
  });

  it('keeps out what the role may not open, and what only the desktop app or an offline lab has', async () => {
    const { links } = await open('/settings', { [PERM.usersView]: true, [PERM.labProfileView]: true });
    // The licence is an offline lab's, This PC the desktop app's.
    expect(links()).toEqual(['/lab-profile', '/visit-settings', '/lab-site', '/users']); // the website: the profile's permission
  });

  // Cloud only: an offline server offers no link and prints no QR, so it offers no screen for them either.
  it('offers patients’ results online in the cloud, never on a laboratory’s own server', async () => {
    const cloud = await open('/settings', { [PERM.labProfileView]: true }, { deployment: 'cloud' });
    expect(cloud.links()).toContain('/online-results');
    const offline = await open('/settings', { [PERM.labProfileView]: true }, { deployment: 'offline' });
    expect(offline.links()).not.toContain('/online-results');
  });

  it('says so when nothing on it is open to the role', async () => {
    const { root, links } = await open('/accounting', {});
    expect(links()).toEqual([]);
    expect(root.querySelector('[data-menu-none]')).toBeTruthy();
  });

  it('serves every menu from one component, by its route', async () => {
    const { harness, links } = await open('/accounting', { [PERM.invoicesView]: true, [PERM.testDefinitionsView]: true });
    expect(links()).toEqual(['/invoices']);
    await harness.navigateByUrl('/catalogue');
    harness.detectChanges();
    expect(links()).toEqual(['/test-definitions', '/microbiology']);
  });
});
