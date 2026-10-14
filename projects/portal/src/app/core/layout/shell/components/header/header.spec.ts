import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AuthService } from '../../../../auth/auth.service';
import { SidebarService } from '../sidebar/sidebar.service';
import { Header } from './header';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(mobile: boolean) {
  const sidebar = { pinned: signal(false), pin: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      { provide: ViewportService, useValue: { isMobile: signal(mobile) } },
      { provide: SidebarService, useValue: sidebar },
      { provide: AuthService, useValue: { user: signal({ username: 'omar', name: { ar: 'عمر', en: 'Omar' } }) } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(Header);
  fixture.detectChanges();
  return { host: fixture.nativeElement as HTMLElement, sidebar };
}

/** The portal's top bar, laid out as the dashboard's. */
describe('the portal header', () => {
  it('carries one operator menu and nothing else on a desktop', () => {
    const { host } = render(false);
    // It once rendered the menu twice, beside separate theme and language buttons.
    expect(host.querySelectorAll('app-user-menu').length).toBe(1);
    expect(host.querySelector('app-theme')).toBeNull();
    expect(host.querySelector('app-lang')).toBeNull();
    expect(host.querySelector('[data-open-menu]')).toBeNull();
    expect(host.querySelector('[data-brand-mark]')).toBeNull();
  });

  it('adds the menu button and the platform mark on a phone, and keeps the operator menu', () => {
    const { host, sidebar } = render(true);
    expect(host.querySelectorAll('app-user-menu').length).toBe(1);
    expect(host.querySelector('[data-brand-mark]')).not.toBeNull();

    (host.querySelector('[data-open-menu] button') as HTMLElement).click();
    expect(sidebar.pin).toHaveBeenCalledWith(true);
  });
});
