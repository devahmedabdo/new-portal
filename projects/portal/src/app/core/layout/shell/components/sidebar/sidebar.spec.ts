import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { PERM } from '../../../../permissions/perm-keys';
import { Sidebar } from './sidebar';
import { SidebarService } from './sidebar.service';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** Renders the rail with everything visible, pinned or collapsed. */
function render(pinned: boolean, has: (code: string) => boolean = () => true) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideRouter([]),
      { provide: ViewportService, useValue: { isMobile: signal(false) } },
      { provide: PermissionsService, useValue: { has, hasAny: () => true, hasAll: () => true } },
    ] as never[],
  });
  const service = TestBed.inject(SidebarService);
  service.pinned.set(pinned);
  const fixture = TestBed.createComponent(Sidebar);
  fixture.detectChanges();
  return { fixture, host: fixture.nativeElement as HTMLElement, service };
}

/**
 * The portal's navigation.
 *
 * Rendered rather than asserted over the config alone, because the rail draws a
 * parent TWICE — inline when pinned, in a popup beside the rail when collapsed
 * — and a mistake in either branch leaves a group that cannot be opened. The
 * config itself is data, and the grouping it encodes is what these check.
 */
describe('the portal sidebar', () => {
  it('groups the customer screens under one entry', () => {
    const { host } = render(true);
    const parent = Array.from(host.querySelectorAll('a')).find((link) =>
      link.textContent?.includes('العملاء'),
    );
    expect(parent).toBeTruthy();

    // The three sit inside its submenu, not beside it in the rail.
    const submenu = parent!.nextElementSibling as HTMLElement;
    const children = Array.from(submenu.querySelectorAll('a')).map((link) =>
      link.textContent?.trim(),
    );
    expect(children).toEqual(['كل العملاء', 'الباقات', 'فواتير الاشتراكات']);
  });

  it('keeps the whole laboratory catalogue in the library, letterheads included', () => {
    const { host } = render(true);
    // Exactly «المعامل»: «مواقع المعامل» (Lab websites) is an entry of its own above it.
    const parent = Array.from(host.querySelectorAll('a')).find((link) => link.textContent?.trim() === 'المعامل');
    const children = Array.from(
      (parent!.nextElementSibling as HTMLElement).querySelectorAll('a'),
    ).map((link) => link.textContent?.trim());
    expect(children).toContain('الترويسات');
    expect(children).toContain('تصميمات التقارير');
    expect(children).toContain('المؤشرات');
  });

  it('opens one parent at a time', () => {
    const { fixture, service } = render(true);
    const items = service.sections().flatMap((section) => section.items);
    const library = service.sections().find((section) => section.id === 'sidebar.sections.library')!.items[0];
    const customers = items[1];

    service.toggle(customers);
    expect(service.opened()).toBe(customers.id);
    service.toggle(library);
    expect(service.opened()).toBe(library.id);
    // Clicking the open one closes it.
    service.toggle(library);
    expect(service.opened()).toBe('');
    fixture.detectChanges();
  });

  it('drops a parent whose every child is hidden, and the section with it', () => {
    // An operator who may see customers but nothing of the catalogue.
    const { host } = render(true, (code) => code !== PERM.catalogueView);
    expect(host.textContent).toContain('العملاء');
    expect(host.textContent).not.toContain('الترويسات');
    expect(host.textContent).not.toContain('المكتبة');
  });

  it('keeps the sales work together: prospects, their WhatsApp, their analysis, the demo requests and the suggestions', () => {
    const { service } = render(true);
    const sales = service.sections().find((section) => section.id === 'sidebar.sections.sales');
    expect(sales?.items.map((item) => item.link)).toEqual(['/prospects', '/whatsapp', '/whatsapp/settings', '/prospects/analysis', '/leads', '/suggestions']);
    expect(sales?.items[0].countKey).toBe('dueProspects');
    expect(sales?.items[1].countKey).toBe('unreadWhatsapp');
  });

  it('draws each entry as a popup when the rail is collapsed', () => {
    // No room for a tree at 61px, so every entry is a popup trigger and the
    // children open beside the rail. They live in an overlay, so they are in no
    // DOM until one is opened — what is checked here is that the collapsed
    // branch rendered at all, and that the inline tree did not.
    const { host } = render(false);
    expect(host.querySelectorAll('sa-popup').length).toBeGreaterThan(0);
    expect(host.querySelector('[style*="grid-template-rows"]')).toBeNull();
  });
});
