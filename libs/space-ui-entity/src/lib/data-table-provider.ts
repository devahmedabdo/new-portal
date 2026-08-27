import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injector, Provider, computed, inject, runInInjectionContext, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { Observable, catchError, filter, of, switchMap, tap } from 'rxjs';

import { ListQuery ,ApiError,Paginated, Pagination} from '@space-core-http';
import {
  FilterControlValue,
  FilterRef,
  FilterSegment,
} from './filter-menu/filter-control';
import {
  EMPTY_FILTERS,
  FilterDraft,
  SEGMENT_KEY,
  hasAnyFilter,
  isEmptyFilter,
  patchSlice,
  pickFilters,
  readFilterParams,
  staleFilterKeys,
  writeFilterParams,
} from './filter-menu/filter-query'; 
import { DataTableProvider } from './data-table-token';
import { FilterStoreHost, ListFilterOptions } from './filter-menu/filter-store-provider';
// One `provide<Capability>()` per capability — provideDataTable just composes them.
import { TableColumn, provideColumns } from './columns/columns.provider';
import { providePager } from './pager/pager.provider';
import { provideRefresh } from './refresh/refresh.provider';
import { provideSearch } from './search/search.provider';
import { provideFilters } from './filter-menu/filter-store-provider';
import { BulkActionsConfig, provideBulkActions } from './bulk-actions/bulk-actions.provider';
import { ReorderConfig, provideReorder } from './reorder/reorder.provider';
import { ExportConfig, provideExport } from './export/export.provider';
import { RowClickConfig, provideRowClick } from './row-click/row-click.provider';
import { EmptyStateConfig, provideEmptyState } from './empty-state/empty-state.provider';

// ----- types ----------------------------------------------------------------

/** `idle` = autoLoad off and nothing applied yet → the table renders nothing. */
export type ListStatus = 'idle' | 'loading' | 'loaded' | 'error';

interface ListRequest extends ListQuery {
  /** Bumped to force a reload with unchanged query params. */
  version?: number;
  /** Silent fetch: keep current rows on screen (no loading state). */
  silent?: boolean;
}


// ----- options --------------------------------------------------------------

export interface ListStoreOptions {
  /** Column filters — see ListFilterOptions. Default: no filters. */
  filter?: ListFilterOptions;
  /**
   * Backend supports `filter[search]` — toolbar search box (default false).
   * Pass `{ placeholder }` (a transloco key) to also set the box's
   * placeholder; plain `true` falls back to the generic one.
   */
  search?: boolean | { placeholder: string };
  /** Backend supports `filter[limit]` (`$filterLimit` on the model) — page-size select (default false). */
  limiter?: boolean;
  /**
   * Fetch on page open (default true). Set false for reports: the list stays
   * idle (empty, not loading) until the user applies filters / refreshes —
   * any explicit action (Apply, search, paging, reload) then enables fetching.
   */
  autoLoad?: boolean;
}

// ----- config ----------------------------------------------------------------

/** Everything one data table declares: data source, columns and capabilities. */
export interface DataTableConfig<T> extends ListStoreOptions {
  /** The list's data source — runs in the page's injection context per call. */
  fetch: (query: ListQuery) => Observable<Paginated<T>>;
  /**
   * Table column definitions — the table and the columns menu render these.
   * Mark a column `hideable: true` to expose it in the toolbar's
   * column-visibility menu (the icon appears only when some column opts in).
   */
  headerKeys: readonly TableColumn[];
  /** Bulk-selection capability: checkbox column + toolbar actions menu. */
  bulkActions?: BulkActionsConfig<T>;
  /** Row-reorder capability: draggable rows + toolbar commit button. */
  reorder?: ReorderConfig<T>;
  /**
   * Row-click capability: runs when a row is clicked (in the page's injection
   * context, so `inject()` works inside). The alternative is binding the
   * `(rowClick)` output on `<app-data-table>` directly.
   */
  onRowClick?: RowClickConfig<T>;
  /**
   * Report-export capability: an Export toolbar button (CSV/Excel/PDF/Print).
   * `path` is the list endpoint hit in export mode; `title` is the report
   * name. The export reuses the current query + the human-readable filter
   * labels the store collected. Omit for lists without export.
   */
  export?: ExportConfig;
  /**
   * Empty-state capability: the title/description/badge/buttons shown when a
   * list has no rows — separately for "no data yet" and "search/filters
   * matched nothing". Omit and the table still renders sensible defaults
   * (generic copy + a reset action for the filtered case).
   */
  emptyState?: EmptyStateConfig;
}

