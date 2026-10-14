import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AuthService } from '../../../auth/auth.service';
import { UserMenu } from './user-menu';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render() {
  // The menu opens in a CDK overlay, which outlives a reset testing module.
  document.querySelectorAll('.cdk-overlay-container').forEach((container) => container.remove());

  const auth = {
    user: signal({ username: 'omar', name: { ar: 'عمر عادل', en: 'Omar Adel' } }),
    refresh: vi.fn(() => of({})),
    logout: vi.fn(),
    logoutAll: vi.fn(),
    forceLogout: vi.fn(),
  };
  const theme = { mode: signal<'light' | 'dark'>('light'), set: vi.fn() };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      { provide: AuthService, useValue: auth },
      { provide: ThemeService, useValue: theme },
    ] as never[],
  });
  const fixture = TestBed.createComponent(UserMenu);
  fixture.detectChanges();
  return { fixture, auth, theme, host: fixture.nativeElement as HTMLElement };
}

async function open(fixture: ReturnType<typeof render>['fixture']): Promise<HTMLElement> {
  (fixture.nativeElement.querySelector('[popup-trigger]') as HTMLElement).click();
  await fixture.whenStable();
  fixture.detectChanges();
  return document.querySelector('.cdk-overlay-container') as HTMLElement;
}

const row = (overlay: HTMLElement, key: string) =>
  [...overlay.querySelectorAll('menu-item')].find((item) => item.textContent?.includes(key));

/**
 * The operator menu, in the dashboard's layout. Rendered and opened: its trigger
 * once used a slot the popup never projects, so it compiled and showed nothing.
 */
describe('the operator menu', () => {
  it('shows its trigger — the operator’s initial — so the menu can be opened at all', () => {
    const { host } = render();
    expect(host.querySelector('[popup-trigger] [data-avatar]')?.textContent?.trim()).toMatch(/^[عO]$/);
    expect(host.querySelector('img')).toBeNull();
  });

  it('opens on the operator, then appearance, password, session and sign-out, in that order', async () => {
    const { fixture } = render();
    const overlay = await open(fixture);
    const text = overlay.textContent ?? '';

    expect(text).toContain('omar');
    const keys = ['app.darkMode', 'app.language', 'auth.changePassword', 'auth.refreshSession', 'auth.logout', 'auth.logoutAll'];
    const at = keys.map((key) => text.indexOf(key));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('switches dark mode from its row, and signs out from its own', async () => {
    const { fixture, theme, auth } = render();
    const overlay = await open(fixture);

    (row(overlay, 'app.darkMode')!.querySelector('div') as HTMLElement).click();
    expect(theme.set).toHaveBeenCalledWith('dark');

    (row(overlay, 'auth.logoutAll')!.querySelector('div') as HTMLElement).click();
    expect(auth.logoutAll).toHaveBeenCalled();
    expect(auth.logout).not.toHaveBeenCalled();
  });
});
