import {
  CdkDrag,
  CdkDragDrop,
  CdkDragEnd,
  CdkDragHandle,
  CdkDropList,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  TemplateRef,
  afterRenderEffect,
  computed,
  contentChild,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { ListStatus, ListStore } from './data-table-provider';
import { DataTableProvider } from './data-table-token';
import {
  BulkActionsProvider,
  BulkActionsHost,
} from './bulk-actions/bulk-actions.provider';
import { Pagination } from '@space-core-http';
import { Icon, Loading, Scroll, Selection } from '@space-ui/ui';
// import {
//   EmptyState,
//   ErrorState,
//   LoadingState,
// } from '@shared/ui/page-states/page-states';
// import { findScrollParent } from '@shared/ui/scroll-parent';
import { ColumnsProvider, TableColumn } from './columns/columns.provider';
import { ReorderHost, ReorderProvider } from './reorder/reorder.provider';
import { RowClickProvider } from './row-click/row-click.provider';
import {
  EmptyStateProvider,
  EmptyStateView,
} from './empty-state/empty-state.provider';
import { PermissionsService } from '@space-core-permissions';
import { LangService } from '@space-core-translate';
import { EmptyState, ErrorState, LoadingState } from './page-states/page-states';
import { ViewModeHost, ViewModeProvider, ViewMode } from './view-mode/view-mode.provider';

export type { TableColumn };

/**
 * Server-driven table. Row cells come from a projected `rowTpl` template:
 *
 *   <app-data-table [columns]="columns">
 *     <ng-template #rowTpl let-row>
 *       <td>{{ row.name }}</td>…
 *     </ng-template>
 *   </app-data-table>
 *
 * Capability-driven: under a `provideDataTable()` page it self-serves —
 * rows, status, pagination, error and fetching state come from the
 * injected store, and retry drives `store.reload()` directly. A provided
 * BulkActionsProvider turns the table selectable automatically (shared
 * selection state + row identity); a provided ColumnsProvider supplies
 * column defs + hidden keys. The explicit inputs remain for standalone
 * use and win when bound.
 */
@Component({
  selector: 'app-data-table',
  templateUrl: './data-table.html',
  styleUrl: './data-table.scss',
  imports: [
    NgTemplateOutlet,
    TranslocoDirective,
    LoadingState,
    EmptyState,
    ErrorState,
    Scroll,
    Loading,
    Selection,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    Icon,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DataTable<T> {
  // ----- injected page capabilities (all optional) -------------------------
  table_container = viewChild<ElementRef>('table_container_ref'); // use in scroll
  readonly is_rtl = inject(LangService).rtl;
  private readonly store = inject(DataTableProvider, {
    optional: true,
  }) as unknown as ListStore<T> | null;
  private readonly bulkActions = inject(BulkActionsProvider, {
    optional: true,
  }) as BulkActionsHost<T> | null;
  private readonly headerKeys = inject(ColumnsProvider, { optional: true });
  private readonly reorderHost = inject(ReorderProvider, {
    optional: true,
  }) as ReorderHost<T> | null;
  private readonly rowClickHandler = inject(RowClickProvider, {
    optional: true,
  }) as ((row: T) => void) | null;
  private readonly emptyStateConfig = inject(EmptyStateProvider, {
    optional: true,
  });
  private readonly perms = inject(PermissionsService);

  // ----- inputs (standalone overrides for the capabilities above) ----------

  readonly columns = input<readonly TableColumn[] | null>(null);
  readonly items = input<readonly T[] | null>(null);
  readonly status = input<ListStatus | null>(null);
  readonly pagination = input<Pagination | null>(null);
  readonly errorMessage = input<string | null>(null);
  readonly sort = input<{ key: string; type: 'asc' | 'desc' } | null>(null);
  /** Row identity. Defaults to the BulkActionsProvider's trackBy when provided. */
  readonly trackBy = input<((row: T) => unknown) | undefined>(undefined);
  /**
   * Draggable rows. Defaults to ON when a ReorderProvider is provided
   * (drops stage into the store; the toolbar button commits). Standalone:
   * bind true and handle `(reorder)` — the page owns the items order.
   */
  readonly reorderable = input<boolean | undefined>(undefined);
  /**
   * Header pins below the page header while the table scrolls. Fitting
   * tables use pure CSS sticky (zero JS); horizontally-overflowing ones
   * switch automatically to a transform-based emulation, since CSS sticky
   * cannot serve both axes once the overflow wrapper exists.
   */
  readonly stickyHeader = input<boolean>(false);
  /** A fetch is in flight — shows the sweeping line under the header. */
  readonly fetching = input<boolean>(false);
  /**
   * Multi-select mode: checkbox column + row highlight. Defaults to ON
   * when a BulkActionsProvider is provided; bind explicitly to override.
   */
  readonly selectable = input<boolean | undefined>(undefined);
  /** Column keys hidden at runtime (see ColumnsMenu) — empty = all shown. */
  readonly hiddenKeys = input<readonly string[] | null>(null);
  /**
   * Page-computed totals for the `summable` columns, keyed by column key
   * (e.g. `{ amount: 1240.5, qty: 87 }`). When any VISIBLE column is summable
   * and totals are present, the table renders a `<tfoot>` totals row aligned
   * under those columns. Optional and non-breaking — no footer without it.
   * Totals are the page's to compute (current page, running total, …); the
   * table only lays them out, mirroring how `rowTpl` owns cell content.
   */
  readonly totals = input<Record<string, number | string> | null>(null);
  /**
   * Selected rows, two-way (`[(selection)]`). Holds the row objects and
   * keys them via `trackBy`, so the selection survives paging/refetches;
   * the page resets it after running a bulk action. With a
   * BulkActionsProvider the host's signal is the state instead — no binding.
   */
  readonly selection = model<readonly T[]>([]);

  // ----- outputs ------------------------------------------------------------

  /** Standalone reorder: the displayed rows in their new order. */
  readonly reorder = output<readonly T[]>();

  readonly sortChange = output<string>();
  readonly pageChange = output<number>();
  readonly retry = output<void>();
  /** Rows are clickable (open details/modal) when there is a subscriber. */
  readonly rowClick = output<T>();

  /**
   * Active display mode: `'table'` (default) shows the classic data-table;
   * `'cards'` renders rows via the `#cardTpl` projected template.
   * Driven by the injected `ViewModeProvider` when `provideViewMode()` is
   * declared in the page's `providers`; otherwise always `'table'`.
   */
  private readonly viewModeHost = inject(ViewModeProvider, { optional: true }) as ViewModeHost | null;

  // ----- content / view -------------------------------------------------

  protected readonly rowTpl =
    contentChild.required<TemplateRef<{ $implicit: T }>>('rowTpl');
  /**
   * Optional card layout template. When provided and the active view mode
   * is `'cards'`, rows are rendered using this template instead of the table.
   * The implicit context is the row object, identical to `#rowTpl`:
   *
   *   <ng-template #cardTpl let-row>
   *     <div class="card">{{ row.name }}</div>
   *   </ng-template>
   */
  protected readonly cardTpl =
    contentChild<TemplateRef<{ $implicit: T }>>('cardTpl');
  private readonly wrapRef = viewChild<ElementRef<HTMLElement>>('tableWrap');

  /**
   * Effective mode — reads from the injected ViewModeProvider when present;
   * falls back to 'table' (and hides the toggle) when absent or when
   * no #cardTpl is provided.
   */
  protected readonly effectiveMode = computed<ViewMode>(() => {
    console.log(this.cardTpl())
    console.log(this.viewModeHost)
    if (!this.viewModeHost) {
      if (!this.cardTpl()) return 'table';
      return 'cards';
    } 
    return this.viewModeHost.mode();
  });

  // ----- effective state: explicit inputs override the store/providers ---

  protected readonly rows = computed(
    () => this.items() ?? this.store?.items() ?? [],
  );
  protected readonly listStatus = computed(
    () => this.status() ?? this.store?.status() ?? 'loading',
  );
  protected readonly pager = computed(
    () => this.pagination() ?? this.store?.pagination() ?? null,
  );
  /** Only full pagination has a from/to/total range to show in the footer. */
  protected readonly fullPager = computed(() => {
    const p = this.pager();
    return p?.mode === 'full' ? p : null;
  });
  protected readonly error = computed(
    () => this.errorMessage() ?? this.store?.errorMessage() ?? null,
  );
  protected readonly busy = computed(
    () => this.fetching() || (this.store?.fetching() ?? false),
  );

  /**
   * The empty-state view to render when there are no rows. Picks the page's
   * `filtered` vs `empty` config off the store's query and fills in defaults
   * for whichever applies — so a configured table gets its rich copy/buttons
   * and an unconfigured one still gets a "No data" box and, when a search or
   * filter is active, a "No results" + reset card. `null` keeps the legacy
   * bare line (standalone tables without a store).
   */
  protected readonly emptyView = computed<EmptyStateView | null>(() => {
    const store = this.store;
    const filtered = store?.filtered() ?? false;
    const config = this.emptyStateConfig;
    if (!config && !store) return null; // standalone, no context → bare line

    if (filtered) {
      const base = config?.filtered;
      return {
        badgeKey: base?.badgeKey ?? 'table.filteredView',
        badgeIcon: base?.badgeIcon ?? 'search',
        badgeTone: base?.badgeTone ?? 'brand',
        titleKey: base?.titleKey ?? 'table.noResults',
        descriptionKey: base?.descriptionKey ?? 'table.noResultsHint',
        illustration: base?.illustration ?? 'search',
        actions: this.allowed(
          base?.actions ?? [
            {
              labelKey: 'table.reset',
              icon: 'refresh',
              variant: 'primary',
              run: () => store?.reset(),
            },
          ],
        ),
      };
    }
    const base = config?.empty;
    return {
      badgeKey: base?.badgeKey,
      badgeIcon: base?.badgeIcon,
      badgeTone: base?.badgeTone,
      titleKey: base?.titleKey ?? 'common.empty',
      descriptionKey: base?.descriptionKey,
      illustration: base?.illustration ?? 'box',
      actions: this.allowed(base?.actions),
    };
  });

  /** Drop empty-state buttons the user lacks the permission for. */
  private allowed(
    actions: EmptyStateView['actions'],
  ): EmptyStateView['actions'] {
    return actions?.filter(
      (action) => !action.perm || this.perms.has(action.perm),
    );
  }

  protected readonly cols = computed(
    () => this.columns() ?? this.headerKeys?.columns ?? [],
  );
  protected readonly hidden = computed(
    () => this.hiddenKeys() ?? this.headerKeys?.hidden() ?? [],
  );

  // ----- totals footer (optional) -----------------------------------------

  /**
   * Totals `<tfoot>` shows only when a `[totals]` map is bound AND at least
   * one VISIBLE column is `summable`. Empty otherwise → no footer rendered.
   */
  protected readonly showTotals = computed(() => {
    const totals = this.totals();
    if (!totals) return false;
    const hidden = this.hiddenSet();
    return this.cols().some(
      (column) => column.summable && !hidden.has(column.key),
    );
  });

  /**
   * The footer cells, parallel to the VISIBLE data columns: the bound total
   * for a summable column, the localized "Total" label in the first cell, and
   * blank elsewhere. The leading utility cells (handle/checkbox) get one
   * spanning cell so the totals line up under their columns.
   */
  protected readonly totalsCells = computed<
    readonly { value: string; key: string }[]
  >(() => {
    const totals = this.totals() ?? {};
    const hidden = this.hiddenSet();
    const visible = this.cols().filter((column) => !hidden.has(column.key));
    let labelPlaced = false;
    return visible.map((column) => {
      if (column.summable && totals[column.key] !== undefined) {
        labelPlaced = true;
        return { key: column.key, value: String(totals[column.key]) };
      }
      // The first non-summable cell carries the "Total" label.
      if (!labelPlaced) {
        labelPlaced = true;
        return { key: column.key, value: '__total_label__' };
      }
      return { key: column.key, value: '' };
    });
  });
  protected readonly isSelectable = computed(
    () => this.selectable() ?? !!this.bulkActions,
  );
  protected readonly canReorder = computed(
    () => this.reorderable() ?? !!this.reorderHost,
  );
  protected readonly rowKey = computed<(row: T) => unknown>(() => {
    const bound = this.trackBy();
    if (bound) return bound;
    const host = this.bulkActions;
    return host ? (row) => host.trackBy(row) : (row) => row;
  });

  // ----- layout state -----------------------------------------------------

  /** Specified column widths exceed the card — measured, not flagged. */
  protected readonly overflowsX = signal(false);

  private readonly hiddenSet = computed(() => new Set(this.hidden()));
  private readonly hasFixedColumns = computed(() =>
    this.cols().some((column) => column.fixed),
  );

  /** Drag-handle + checkbox cells rendered before the data columns. */
  private readonly leadingCells = computed(
    () => (this.canReorder() ? 1 : 0) + (this.isSelectable() ? 1 : 0),
  );

  /** Loader colspan: VISIBLE columns plus the utility columns. */
  protected readonly colCount = computed(() => {
    const hidden = this.hiddenSet();
    return (
      this.cols().filter((column) => !hidden.has(column.key)).length +
      this.leadingCells()
    );
  });

  /**
   * Sticky cells carry their own bg/border — the row's stay behind. The
   * top offset is the page header's live height (--page-header-h, set by
   * PageHeader), so the table header stacks below it, not under it.
   * While the table overflows horizontally, the wrapper is a scroll
   * container and CSS vertical sticky cannot work — drop the classes
   * cleanly instead of rendering a glitched half-stick.
   */
  protected readonly stickyClasses = computed(() =>
    this.stickyHeader() && !this.overflowsX() ? 'sticky   z-10' : '',
  );

  constructor() {
    this.trackHorizontalOverflow();
    this.applyColumnLayoutAfterRender();
    this.togglePinnedDividerOnScroll();
    this.emulateStickyHeaderWhileOverflowing();
  }

  // ----- DOM effects --------------------------------------------------------

  /**
   * ResizeObserver on the wrapper + table: flips overflowsX only on real
   * transitions (card resize, columns change) — no scroll listeners.
   */
  private trackHorizontalOverflow(): void {
    afterRenderEffect((onCleanup) => {
      const wrap = this.wrapRef()?.nativeElement;
      if (!wrap) return;
      const measure = () => {
        const overflowing = wrap.scrollWidth > wrap.clientWidth + 1;
        if (overflowing !== this.overflowsX()) this.overflowsX.set(overflowing);
      };
      const observer = new ResizeObserver(measure);
      observer.observe(wrap);
      const table = wrap.querySelector('table');
      if (table) observer.observe(table);
      onCleanup(() => observer.disconnect());
    });
  }

  /**
   * Column layout pass (visibility + pinning): body cells come from the
   * projected row template, so both are post-render DOM patches — hide
   * first (hidden cells then measure 0), stack the cumulative inline-start
   * offsets, patch the flagged cells. Re-runs only when the rows/columns/
   * hidden set actually change.
   */
  private applyColumnLayoutAfterRender(): void {
    afterRenderEffect(() => {
      this.rows();
      const columns = this.cols();
      const leading = this.leadingCells();
      const hidden = this.hiddenSet();
      const table =
        this.wrapRef()?.nativeElement.querySelector<HTMLTableElement>('table');
      if (!table) return;
      applyColumnLayout(table, columns, leading, hidden);
    });
  }

  /**
   * Pinned-block divider only while actually pinned: a marker class on
   * the wrapper, toggled from its own scroll position (direct DOM, no
   * change detection — Math.abs because scrollLeft is negative in RTL).
   */
  private togglePinnedDividerOnScroll(): void {
    afterRenderEffect((onCleanup) => {
      const wrap = this.wrapRef()?.nativeElement;
      if (!wrap || !this.hasFixedColumns()) return;
      const onScroll = () =>
        wrap.classList.toggle(
          'table-x-scrolled',
          Math.abs(wrap.scrollLeft) > 1,
        );
      onScroll();
      wrap.addEventListener('scroll', onScroll, { passive: true });
      onCleanup(() => wrap.removeEventListener('scroll', onScroll));
    });
  }

  /**
   * Sticky header WHILE horizontally scrollable: the overflow wrapper
   * owns CSS sticky in both axes, so vertical pinning is emulated — the
   * header row is translated by the scrolled overshoot (rAF-throttled,
   * transform-only → compositor-friendly). The pure-CSS stickyClasses
   * path covers the non-overflowing case.
   */
  private emulateStickyHeaderWhileOverflowing(): void {
    afterRenderEffect((onCleanup) => {
      const wrap = this.wrapRef()?.nativeElement;
      const table = wrap?.querySelector<HTMLTableElement>('table') ?? null;
      const headRow = table?.tHead?.rows[0] ?? null;
      if (
        !wrap ||
        !table ||
        !headRow ||
        !this.stickyHeader() ||
        !this.overflowsX()
      )
        return;
    });
  }

  // ----- multi select -------------------------------------------------------

  /** Selection read, host-aware: the provider's signal wins when present. */
  private selected(): readonly T[] {
    return this.bulkActions ? this.bulkActions.selection() : this.selection();
  }

  private setSelected(update: (current: readonly T[]) => readonly T[]): void {
    if (this.bulkActions) this.bulkActions.selection.update(update);
    else this.selection.update(update);
  }

  private readonly selectedKeys = computed(() => {
    const key = this.rowKey();
    return new Set(this.selected().map((row) => key(row)));
  });

  /** Every row of the CURRENT page is selected — header checkbox state. */
  protected readonly allSelected = computed(() => {
    const rows = this.rows();
    if (rows.length === 0) return false;
    const key = this.rowKey();
    const keys = this.selectedKeys();
    return rows.every((row) => keys.has(key(row)));
  });

  protected isSelected(row: T): boolean {
    return this.selectedKeys().has(this.rowKey()(row));
  }

  /**
   * Build the template context passed to each `#cardTpl` instance.
   * The parent owns the entire card container — no wrapper is added by the
   * component itself. Context shape:
   *
   *   <ng-template #cardTpl let-row let-selected="selected"
   *                          let-toggle="toggle" let-click="click">
   *     <div class="card" [class.ring-2]="selected"
   *          (click)="click()">
   *       <sa-selection [checked]="selected" (change)="toggle()" />
   *       {{ row.name }}
   *     </div>
   *   </ng-template>
   */
  protected cardContext(row: T): {
    $implicit: T;
    selected: boolean;
    selectable: boolean;
    toggle: () => void;
    click: () => void;
  } {
    return {
      $implicit: row,
      selected: this.isSelected(row),
      selectable: this.isSelectable(),
      toggle: () => this.toggleRow(row),
      click: () => this.onRowClick(row),
    };
  }

  protected toggleRow(row: T): void {
    const key = this.rowKey();
    const rowId = key(row);
    this.setSelected((selection) =>
      this.selectedKeys().has(rowId)
        ? selection.filter((r) => key(r) !== rowId)
        : [...selection, row],
    );
  }

  /** Toggle the current page's rows; selections from other pages stay. */
  protected toggleAll(): void {
    const key = this.rowKey();
    const pageKeys = new Set(this.rows().map((row) => key(row)));
    if (this.allSelected()) {
      this.setSelected((selection) =>
        selection.filter((row) => !pageKeys.has(key(row))),
      );
    } else {
      const selectedKeys = this.selectedKeys();
      this.setSelected((selection) => [
        ...selection,
        ...this.rows().filter((row) => !selectedKeys.has(key(row))),
      ]);
    }
  }

  // ----- handlers -----------------------------------------------------------

  /**
   * Pin the row's cell widths inline BEFORE the drag clone is taken — the
   * preview is detached from the table and would collapse without them.
   */
  protected lockRowWidths(event: Event): void {
    const row = (event.currentTarget as HTMLElement).closest('tr');
    if (!row) return;
    for (const cell of Array.from(row.cells)) {
      cell.style.width = `${cell.getBoundingClientRect().width}px`;
    }
    // Clip the preview to the table's visible region (computed at grab):
    // a horizontally-overflowing row keeps its full layout but only the
    // part the user actually sees drags along — nothing escapes the page.
    // -24px default keeps the drop shadow on non-clipped sides.
    const wrap = this.wrapRef()?.nativeElement;
    if (wrap) {
      const rowRect = row.getBoundingClientRect();
      const wrapRect = wrap.getBoundingClientRect();
      const start = wrapRect.left - rowRect.left;
      const end = rowRect.right - wrapRect.right;
      row.style.setProperty('--pv-clip-left', `${start > 0 ? start : -24}px`);
      row.style.setProperty('--pv-clip-right', `${end > 0 ? end : -24}px`);
    }
  }

  protected unlockRowWidths(event: CdkDragEnd): void {
    const row = event.source.element.nativeElement as HTMLTableRowElement;
    row.style.removeProperty('--pv-clip-left');
    row.style.removeProperty('--pv-clip-right');
    for (const cell of Array.from(row.cells)) cell.style.width = '';
  }

  /** Row dropped: hand the new order to the host (staged) or the page. */
  protected onRowDrop(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    const rows = [...this.rows()];
    moveItemInArray(rows, event.previousIndex, event.currentIndex);
    if (this.reorderHost) {
      this.reorderHost.reorder(rows, this.rowKey()(rows[event.currentIndex]));
    } else {
      this.reorder.emit(rows);
    }
  }

  /** Staged (unsaved) position change — warning tint on the row. */
  protected isMoved(row: T): boolean {
    return !!this.reorderHost?.moved().has(this.rowKey()(row));
  }

  protected onRetry(): void {
    this.store?.reload();
    this.retry.emit();
  }

  /** Row clicked: run the configured `onRowClick` handler (if any) and emit the output. */
  protected onRowClick(row: T): void {
    this.rowClickHandler?.(row);
    this.rowClick.emit(row);
  }
}

/**
 * Per-cell layout pass (header + body): toggle hidden columns' display,
 * then pin flagged ones with cumulative inline-start offsets. Visibility
 * goes first so hidden cells measure 0 and drop out of the offsets.
 */
function applyColumnLayout(
  table: HTMLTableElement,
  columns: readonly TableColumn[],
  leadingCells: number,
  hidden: ReadonlySet<string>,
): void {
  const headRow = table.tHead?.rows[0];
  if (!headRow) return;

  const cellOffset = leadingCells;
  const cellCount = columns.length + cellOffset;
  const rows = [headRow, ...Array.from(table.tBodies[0]?.rows ?? [])];
  const dataRows = rows.filter((row) => row.cells.length >= cellCount); // skips spanning rows (line loader)

  for (const row of dataRows) {
    columns.forEach((column, i) => {
      row.cells[i + cellOffset].style.display = hidden.has(column.key)
        ? 'none'
        : '';
    });
  }

  // The utility columns (handle/checkbox) pin first (only when something
  // else is pinned); visible flagged columns stack after them.
  const targets: { index: number; start: number }[] = [];
  let offset = 0;
  const measure = (index: number) =>
    headRow.cells[index]?.getBoundingClientRect().width ?? 0;
  const hasFixed = columns.some(
    (column) => column.fixed && !hidden.has(column.key),
  );

  if (hasFixed) {
    for (let index = 0; index < leadingCells; index++) {
      targets.push({ index, start: offset });
      offset += measure(index);
    }
  }
  columns.forEach((column, i) => {
    if (!column.fixed || hidden.has(column.key)) return;
    const index = i + cellOffset;
    targets.push({ index, start: offset });
    offset += measure(index);
  });

  const byIndex = new Map(targets.map((target) => [target.index, target]));
  const last = targets[targets.length - 1];
  for (const row of dataRows) {
    for (let index = 0; index < cellCount; index++) {
      // Toggling (not just adding) clears pinning when a column is hidden
      // or unflagged between passes.
      const cell = row.cells[index];
      const target = byIndex.get(index);
      cell.classList.toggle('col-fixed', !!target);
      // The pinned block's end edge carries the divider to the scrolling cells.
      cell.classList.toggle('col-fixed-end', !!target && target === last);
      cell.style.insetInlineStart = target ? `${target.start}px` : '';
    }
  }
}
