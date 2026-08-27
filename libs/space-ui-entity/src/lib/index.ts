/**
 * Data-table building block — public API.
 *
 * Import everything a list page needs from this barrel:
 *
 *   import {
 *     provideDataTable, injectDataTable, DataTable, TableColumn,
 *     FilterMenu, FilterColumn, FilterField,
 *   } from '@shared/main/data-table';
 *
 * One `provideDataTable({ … })` in the page's `providers` declares the whole
 * list — data source, columns, filters, search, paging, bulk actions, reorder
 * and export — and the widgets below self-serve from it. Each capability is a
 * folder with a uniform `<capability>.provider.ts`; see `README.md` for the
 * catalog and the "Adding a capability" recipe.
 */

export { Toolbar } from './toolbar/toolbar';
// export  ToolbarItemsProvider  from './';

// ----- store: declare + inject ----------------------------------------------
export {
  provideDataTable, // declare a page's whole data table in `providers`
  injectDataTable, //  inject the store, typed to the row model
  DataTableProvider, // the raw DI token (prefer injectDataTable)
  ListStore, //         the store class (state container)
} from './data-table-provider';
export type {
  DataTableConfig, //   the object passed to provideDataTable
  ListStoreOptions, //  search / limiter / autoLoad / filter options
  ListStatus, //        'idle' | 'loading' | 'loaded' | 'error'
} from './data-table-provider';

// ----- the table component --------------------------------------------------
export { DataTable } from './data-table';

// ----- view-mode toggle (table / cards) -------------------------------------
export { provideViewMode, ViewModeProvider, ViewModeItem } from './view-mode/view-mode.provider';
export type { ViewModeHost } from './view-mode/view-mode.provider';
// ----- view-mode toggle (table / cards) -------------------------------------
// ----- breadcrumb / page head ------------------------------------------------
// Moved to `@space-ui/ui`. They are page chrome, not list machinery, and the
// shell needs them without pulling in the whole data-table stack.

// ----- columns (defs + per-column show/hide menu) ---------------------------
export { ColumnsMenu } from './columns/columns-menu';
export { ColumnsProvider, provideColumns } from './columns/columns.provider';
export type { TableColumn, ColumnsHost } from './columns/columns.provider';

// ----- filter menu + controls -----------------------------------------------
export { FilterMenu } from './filter-menu/filter-menu';
export { FilterColumn } from './filter-menu/filter-column.directive';
export { FilterField } from './filter-menu/filter-field.directive';
export { FILTER_CONTROL } from './filter-menu/filter-control';
export { FilterStoreProvider, provideFilters } from './filter-menu/filter-store-provider';
export type { ListFilterOptions } from './filter-menu/filter-store-provider';
export type {
  FilterControl,
  FilterControlValue,
  FilterSegment,
  FilterRef,
} from './filter-menu/filter-control';
export type { FilterStoreHost } from './filter-menu/filter-store-provider';

// ----- bulk actions (multi-select) ------------------------------------------
export { provideBulkActions, BulkActionsProvider } from './bulk-actions/bulk-actions.provider';
export type {
  BulkAction,
  BulkActionsConfig,
  BulkActionsHost,
} from './bulk-actions/bulk-actions.provider';

// ----- row reorder ----------------------------------------------------------
export { provideReorder, ReorderProvider } from './reorder/reorder.provider';
export type { ReorderConfig, ReorderHost } from './reorder/reorder.provider';

// ----- report export --------------------------------------------------------
export { provideExport, ExportProvider, EXPORT_API_CLIENT } from './export/export.provider';
export type { ExportConfig, ExportApiClient, ExportResult } from './export/export.provider';

// ----- row click ------------------------------------------------------------
export { provideRowClick, RowClickProvider } from './row-click/row-click.provider';
export type { RowClickConfig } from './row-click/row-click.provider';

// ----- empty state ----------------------------------------------------------
export { provideEmptyState, EmptyStateProvider } from './empty-state/empty-state.provider';
export type {
  EmptyStateConfig,
  EmptyStateView,
  EmptyStateAction,
  EmptyStateTone,
  EmptyStateIllustration,
} from './empty-state/empty-state.provider';

