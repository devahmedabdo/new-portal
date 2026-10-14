import { InjectionToken, Provider, Signal, signal } from '@angular/core';
import { DataTableProvider, provideSearch } from '@space/ui-entity';

export interface ChartSearchHost {
  /** The term, as the box should render it. */
  readonly search: Signal<string>;
  /** Called on the debounced term. */
  setSearch(term: string): void;
}

/** The page reads the term off this; the toolbar's box writes to it. */
export const CHART_SEARCH = new InjectionToken<ChartSearchHost>('chart-search');

/**
 * The toolbar's own search box, on a page with no data table behind it.
 *
 * ## Why an adapter rather than a bespoke box
 *
 * The chart of accounts had its own `<sa-control icon="search">` sitting in the
 * toolbar row — a different control, a fixed width, no expand-on-focus, and a
 * placeholder that had drifted from every other screen's. It looked like the
 * toolbar search and behaved like a text input.
 *
 * `SearchItem` is the real one, and it needs almost nothing from the store it
 * was written against: `currentQuery().search` to render the current term,
 * `setSearch(term)` when its debounce fires, and `searchPlaceholder`. So the
 * page supplies those three and gets the shared control — the expand, the
 * clear button, the 350ms debounce — instead of a copy of them.
 *
 * ## Why the chart cannot simply use `provideDataTable`
 *
 * `/accounts/chart` serves ONE LEVEL at a time and takes no search term: there
 * is nothing to paginate and nothing to search server-side. The screen matches a
 * cached code/name list in memory instead. A data-table store here would be a
 * page envelope wrapped around a tree — the same reason this screen is the app's
 * one CSS-grid table rather than a `<app-data-table>`.
 *
 * ## The debounce moves with it, and that matters
 *
 * The page's own control ran `runSearch` on every keystroke, filtering the whole
 * cached chart per character. `SearchItem` debounces at 350ms and drops repeats,
 * so a typed word is one pass rather than seven.
 *
 * ## What this deliberately does NOT implement
 *
 * Everything else on `ListStore`. Nothing else is reachable: the toolbar renders
 * only the items a page provides, and this page provides the search box alone. A
 * capability added here later would fail loudly on a missing method rather than
 * silently read `undefined`, which is the better of the two failures.
 */
export function provideChartSearch(placeholderKey: string): Provider[] {
  const term = signal('');

  return [
    {
      provide: CHART_SEARCH,
      useValue: {
        search: term.asReadonly(),
        setSearch: (value: string) => term.set(value),
      } satisfies ChartSearchHost,
    },
    {
      provide: DataTableProvider,
      // The three members `SearchItem` reads, and nothing more. The token is
      // type-erased, so the cast lives here once.
      useFactory: (host: ChartSearchHost) =>
        ({
          currentQuery: () => ({ search: host.search() }),
          setSearch: (value: string) => host.setSearch(value),
          searchPlaceholder: placeholderKey,
        }) as never,
      deps: [CHART_SEARCH],
    },
    ...provideSearch(),
  ];
}
