import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DesktopService } from '../../../desktop/desktop';
import { ExportsService } from '../../../exports/exports.service';
import { NotificationsService } from './notifications.service';
import { Notifications } from './notifications';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * The bell renders. It was the CLI's stub with no providers, so it failed on
 * the translations the bell's services need before it tested anything.
 */
describe('Notifications', () => {
  it('should create', () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        ...provideSpaceUiTesting(),
        provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
        provideRouter([]),
        { provide: DesktopService, useValue: { bridge: null, present: false } },
        {
          provide: NotificationsService,
          useValue: {
            refresh: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn(), selectTab: vi.fn(), loadMore: vi.fn(),
            unreadCount: () => 0, items: () => [], loading: () => false, loadingMore: () => false,
            hasMore: () => false, tab: () => 'unread',
          },
        },
        { provide: ExportsService, useValue: { saveFile: vi.fn() } },
      ] as never[],
    });
    const fixture = TestBed.createComponent(Notifications);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
  });
});