// Re-exported from the leaf token module so the public barrel and feature code
// keep importing them from one place.
export { DataTableProvider, injectDataTable } from './data-table-token';


/**
 * Declare a page's WHOLE list in one place: store, columns, filters and
 * bulk actions. The list widgets (Toolbar, DataTable, FilterMenu,
 * [filterColumn]) self-serve from the provided capabilities instead of
 * being hand-wired through inputs/outputs:
 *
 *   @Component({
 *     providers: provideDataTable({
 *       fetch: (query) => inject(GiftCardsApi).codes(query),
 *       headerKeys: [{ key: 'name', labelKey: 'x.fields.name' }, …],
 *       filter: { active: true, columns: ['status'] },
 *       search: { placeholder: 'x.searchPlaceholder' },
 *       bulkActions: { actions: […], trackBy: (r) => r.id, onAction: … },
 *     }),
 *   })
 *   export class GiftCardsList {
 *     private readonly store = injectDataTable<GiftCardCode>();
 *   }
 *
 * Composition is uniform: every capability is its own `provide<Capability>()`
 * (in `<capability>/<capability>.provider.ts`) and this function just spreads
 * them. Adding a capability = write its `provide<Capability>()` and add one
 * line here. See `README.md` → "Adding a capability".
 *
 * `fetch` (and `bulkActions.onAction`) run in the page's injection context
 * on EVERY call, so `inject()` works directly inside them.
 */
export function provideDataTable<T>(config: DataTableConfig<T>): Provider[] {
  const { fetch, headerKeys, bulkActions, reorder, export: exportConfig, onRowClick, emptyState, ...options } = config;
  return [
    ...provideColumns(headerKeys),
    ...providePager(),
    ...provideRefresh(),
    ...(options.search ? provideSearch() : []),
    ...(options.filter?.active ? provideFilters() : []),
    ...(bulkActions ? provideBulkActions(bulkActions) : []),
    ...(reorder ? provideReorder(reorder) : []),
    ...(exportConfig ? provideExport(exportConfig) : []),
    ...(onRowClick ? provideRowClick(onRowClick) : []),
    ...(emptyState ? provideEmptyState(emptyState) : []),
    ...provideStore<T>(fetch, options),
  ];
}

/** The core capability: the store itself, under `DataTableProvider`. */
function provideStore<T>(
  fetch: (query: ListQuery) => Observable<Paginated<T>>,
  options: ListStoreOptions,
): Provider[] {
  return [
    {
      provide: DataTableProvider,
      useFactory: () => {
        const injector = inject(Injector);
        return new ListStore<T>(
          (query) => runInInjectionContext(injector, () => fetch(query)),
          options,
        );
      },
    },
  ];
}

// ----- store ----------------------------------------------------------------

/**
 * Server-list state container: one per list page/component. Holds the
 * canonical query (page/search/filters), streams fetches through switchMap
 * (stale responses dropped) and exposes the result as signals.
 *
 * The query is mirrored into the URL so a refresh (or a shared link)
 * restores the same page, page size, search term and column filters.
 *
 * Must be instantiated in an injection context (component/service field).
 */
