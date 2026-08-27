import { InjectionToken, Injector, Provider, inject, runInInjectionContext } from '@angular/core';

/**
 * Row-click capability: declare what happens when a row is clicked in the
 * data-table config instead of wiring the `(rowClick)` output by hand.
 *
 *   provideDataTable({ …, onRowClick: (row) => inject(Router).navigate([row.id]) })
 *
 * The handler runs in the page's injection context on EVERY click, so
 * `inject()` works directly inside it (DataTable has no injection context at
 * click time). The `(rowClick)` output stays available for standalone tables.
 */
export type RowClickConfig<T> = (row: T) => void;

/** DI handle for the page's row-click handler — DataTable self-serves from it. */
export const RowClickProvider = new InjectionToken<RowClickConfig<unknown>>('RowClickProvider');

/** Declare a data table's row-click handler entirely in `providers`. */
export function provideRowClick<T>(handler: RowClickConfig<T>): Provider[] {
  return [
    {
      provide: RowClickProvider,
      useFactory: (): RowClickConfig<unknown> => {
        const injector = inject(Injector);
        return (row) => runInInjectionContext(injector, () => handler(row as T));
      },
    },
  ];
}
