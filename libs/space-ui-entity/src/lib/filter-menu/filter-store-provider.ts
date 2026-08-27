import { InjectionToken, Provider, Signal } from '@angular/core';

import { FilterControlValue, FilterRef, FilterSegment } from './filter-control';
import { DataTableProvider } from '../data-table-token';

/** Column-filter behavior of one data table — the `filter` key of `DataTableConfig`. */
export interface ListFilterOptions {
  /**
   * The table HAS filters: `provideDataTable()` calls `provideFilters()` to
   * alias FilterStoreProvider onto the store so the funnel widgets (FilterMenu,
   * [filterColumn]) connect. Default false.
   */
  active?: boolean;
  /**
   * Manual mode (default true): `setColumn()` stages into a draft (no
   * fetch) and `commitColumns()` — the menu's Apply — flushes it in one
   * query update. `column()` reads the draft, so field bindings are
   * IDENTICAL in both modes. Set false to apply on every field change.
   */
  manual?: boolean;
  /** Column names the funnel menu owns — drives its badge. */
  columns?: readonly string[];
}

/**
 * The filtering contract a page provides to the filter widgets below it
 * (FilterMenu, [filterColumn] fields). ListStore implements it — created
 * with `filter: { active: true }`, `provideDataTable()` wires the alias —
 * but any component with its own filter state can provide an adapter (see
 * DashboardsHub) and reuse the same widgets unchanged.
 *
 * The API is GENERIC over the backend filter segments (see `FilterSegment`):
 * a field declares its segment, the host routes the value. New UI controls
 * never touch this contract — they implement `FilterControl` and pick a
 * segment.
 */
export interface FilterStoreHost {
  /** Manual mode: edits stage silently until `commitFilters()`. */
  readonly manualFilters: boolean;
  /** Column names the funnel menu falls back to when no `*filterField` exist. */
  readonly filterColumns: readonly string[];
  /** Current (draft) value of one field, or null. */
  filterValue(column: string, segment: FilterSegment): FilterControlValue | null;
  /** Stage/apply one field value; an empty value removes it. */
  setFilter(column: string, segment: FilterSegment, value: FilterControlValue | null): void;
  /**
   * Remove ONE field immediately from BOTH the draft and the applied query
   * (regardless of manual mode), without committing other staged edits. Used
   * by the expanded overflow toggle so deactivating a filter drops the field,
   * badge, URL and data in lockstep.
   */
  removeFilter(column: string, segment: FilterSegment): void;
  /** How many of the given fields have an APPLIED value — the badge. */
  activeFilters(fields: readonly FilterRef[]): number;
  /**
   * Reset row: drop all filters (draft and applied). `refetch` false clears
   * WITHOUT fetching and returns the list to idle — used when required filters
   * exist (the user must re-pick them and Apply before any fetch).
   */
  clearFilters(refetch?: boolean): void;
  /** Apply button: commit the staged filters. */
  commitFilters(): void;
  /** A fetch is in flight — drives the expanded Reset button's progress spinner. */
  readonly fetching: Signal<boolean>;
  /**
   * Register the human-readable label + display value for one column, so a
   * report export can name the applied filters in plain text (the backend
   * writes them verbatim). `[filterColumn]` calls this as the field changes;
   * the export reads it back via `activeFilterLabels()`. Optional: hosts that
   * don't export may skip it.
   */
  setColumnDisplay?(column: string, entry: { label: string; display: string }): void;
  /**
   * Plain-text labels of the COMMITTED filters → `{ label: display }`,
   * for the export's `filters` param. Optional (see `setColumnDisplay`).
   */
  activeFilterLabels?(): Record<string, string>;
}

export const FilterStoreProvider = new InjectionToken<FilterStoreHost>('FilterStoreProvider');

/**
 * Filtering capability: aliases `FilterStoreProvider` onto the page's data-table
 * store, so the funnel widgets (`<app-filter-menu>`, `[filterColumn]`) connect to
 * it. Added by `provideDataTable` when `filter.active` is set; the filter options
 * (`manual`, `columns`) are consumed by the store itself. A page with bespoke
 * filter state can instead provide its own `FilterStoreHost` adapter against
 * `FilterStoreProvider` and reuse the same widgets (see DashboardsHub).
 */
export function provideFilters(): Provider[] {
  return [{ provide: FilterStoreProvider, useExisting: DataTableProvider }];
}
