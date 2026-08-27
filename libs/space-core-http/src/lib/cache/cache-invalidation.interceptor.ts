import { HttpEventType, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs/operators';

import { CacheService } from './cache.service';

/**
 * Drops lookup entries the moment a write could have made them stale.
 *
 * Without it a dropdown serves whatever it fetched first for the rest of the
 * session: add a plan on the settings screen and the plan select in the sales
 * form keeps offering the old list. The alternative is for every screen that
 * writes to remember `CacheService.invalidate()` — and the screen that forgets
 * is the one that ships.
 *
 * Only a successful non-GET invalidates. A rejected write changed nothing, so
 * what is cached is still right, and a GET is what fills the cache in the
 * first place.
 *
 * Register it outermost, so it sees the final outcome of the chain rather than
 * an attempt some inner interceptor went on to retry.
 */
export const cacheInvalidationInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method === 'GET') return next(req);

  const cache = inject(CacheService);

  return next(req).pipe(
    tap((event) => {
      if (event.type === HttpEventType.Response) cache.invalidateFor(req.url);
    }),
  );
};
