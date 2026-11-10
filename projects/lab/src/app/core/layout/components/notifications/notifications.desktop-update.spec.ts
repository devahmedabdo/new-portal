import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../../../public/i18n/ar.json';
import enBundle from '../../../../../../public/i18n/en.json';
import { DESKTOP_DOWNLOAD_URL, DesktopService, SpaceDesktop } from '../../../desktop/desktop';
import { ExportsService } from '../../../exports/exports.service';
import { AppNotification, NotificationsService } from './notifications.service';
import { Notifications } from './notifications';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** The row the platform writes when an operator announces a release (admin `desktop-releases`). */
const ROW: AppNotification = {
  _id: 'n1',
  userId: 'u1',
  key: 'lis.notifications.desktopUpdate',
  params: { version: '1.0.2' },
  data: { kind: 'desktop-update', version: '1.0.2', url: 'https://portal.spacea.dev/api/desktop/download/Space-Lab-Setup-1.0.2.exe' },
  is_read: false,
  read_at: null,
  createdAt: '2026-11-10T10:00:00Z',
};

const updatingShell = {
  updateStatus: () => Promise.resolve(null),
  checkUpdate: () => Promise.resolve(null),
  downloadUpdate: () => Promise.resolve(null),
  installUpdate: () => Promise.resolve({ ok: true }),
  onUpdate: () => () => undefined,
} as unknown as SpaceDesktop;

function render(bridge: SpaceDesktop | null) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: DesktopService, useValue: { bridge, present: !!bridge } },
      { provide: NotificationsService, useValue: { markRead: vi.fn(), unreadCount: () => 0, items: () => [], loading: () => false, hasMore: () => false, tab: () => 'unread' } },
      { provide: ExportsService, useValue: { saveFile: vi.fn() } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(Notifications);
  fixture.detectChanges();
  const activate = (row: AppNotification) => (fixture.componentInstance as unknown as { activate(n: AppNotification): void }).activate(row);
  return { fixture, activate, router: TestBed.inject(Router) };
}

afterEach(() => vi.restoreAllMocks());

describe('the bell — a new version of the desktop app', () => {
  it('in a desktop app that updates itself: opens This PC → Updates', () => {
    const { activate, router } = render(updatingShell);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    activate(ROW);
    expect(navigate).toHaveBeenCalledWith(['/this-pc'], { queryParams: { tab_url: 'updates' } });
    expect(open).not.toHaveBeenCalled();
  });

  it('in a browser, or a desktop app from before updates: the installer itself', () => {
    for (const bridge of [null, { version: 1 } as SpaceDesktop]) {
      const { activate } = render(bridge);
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      activate(ROW);
      expect(open).toHaveBeenCalledWith(ROW.data!['url'], '_blank', 'noopener');
      open.mockRestore();
    }
  });

  it('never opens an address that is not https — the permanent link instead', () => {
    const { activate } = render(null);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    activate({ ...ROW, data: { ...ROW.data, url: 'javascript:alert(1)' } });
    expect(open).toHaveBeenCalledWith(DESKTOP_DOWNLOAD_URL, '_blank', 'noopener');
  });

  it('its words exist in both bundles, with the version in them', () => {
    for (const bundle of [arBundle, enBundle] as unknown as { lis: { notifications: Record<string, string> } }[]) {
      expect(bundle.lis.notifications['desktopUpdate']).toContain('{{version}}');
    }
  });
});
