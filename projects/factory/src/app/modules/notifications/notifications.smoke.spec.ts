import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { NotificationBell } from '../../core/layout/components/notification-bell/notification-bell';
import { NotificationPreferencesPage } from './notification-preferences-page';
import { NotificationsPage } from './notifications-page';

const bundle = (lang: 'ar' | 'en'): any => (lang === 'ar' ? arBundle : enBundle);

/**
 * The notification screens render, and the vocabulary they need exists.
 *
 * ## Why the rendering half matters here more than usual
 *
 * The bell is on EVERY page. A component that throws on construction — a
 * missing template import, a signal read before it is set — takes the whole
 * shell down rather than one screen, and it does so on every route. `ng build`
 * has nothing to say about any of it.
 *
 * ## And the vocabulary half
 *
 * A notification's text is a translation KEY. A missing key renders as
 * `factory.notifications.tab.actionable` in the middle of a button — which on
 * a shop-floor screen somebody reads at speed is simply unreadable. Both
 * bundles are checked, because this product is Arabic-first and the Arabic one
 * is what the factory actually sees.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function providers() {
  return [
    provideZonelessChangeDetection(),
    ...provideSpaceUiTesting(),
    provideTransloco({
      config: {
        availableLangs: ['ar', 'en'],
        defaultLang: 'ar',
        reRenderOnLangChange: false,
      },
      loader: EchoLoader,
    }),
    provideHttpClient(),
    provideHttpClientTesting(),
    provideRouter([]),
  ] as any[];
}

function render(component: Type<unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers() });
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  return fixture;
}

describe('the notification screens render', () => {
  it('renders the bell', () => {
    /*
     * The bell calls `NotificationCenterService.start()` in `ngOnInit`, which
     * tries to open a websocket. With no token it returns before connecting —
     * and this asserts that path is safe, because a bell that threw when the
     * socket could not be opened would take down every page in the app.
     */
    expect(render(NotificationBell)).toBeTruthy();
  });

  it('renders the work inbox', () => {
    expect(render(NotificationsPage)).toBeTruthy();
  });

  it('renders the preferences screen', () => {
    // Renders its loading state with no data, which is the state it is in for
    // the first moment of every visit.
    expect(render(NotificationPreferencesPage)).toBeTruthy();
  });
});

