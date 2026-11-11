import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { ApiService } from '../../../services/api.service';
import { AppNotification, NotificationsService, isRow } from './notifications.service';

/**
 * How many requests a tab switch costs.
 *
 * The badge count lives behind its own endpoint, and `refresh()` used to ask
 * for it every time — so each click on a tab fired two requests: the feed the
 * user asked for, plus a count that could not possibly have changed. Both tabs
 * are views of one feed; switching between them reads nothing and writes
 * nothing.
 *
 * The count is still fetched where it can actually have moved: opening the
 * bell, app start, and the recovery path after a failed mark-read.
 */
describe('NotificationsService — requests per refresh', () => {
  let service: NotificationsService;
  let calls: string[];

  beforeEach(() => {
    calls = [];

    const api = {
      list: (path: string) => {
        calls.push(`list ${path}`);
        return of({ items: [], pagination: null });
      },
      get: (path: string) => {
        calls.push(`get ${path}`);
        return of({ count: 3 });
      },
      patch: (path: string) => {
        calls.push(`patch ${path}`);
        return of({});
      },
    };

    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: api }],
    });

    service = TestBed.inject(NotificationsService);
  });

  it('costs one request to switch tabs', () => {
    // Opening the bell: the feed and the count, which is the point of opening.
    service.refresh();
    expect(calls.filter((c) => c.includes('unread-count'))).toHaveLength(1);

    calls = [];
    service.selectTab('all');

    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain('unread-count');
  });

  it('costs one request to switch back', () => {
    service.selectTab('all');
    calls = [];

    service.selectTab('unread');

    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain('unread-count');
  });

  it('ignores a tab that is already open', () => {
    service.selectTab('all');
    calls = [];

    service.selectTab('all');

    expect(calls).toHaveLength(0);
  });

  it('still fetches the count when the bell is opened', () => {
    service.selectTab('all');
    calls = [];

    service.refresh();

    expect(calls.filter((c) => c.includes('unread-count'))).toHaveLength(1);
  });
});

/**
 * What a `notification.created` event does to the bell. The portal's notice
 * now arrives this way too (it used to sit in the database until the bell was
 * opened), and senders that are not one user's row must not be drawn as one.
 */
describe('NotificationsService — a notification arriving live', () => {
  let service: NotificationsService;
  let calls: string[];
  const row = (id: string, extra: Partial<AppNotification> = {}): AppNotification => ({
    _id: id,
    userId: 'u1',
    key: 'lis.notifications.desktopUpdate',
    params: { version: '1.0.2' },
    data: null,
    is_read: false,
    read_at: null,
    createdAt: '2026-11-11T09:00:00.000Z',
    ...extra,
  });

  beforeEach(() => {
    calls = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiService,
          useValue: {
            list: (path: string) => (calls.push(`list ${path}`), of({ items: [], pagination: null })),
            get: (path: string) => (calls.push(`get ${path}`), of({ count: 7 })),
            patch: () => of({}),
          },
        },
      ],
    });
    service = TestBed.inject(NotificationsService);
  });

  it('a row counts at once and shows at the top, with no request', () => {
    service.push(row('n1'));
    expect(service.unreadCount()).toBe(1);
    expect(service.items().map((n) => n._id)).toEqual(['n1']);
    expect(calls).toEqual([]);
  });

  it('the same row twice counts once', () => {
    service.push(row('n1'));
    service.push(row('n1'));
    expect(service.unreadCount()).toBe(1);
    expect(service.items()).toHaveLength(1);
  });

  it('an array (an older server’s sendToUsers) is not drawn as a row: the count is asked again', () => {
    service.push([row('n1'), row('n2', { userId: 'someone-else' })]);
    expect(service.items()).toEqual([]);
    expect(calls).toContain('get notifications/unread-count');
    expect(service.unreadCount()).toBe(7);
  });

  it('a broadcast with no _id is not drawn either, and an open feed is read again', () => {
    service.refresh();
    calls = [];
    service.push({ key: 'notification.broadcast', params: {} });
    expect(calls).toContain('get notifications/unread-count');
    expect(calls.some((c) => c.startsWith('list notifications'))).toBe(true);
  });

  it('knows a row when it sees one', () => {
    expect(isRow(row('n1'))).toBe(true);
    expect(isRow([row('n1')])).toBe(false);
    expect(isRow({ key: 'x' })).toBe(false);
    expect(isRow(null)).toBe(false);
  });
});
