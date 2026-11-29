import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../../../public/i18n/ar.json';
import enBundle from '../../../../../../public/i18n/en.json';
import { whatsappFailureKey } from '../../../../modules/whatsapp/data-access/whatsapp.models';
import { DesktopService } from '../../../desktop/desktop';
import { ExportsService } from '../../../exports/exports.service';
import { AppNotification, NotificationsService } from './notifications.service';
import { Notifications } from './notifications';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * Something that went wrong reaches the laboratory in RED — a WhatsApp message
 * WhatsApp refused, an export that failed (the owner, 2026-11-28).
 */
const failed: AppNotification = {
  _id: 'n1',
  userId: 'u1',
  key: 'notification.whatsapp.failed',
  params: { phone: '01064755441', whatAr: 'كود دخول مريض', whatEn: 'a patient’s sign-in code', whyAr: '…', whyEn: '…' },
  data: { kind: 'whatsapp-failed', logId: 'l1', code: '463' },
  is_read: false,
  read_at: null,
  createdAt: '2026-11-28T00:00:00.000Z',
  type: 'ERROR',
};
const ready: AppNotification = { ...failed, _id: 'n2', key: 'notification.export.ready', data: { jobId: 'j1' }, type: 'SUCCESS' };

function render(items: AppNotification[]) {
  TestBed.resetTestingModule();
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
          unreadCount: () => items.length, items: () => items, loading: () => false, loadingMore: () => false,
          hasMore: () => false,
          // A signal: opening the bell turns it to 'unread' when something is unread (this stays on 'all').
          tab: Object.assign(() => 'all', { set: vi.fn() }),
        },
      },
      { provide: ExportsService, useValue: { saveFile: vi.fn() } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(Notifications);
  fixture.detectChanges();
  (fixture.componentInstance as unknown as { toggle(): void }).toggle();
  fixture.detectChanges();
  return fixture;
}

describe('a notification that something went wrong', () => {
  it('is drawn in red; the others are not', async () => {
    const fixture = render([failed, ready]);
    await fixture.whenStable();
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-notifications-panel] button.border-b'));
    const red = rows.filter((row) => row.hasAttribute('data-notification-error'));
    expect(red).toHaveLength(1);
    expect(red[0].className).toContain('border-s-error-500');
    expect(red[0].querySelector('sa-icon')?.className).toContain('text-error-600');
  });

  it('opens the send log for a refused message with no visit behind it', async () => {
    const fixture = render([failed]);
    await fixture.whenStable();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    (fixture.componentInstance as unknown as { activate(item: AppNotification): void }).activate(failed);
    expect(navigate).toHaveBeenCalledWith(['/whatsapp/messages']);
  });

  it('is worded in both languages, the bell taking its own half', () => {
    for (const [bundle, half] of [[arBundle, 'whatAr'], [enBundle, 'whatEn']] as const) {
      const text = (bundle as any).notification.whatsapp.failed as string;
      expect(text).toContain(`{{${half}}}`);
      expect(text).toContain('{{phone}}');
      expect((bundle as any).notification.export.failed).toContain('{{filename}}');
    }
  });
});

describe('whatsappFailureKey — WhatsApp’s refusal code in words', () => {
  it('words the first-message refusal, any other code, and none', () => {
    expect(whatsappFailureKey('whatsapp:463')).toEqual({ key: 'lis.whatsapp.failure.firstMessage', params: {} });
    expect(whatsappFailureKey('whatsapp:479')).toEqual({ key: 'lis.whatsapp.failure.code', params: { code: '479' } });
    expect(whatsappFailureKey('whatsapp:unknown')).toEqual({ key: 'lis.whatsapp.failure.unknown', params: {} });
  });

  it('leaves the gateway’s own words to be shown as they are', () => {
    expect(whatsappFailureKey('Session is not connected')).toBeNull();
    expect(whatsappFailureKey(null)).toBeNull();
  });

  it('has every wording in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as any[]) {
      expect(bundle.lis.whatsapp.failure.firstMessage).toBeTruthy();
      expect(bundle.lis.whatsapp.failure.unknown).toBeTruthy();
      expect(bundle.lis.whatsapp.failure.code).toContain('{{code}}');
    }
  });
});