describe('the notification vocabulary exists in both languages', () => {
  const REQUIRED = [
    'notifications.title',
    'notifications.acknowledge',
    'notifications.actionRequired',
    'notifications.actionableCount',
    'notifications.nothingToDo',
    'notifications.markAllRead',
    'notifications.noUnread',
    'notifications.empty',
    'notifications.emptyHint',
    'notifications.loadMore',
    'notifications.dismiss',
    'notifications.offline',
    'notifications.mute',
    'notifications.unmute',
    'notifications.preferences',
    'notifications.urgentAlwaysHint',
    'notifications.realtimeHint',
    'notifications.categoriesHint',
    'notifications.offlineHint',
    'notifications.repeatedHint',
    'notifications.fields.category',
    'notifications.fields.enabled',
    'notifications.fields.realtime',
  ];

  /**
   * Every enum member, because these are rendered as
   * `t('factory.notificationCategory.' + row.category)` — so one missing member
   * is a raw key in a badge, and enums are exactly what gets forgotten when the
   * server adds one.
   */
  const ENUMS: Record<string, string[]> = {
    notificationPriority: ['low', 'normal', 'high', 'urgent'],
    notificationStatus: ['unread', 'read', 'acknowledged', 'expired', 'cancelled'],
    notificationType: [
      'action_required',
      'approval_required',
      'information',
      'warning',
      'error',
      'success',
      'system',
    ],
    notificationCategory: [
      'production',
      'purchasing',
      'inventory',
      'quality',
      'sales',
      'accounting',
      'hr',
      'weighbridge',
      'maintenance',
      'devices',
      'system',
      'security',
    ],
    'notifications.tab': [
      'actionable',
      'unread',
      'approvals',
      'warnings',
      'system',
      'all',
    ],
  };

  const dig = (root: any, path: string) =>
    path.split('.').reduce((node, key) => node?.[key], root);

  for (const lang of ['ar', 'en'] as const) {
    it(`${lang} carries every key the screens ask for`, () => {
      const missing = REQUIRED.filter(
        (path) => typeof dig(bundle(lang).factory, path) !== 'string',
      );
      expect(missing).toEqual([]);
    });

    it(`${lang} names every priority, status, type, category and tab`, () => {
      const missing: string[] = [];

      for (const [group, keys] of Object.entries(ENUMS)) {
        for (const key of keys) {
          if (typeof dig(bundle(lang).factory, `${group}.${key}`) !== 'string') {
            missing.push(`${group}.${key}`);
          }
        }
      }

      expect(missing).toEqual([]);
    });
  }

  /**
   * The message keys the CATALOGUE raises, resolved THE WAY THE CLIENT DOES.
   *
   * ## Two namespaces share the name, and getting them the wrong way round is
   * ## invisible until a real notification arrives
   *
   * `notifications.*` at the ROOT holds the message keys the SERVER stores on a
   * row — `t(row.key)` resolves there, with no prefix, which is why the five
   * pre-engine keys live there. `factory.notifications.*` is a different thing
   * entirely: the screen's own chrome, the bell's title, the tab labels.
   *
   * The first version of this spec dug from `bundle(lang).factory`, so it
   * asserted the keys where they had been PUT rather than where they are LOOKED
   * UP. Everything compiled, all four hundred tests passed, and the bell logged
   * "Missing translation for 'notifications.deviceOffline.message'" the first
   * time a device actually went offline.
   *
   * So this digs from the bundle ROOT, exactly as transloco does — and the
   * negative control below proves the distinction is real rather than assumed.
   */
  const CATALOGUE_KEYS = [
    'productionOrderCreated',
    'productionOrderCompleted',
    'purchaseOrderApproval',
    'purchaseReceiving',
    'stockLow',
    'stockOut',
    'qualityTestRequired',
    'qualityFailed',
    'qualityPassed',
    'weighingRequired',
    'weighingCompleted',
    'weighingException',
    'machineDown',
    'maintenanceDue',
    'deviceOffline',
    'leaveApproval',
    'attendanceException',
    'invoiceApproval',
    'paymentDue',
    'systemError',
  ];

  /** Every `actionKey` the catalogue names, resolved the same way. */
  const ACTION_KEYS = [
    'openOrder',
    'review',
    'receive',
    'openStock',
    'inspect',
    'openWeighbridge',
    'openDowntime',
    'openWorkOrder',
    'openDevice',
    'openPayments',
  ];

  for (const lang of ['ar', 'en'] as const) {
    it(`${lang} translates every catalogue event where the CLIENT looks`, () => {
      const root = bundle(lang);
      const missing: string[] = [];

      for (const key of CATALOGUE_KEYS) {
        for (const part of ['title', 'message']) {
          // From the ROOT, with no `factory.` prefix — the server stores
          // `notifications.deviceOffline.message` and that is the whole key.
          if (typeof dig(root, `notifications.${key}.${part}`) !== 'string') {
            missing.push(`notifications.${key}.${part}`);
          }
        }
      }

      for (const key of ACTION_KEYS) {
        if (typeof dig(root, `notifications.action.${key}`) !== 'string') {
          missing.push(`notifications.action.${key}`);
        }
      }

      expect(missing).toEqual([]);
    });

    it(`${lang} keeps the screen's chrome in its own namespace`, () => {
      /*
       * The negative control, and it is the half that was missing.
       *
       * These two blocks are different things that happen to share a name, and
       * a spec that only checked one would pass with everything piled into
       * either. Asserting that the chrome is under `factory` AND that an event
       * is not is what makes the distinction testable rather than assumed.
       */
      const root = bundle(lang);

      expect(typeof dig(root, 'factory.notifications.markAllRead')).toBe('string');
      expect(typeof dig(root, 'factory.notifications.tab.actionable')).toBe('string');

      // An event key must NOT be under `factory` — if it is, it is unreachable.
      expect(dig(root, 'factory.notifications.deviceOffline')).toBeUndefined();
      expect(dig(root, 'factory.notifications.action')).toBeUndefined();
    });
  }
});
