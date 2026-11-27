import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { ThemeService } from '@space/core-bootstrap';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { AuthService } from '../../../auth/auth.service';
import { UserActions } from './user-actions';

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
      {
        provide: AuthService,
        useValue: {
          user: signal({ username: 'mona', name: { ar: 'منى عادل', en: 'Mona Adel' } }),
          tenantInfo: signal({ code: 'almehwar', name: { ar: 'معمل المحور', en: 'Almehwar Lab' } }),
          refresh: () => of({}),
          logout: () => undefined,
          logoutAll: () => undefined,
          forceLogout: () => undefined,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(UserActions);
  fixture.detectChanges();
  return fixture;
}

/** The header's user menu, in the factory app's layout. */
describe('the user menu', () => {
  it('opens on the user initial, not a stock photo of somebody else', () => {
    const host = render().nativeElement as HTMLElement;
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('[data-avatar]')?.textContent?.trim()).toMatch(/^[مM]$/);
  });

  // A first open on a PC in dark mode: the theme is `system`, the page dark — and the switch used to
  // read the mode alone, so it showed off, and the first tap set "dark" and changed nothing.
  it('the dark switch agrees with the screen when the theme follows the system', () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({ matches: query.includes('dark'), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
    try {
      const fixture = render();
      const theme = TestBed.inject(ThemeService);
      theme.initialize({ mode: 'system' });
      const menu = fixture.componentInstance as unknown as { isDark(): boolean; toggleTheme(): void };
      expect(menu.isDark()).toBe(true);
      menu.toggleTheme();
      expect(theme.mode()).toBe('light');
      expect(menu.isDark()).toBe(false);
    } finally {
      globalThis.matchMedia = original;
    }
  });
});
