import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StorageService } from '@space/core-storage';
import { ToastOption, ToastService } from '@space/ui';
import { TranslocoService } from '@jsverse/transloco';
import { beforeEach, describe, expect, it } from 'vitest';

import { NotificationRow } from '../models/erp.models';
import { NotificationAlertService } from './notification-alert.service';

/**
 * The toast half of the announcement.
 *
 * The chime is not asserted here: there is no `AudioContext` in the test
 * environment, so `audio()` returns null and `chime()` is a no-op — which is
 * itself the behaviour that matters on a machine with no sound device, and is
 * covered by these tests passing at all rather than throwing.
 */

function row(extra: Partial<NotificationRow> = {}): NotificationRow {
  return {
    _id: 'n1',
    key: 'notifications.stockLow.message',
    style: { icon: 'package', color: 'warning' },
    isRead: false,
    ...extra,
  } as NotificationRow;
}

function setup(stored: boolean | null = null) {
  const shown: ToastOption[] = [];
  const store = new Map<string, unknown>();
  if (stored !== null) store.set('factory-notification-mute', stored);

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: ToastService, useValue: { show: (o: ToastOption) => shown.push(o) } },
      {
        provide: StorageService,
        useValue: {
          get: (key: string, fallback: unknown) =>
            store.has(key) ? store.get(key) : fallback,
          set: (key: string, value: unknown) => store.set(key, value),
        },
      },
      {
        // The row stores KEYS; the toast must show the reader's language.
        provide: TranslocoService,
        useValue: {
          translate: (key: string, params: Record<string, unknown>) =>
            `${key}|${JSON.stringify(params)}`,
        },
      },
    ],
  });

  return { service: TestBed.inject(NotificationAlertService), shown, store };
}

describe('a notification announces itself as a toast', () => {
  it('translates the key rather than showing it', () => {
    const { service, shown } = setup();

    service.announce(row({ params: { itemName: 'PP granulate' } }));

    expect(shown[0].message).toBe(
      'notifications.stockLow.message|{"itemName":"PP granulate"}',
    );
  });

  it('carries the title as the toast header when the event has one', () => {
    const { service, shown } = setup();

    service.announce(row({ titleKey: 'notifications.stockLow.title' }));

    expect(shown[0].header).toBe('notifications.stockLow.title|{}');
  });

  /** The row's own style drives it, so a new event kind needs no change here. */
  it('takes its colour and icon from the row', () => {
    const { service, shown } = setup();

    service.announce(row({ style: { icon: 'flask', color: 'error' } }));

    expect(shown[0].type).toBe('error');
    expect(shown[0].icon).toBe('flask');
  });

  /** `secondary` and `neutral` have no toast of their own. */
  it('falls back to info for a colour the toast has no kind for', () => {
    const { service, shown } = setup();

    service.announce(row({ style: { icon: 'bell', color: 'neutral' } }));

    expect(shown[0].type).toBe('info');
  });

  /** An urgent one waits longer — somebody may be walking back to read it. */
  it('leaves an urgent toast up for longer', () => {
    const { service, shown } = setup();

    service.announce(row({ priority: 'urgent' }));
    service.announce(row({ priority: 'normal' }));

    expect(shown[0].duration!).toBeGreaterThan(shown[1].duration!);
  });

  /**
   * Muting silences the CHIME, never the toast.
   *
   * Somebody who turned the sound off asked for quiet, not for the bell to stop
   * telling them things.
   */
  it('still shows the toast when muted', () => {
    const { service, shown } = setup(true);

    expect(service.muted()).toBe(true);
    service.announce(row());

    expect(shown.length).toBe(1);
  });
});

describe('the chime can be silenced per machine', () => {
  let harness: ReturnType<typeof setup>;

  beforeEach(() => (harness = setup()));

  it('starts unmuted', () => {
    expect(harness.service.muted()).toBe(false);
  });

  it('persists the choice so a reload keeps it', () => {
    harness.service.toggleMute();

    expect(harness.service.muted()).toBe(true);
    expect(harness.store.get('factory-notification-mute')).toBe(true);
  });

  it('reads the stored choice on construction', () => {
    expect(setup(true).service.muted()).toBe(true);
  });
});