export class ListStore<T> implements FilterStoreHost {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);

  // ----- declared capabilities (connected widgets auto-render from these)

  /** Manual filter mode — the funnel menu shows Apply when true. */
  readonly manualFilters: boolean;

  /** Column names the funnel menu owns — drives its badge. */
  readonly filterColumns: readonly string[];

  readonly features: { readonly search: boolean; readonly limiter: boolean };

  /** Transloco key for the search box placeholder (undefined = generic). */
  readonly searchPlaceholder: string | undefined;

  // ----- query state --------------------------------------------------------

  private readonly query = signal<ListRequest>(this.readFromUrl());
  private version = 0;
  /** Gate for the fetch pipeline — false until autoLoad/an explicit trigger. */
  private fetchEnabled = true;

  /**
   * All filter segments as the menu fields see them, keyed by query segment
   * (columns / fetch / scope / ranges / timeRanges). In manual mode they run
   * ahead of the committed query until `commitFilters()`; in auto mode the two
   * are kept identical. ONE generic draft — no per-control-type state — so a
   * new filter control (date range, time range, …) needs no store change: it
   * just declares its `segment`. The segment set mirrors `HasFilter.php`.
   */
  private readonly draftFilters = signal<FilterDraft>(pickFilters(this.query()));

  /**
   * Human-readable label + display value per column, registered by the
   * `[filterColumn]` fields as they change. Read by the report export to name
   * the applied filters in plain text — the backend writes them verbatim.
   */
  private readonly columnDisplays = new Map<string, { label: string; display: string }>();

  // ----- results ------------------------------------------------------------

  readonly items = signal<T[]>([]);
  readonly pagination = signal<Pagination | null>(null);
  readonly status = signal<ListStatus>('loading');
  readonly errorMessage = signal<string | null>(null);
  /**
   * Any fetch in flight — drives spinners. Distinct from `status`: query
   * changes keep the current rows on screen (stale-while-revalidate), so
   * the table only shows the loading state when there is nothing to show.
   */
  readonly fetching = signal(false);

  /**
   * The committed query carries a search term or any column filter — drives
   * the empty-state choice: a no-rows result is then "nothing matched" (offer
   * a reset) rather than "no data yet" (offer onboarding).
   */
  readonly filtered = computed(() => {
    const query = this.query();
    return !!query.search || hasAnyFilter(query);
  });

  constructor(
    private readonly fetcher: (query: ListQuery) => Observable<Paginated<T>>,
    options: ListStoreOptions = {},
  ) {
    const search = options.search ?? false;
    this.manualFilters = options.filter?.manual ?? true;
    this.filterColumns = options.filter?.columns ?? [];
    this.features = { search: !!search, limiter: options.limiter ?? false };
    this.searchPlaceholder = typeof search === 'object' ? search.placeholder : undefined;
    this.fetchEnabled = options.autoLoad ?? true;
    if (!this.fetchEnabled) {
      const initial = this.query();
      // A reload / shared link that already carries a search term or any applied
      // filter is "already applied" — fetch on open without an Apply click.
      if (initial.search || hasAnyFilter(initial)) {
        this.fetchEnabled = true;
      } else {
        // Nothing applied yet → idle: the table shows NOTHING (no empty card).
        this.status.set('idle');
      }
    }
    this.connect();
  }

  /** Query → fetch pipeline: every query change streams one (latest) fetch. */
  private connect(): void {
    toObservable(this.query)
      .pipe(
        // Skip until enabled (autoLoad off until the first explicit trigger).
        filter(() => this.fetchEnabled),
        tap((query) => {
          this.fetching.set(true);
          if (!query.silent && this.items().length === 0) this.status.set('loading');
        }),
        switchMap((query) =>
          this.fetcher(query).pipe(
            tap((result) => {
              this.items.set(result.items);
              this.pagination.set(result.pagination);
              this.status.set('loaded');
              this.errorMessage.set(null);
              this.fetching.set(false);
            }),
            catchError((error: unknown) => {
              this.status.set('error');
              this.errorMessage.set(error instanceof ApiError ? error.message : null);
              this.fetching.set(false);
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe();
  }

  // ----- query API ------------------------------------------------------

  currentQuery(): ListQuery {
    return this.query();
  }

  setSearch(term: string): void {
    this.update((q) => ({ ...q, search: term.trim() || undefined, page: 1 }));
  }

  setPage(page: number): void {
    this.update((q) => ({ ...q, page }));
  }

  setLimit(limit: number): void {
    this.update((q) => ({ ...q, limit, page: 1 }));
  }

  /** Explicit refresh — shows the loading state (refresh button, retry). */
  reload(): void {
    this.fetchEnabled = true;
    this.query.update((q) => ({ ...q, version: ++this.version, silent: false }));
  }

  // ----- filters (FilterStoreHost) -----------------------------------------
  //
  // One generic API over every backend filter segment (see SEGMENT_KEY). A
  // field declares its `segment`; the store routes the value to the matching
  // query slice. Adding a new control type needs NO change here.

  /**
   * Current (draft) value of one field, or null — so a control can bind it.
   * Reads the draft, so fields reflect edits before they are applied.
   */
  filterValue(column: string, segment: FilterSegment): FilterControlValue | null {
    const slice = this.draftFilters()[SEGMENT_KEY[segment]] as
      | Record<string, FilterControlValue>
      | undefined;
    return slice?.[column] ?? null;
  }

  /**
   * Merge a single field value into its segment; an empty value removes it.
   * Pages never hold their own filter state — the store is the single source
   * of truth. In manual mode this only stages; `commitFilters()` applies.
   */
  setFilter(column: string, segment: FilterSegment, value: FilterControlValue | null): void {
    this.draftFilters.update((draft) =>
      patchSlice(draft, segment, column, isEmptyFilter(value) ? undefined : value),
    );
    if (!this.manualFilters) this.commitFilters();
  }

  /**
   * Remove one field from BOTH the draft and the committed query at once,
   * regardless of manual mode — so an explicitly removed filter drops the
   * field, badge, URL and data together without committing other staged edits.
   */
  removeFilter(column: string, segment: FilterSegment): void {
    this.draftFilters.update((draft) => patchSlice(draft, segment, column, undefined));
    const key = SEGMENT_KEY[segment];
    this.update((q) => {
      const slice = q[key];
      if (!slice || !(column in slice)) return q;
      const next = { ...slice };
      delete (next as Record<string, unknown>)[column];
      return { ...q, [key]: Object.keys(next).length ? next : undefined, page: 1 };
    });
  }

  /** How many of the given fields have a COMMITTED value — the funnel badge. */
  activeFilters(fields: readonly FilterRef[]): number {
    const query = this.query();
    return fields.filter(({ column, segment }) => {
      const slice = query[SEGMENT_KEY[segment]] as Record<string, unknown> | undefined;
      return slice?.[column] !== undefined;
    }).length;
  }

  /** Manual mode's Apply: flush every staged segment in one query update. */
  commitFilters(): void {
    this.update((q) => ({ ...q, ...this.draftFilters(), page: 1 }));
  }

  /**
   * Reset row: drop all filters across every segment, draft and committed.
   * With `refetch` false, clears WITHOUT fetching and returns to idle — used
   * when the page has required filters (the user must re-pick them and Apply
   * before any data loads).
   */
  clearFilters(refetch = true): void {
    this.draftFilters.set({});
    if (refetch) {
      this.update((q) => ({ ...q, ...EMPTY_FILTERS, page: 1 }));
      return;
    }
    this.fetchEnabled = false;
    this.status.set('idle');
    const next: ListRequest = { ...this.query(), ...EMPTY_FILTERS, page: 1 };
    this.query.set(next); // pipeline emits but the fetch gate (filter) skips it
    this.writeToUrl(next);
  }

  /**
   * Empty-state reset: drop the search term AND every filter in one query
   * update (one fetch), regardless of manual mode. Used by the "no results"
   * empty state's default reset button.
   */
  reset(): void {
    this.draftFilters.set({});
    this.update((q) => ({ ...q, ...EMPTY_FILTERS, search: undefined, page: 1 }));
  }

  /**
   * Replace the `column` segment wholesale (rare — a page driving filters
   * directly, e.g. a master-detail list). Always commits.
   */
  setColumns(columns: ListQuery['columns']): void {
    this.draftFilters.update((draft) => ({ ...draft, columns }));
    this.update((q) => ({ ...q, columns, page: 1 }));
  }

  // ----- filter display registry (for report exports) ---------------------

  /**
   * Record the human-readable label + display value for one column (the
   * picked option's text, the typed value, …). `[filterColumn]` calls this
   * as the field changes; the export reads it via `activeFilterLabels()`.
   * An empty display clears the entry.
   */
  setColumnDisplay(column: string, entry: { label: string; display: string }): void {
    if (!entry.display) this.columnDisplays.delete(column);
    else this.columnDisplays.set(column, entry);
  }

  /**
   * Plain-text labels of the COMMITTED filters → `{ label: display }`, for the
   * export's `filters` param. Only columns that are both applied AND have a
   * registered display appear (drafts staged-but-not-applied are excluded).
   */
  activeFilterLabels(): Record<string, string> {
    const committed = this.query().columns ?? {};
    const labels: Record<string, string> = {};
    for (const [column, entry] of this.columnDisplays) {
      if (committed[column] === undefined) continue;
      labels[entry.label || column] = entry.display;
    }
    return labels;
  }

  // ----- mutation-aware updates (SWR style) ------------------------------
  // After a write: apply the change locally for instant feedback, then
  // `revalidate()` swaps in the server truth in the background — the table
  // never flips to a loading state, and trackBy re-renders only changed rows.

  /** Background refetch without any loading flicker. */
  revalidate(): void {
    this.fetchEnabled = true;
    this.query.update((q) => ({ ...q, version: ++this.version, silent: true }));
  }

  /** Patch matching rows in place (e.g. a toggled status). */
  patchItems(match: (item: T) => boolean, patch: Partial<T>): void {
    this.items.update((items) =>
      items.map((item) => (match(item) ? { ...item, ...patch } : item)),
    );
  }

  /** Drop matching rows immediately (delete); revalidate refills the page. */
  removeItems(match: (item: T) => boolean): void {
    let removed = 0;
    this.items.update((items) =>
      items.filter((item) => {
        const keep = !match(item);
        if (!keep) removed++;
        return keep;
      }),
    );
    if (removed > 0) {
      // Only full pagination tracks a total; simple/none have nothing to adjust.
      this.pagination.update((p) =>
        p && p.mode === 'full' ? { ...p, total: Math.max(0, p.total - removed) } : p,
      );
    }
  }

  // ----- internals ------------------------------------------------------

  private update(updater: (query: ListRequest) => ListRequest): void {
    // Any explicit query change is a user trigger — enable fetching (reports
    // start with it off until the first Apply/search/page change).
    this.fetchEnabled = true;
    const previous = this.query();
    const next = updater(previous);
    // Skip identical queries — avoids redundant fetches and URL writes.
    if (JSON.stringify(next) === JSON.stringify(previous)) return;
    this.query.set(next);
    this.writeToUrl(next);
    this.scrollToTop();
  }

  /**
   * Toolbar-driven changes (page/filter/search) glide the page back to the
   * top BEFORE the new rows land — the current rows stay visible meanwhile,
   * so the layout never collapses under the user mid-scroll.
   */
  private scrollToTop(): void {
    this.document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private readFromUrl(): ListRequest {
    const params = this.route.snapshot.queryParamMap;
    const page = Number(params.get('page'));
    const limit = Number(params.get('limit'));

    return {
      page: Number.isFinite(page) && page > 1 ? page : 1,
      limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
      search: params.get('q') ?? undefined,
      ...readFilterParams(params),
    };
  }

  private writeToUrl(query: ListRequest): void {
    const params: Params = {
      page: query.page && query.page > 1 ? query.page : null,
      limit: query.limit ?? null,
      q: query.search ?? null,
    };

    // Clear stale filter keys (any segment), then write the current values.
    for (const key of staleFilterKeys(this.route.snapshot.queryParamMap.keys)) params[key] = null;
    Object.assign(params, writeFilterParams(query));

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: params,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
