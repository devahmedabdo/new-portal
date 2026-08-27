import { InjectionToken, inject } from '@angular/core';

import type { ListStore } from './data-table-provider';

/**
 * The data-table store's DI token — kept in this tiny leaf module (only a
 * type-only import of `ListStore`) so every capability (`pager`, `filters`,
 * `reorder`, …) can inject the store without importing the heavy provider
 * module, which would create an import cycle.
 *
 * Prefer `injectDataTable<T>()` in feature/capability code: it returns the
 * store already typed to your row model, so you never cast the token by hand.
 */
export const DataTableProvider = new InjectionToken<ListStore<unknown>>('DataTableProvider');

/**
 * Inject the page's data-table store, typed to the row model `T`:
 *
 *   private readonly store = injectDataTable<GiftCardCode>();
 *
 * The (unavoidable, the token is type-erased) cast lives here once.
 * Must be called in an injection context (a field initializer or `inject`).
 */
export function injectDataTable<T>(): ListStore<T> {
  return inject(DataTableProvider) as unknown as ListStore<T>;
}
