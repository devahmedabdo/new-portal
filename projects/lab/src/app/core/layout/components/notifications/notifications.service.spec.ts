import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { ApiService } from '../../../services/api.service';
import { NotificationsService } from './notifications.service';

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
