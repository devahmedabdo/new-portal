import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CACHE_API_CLIENT, CACHE_CONFIG, CacheService } from '@space/core-http';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { cacheInvalidationInterceptor } from '@space/core-http';

import { HTTP_INTERCEPTORS_IN_ORDER, LOOKUP_API_URLS } from './app.config';

/**
 * The registration itself, which is what was actually missing.
 *
 * The behaviour below is the interceptor's; this is whether the app HAS it.
 * Testing `invalidateFor` alone passed happily while the interceptor was not
 * registered at all — the logic was right and nothing ever called it.
 */
describe('the cache interceptor is registered', () => {
  it('is in the chain', () => {
    expect(HTTP_INTERCEPTORS_IN_ORDER).toContain(cacheInvalidationInterceptor);
  });

  it('is OUTERMOST', () => {
    // It has to see the final outcome of the chain. Behind the token
    // interceptor it would fire on an attempt that was then retried, and a
    // retry that ultimately fails would still have dropped the cache.
    expect(HTTP_INTERCEPTORS_IN_ORDER[0]).toBe(cacheInvalidationInterceptor);
  });
});

/**
 * A write drops the dropdowns it could have staled.
 *
 * ## The bug this pins
 *
 * `cacheInvalidationInterceptor` was registered in `dashboard` and `portal` and
 * MISSING from `factory`. Every lookup this app serves is cached for the life
 * of the session, so adding an item left every item picker offering the list it
 * first fetched — including the screen the user had just created the item on.
 *
 * Nothing errored. The picker simply did not contain the row somebody had just
 * saved, which reads as "the save did not work" rather than as a stale cache,
 * and the workaround people find is reloading the tab.
 *
 * These assert the MATCHING rule against this app's real registry, so a url
 * spelled differently on the read and write sides is caught here rather than in
 * a dropdown three screens away.
 */
describe('writing invalidates the lookups it could have staled', () => {
  let cache: CacheService;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: CACHE_CONFIG, useValue: { api_urls: LOOKUP_API_URLS } },
        { provide: CACHE_API_CLIENT, useValue: { get: () => of([]) } },
      ],
    });
    cache = TestBed.inject(CacheService);
  });

  it('drops the items list when an item is created', () => {
    expect(cache.invalidateFor('items')).toContain('items');
  });

  it('drops it when one is updated or deleted by id', () => {
    // A 24-character hex id, which `segmentsOf` keeps as a segment — only
    // purely-numeric ones are stripped.
    const id = '6aa01d26b65cd1f6720cf8ea';
    expect(cache.invalidateFor(`items/${id}`)).toContain('items');
    expect(cache.invalidateFor(`http://localhost:5002/items/${id}`)).toContain('items');
  });

  it('does NOT drop the items list when a different resource is written', () => {
    // `item-categories` shares no segment with `items/lookup`. Over-matching
    // costs one refetch; under-matching leaves stale options on screen, so the
    // rule leans loose — but not this loose.
    expect(cache.invalidateFor('item-categories')).not.toContain('items');
    expect(cache.invalidateFor('warehouses')).not.toContain('items');
  });

  it('drops ALL THREE partner lists on one partner write', () => {
    // `partner`, `supplier` and `customer` are three registered names over the
    // same endpoint. A write has to clear every one of them, or a new supplier
    // shows up in one picker and not the others.
    const dropped = cache.invalidateFor('partners/6aa01d26b65cd1f6720cf8ea');
    for (const name of ['partner', 'supplier', 'customer']) {
      expect(dropped, `${name} survived a partner write`).toContain(name);
    }
  });

  it('drops the order picker when an order is approved', () => {
    // The receipt form's picker is scoped per supplier on `extra_url`, so it
    // holds one entry per supplier — `invalidate` drops them all by name.
    expect(cache.invalidateFor('purchase-orders/o1/approve')).toContain('purchase-orders');
  });

  it('really removes the cached value, not just the name from a list', () => {
    cache.set('items', [{ _id: 'i1' }]);
    expect(cache.has('items')).toBe(true);

    cache.invalidateFor('items/6aa01d26b65cd1f6720cf8ea');
    expect(cache.has('items')).toBe(false);
  });

  it('drops a scoped entry along with the unscoped one', () => {
    // Entries are keyed by name AND params. Dropping by name has to take every
    // params variant, or the supplier-scoped order list survives the write that
    // changed it.
    cache.set('purchase-orders', [{ _id: 'o1' }], '?partnerId=p1');
    cache.set('purchase-orders', [{ _id: 'o2' }], '?partnerId=p2');

    cache.invalidateFor('purchase-orders');

    expect(cache.has('purchase-orders', '?partnerId=p1')).toBe(false);
    expect(cache.has('purchase-orders', '?partnerId=p2')).toBe(false);
  });
});
