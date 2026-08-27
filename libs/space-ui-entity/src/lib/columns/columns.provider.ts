import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  Provider,
  WritableSignal,
  inject,
  signal,
} from '@angular/core';

import { ColumnsMenu } from './columns-menu';
import { provideToolbarItem } from '../toolbar/toolbar-items-provider';

export interface TableColumn {
  key: string;
  /** Transloco key for the header label. */
  labelKey: string;
  sortable?: boolean;
  /** Extra classes for header + cells (e.g. width, alignment). */
  class?: string;
  /**
   * Pin at the inline start while scrolling horizontally. Several columns
   * can be fixed — they stack with cumulative offsets (the checkbox
   * column pins automatically when selection is on).
   */
  fixed?: boolean;
  /**
   * Column participates in the table's totals `<tfoot>` (and the export's
   * totals row). When any visible column is summable, DataTable renders the
   * totals footer from the page-provided `[totals]` map.
   */
  summable?: boolean;
  /** How a summable column's total reads — money vs. plain number. Default number. */
  sumFormat?: 'money' | 'number';
  /**
   * Show this column in the toolbar's column-visibility menu so the user can
   * hide/show it at runtime. Off by default — only flagged columns are
   * toggleable, and the menu icon appears only when at least one column opts
   * in (keeps always-needed columns out of reach + the table lean).
   */
  hideable?: boolean;
}

/**
 * Column-visibility capability a page provides to the list widgets. When
 * present, Toolbar renders the columns menu automatically and
 * DataTable sources its column defs + hidden set from here — no
 * `[columns]`/`[hiddenKeys]`/`<app-columns-menu>` wiring.
 *
 * Declare it with `provideColumns(columns)` (preferred); a component
 * with bespoke needs can still implement the interface itself and provide
 * `{ provide: ColumnsProvider, useExisting: forwardRef(() => Page) }`.
 */
export interface ColumnsHost {
  readonly columns: readonly TableColumn[];
  /** Runtime-hidden column keys — shared by the menu and the table. */
  readonly hidden: WritableSignal<readonly string[]>;
}

export const ColumnsProvider = new InjectionToken<ColumnsHost>('ColumnsProvider');

/**
 * The capability's toolbar control: the columns menu, self-served from the
 * host. Contributed via provideToolbarItem — the Toolbar renders it
 * without knowing this capability exists.
 */
@Component({
  selector: 'app-columns-item',
  host: { class: 'contents' },
  imports: [ColumnsMenu],
  template: `
    <app-columns-menu
      [columns]="host.columns"
      [hidden]="host.hidden()"
      (hiddenChange)="host.hidden.set($event)"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColumnsItem {
  protected readonly host = inject(ColumnsProvider);
}

/**
 * Declare a page's table columns entirely in `providers` — the hidden-keys
 * signal lives in the provided host, not on the class:
 *
 *   providers: [provideColumns([{ key: 'name', labelKey: 'x.name' }, …])]
 *
 * The DataTable always sources its column defs + hidden set from here. The
 * column-visibility menu (the "columns" toolbar icon) is contributed only when
 * at least one column is `hideable` — those are the only columns the menu
 * lists. No hideable columns → no icon.
 */
export function provideColumns(columns: readonly TableColumn[]): Provider[] {
  return [
    {
      provide: ColumnsProvider,
      useFactory: () => ({ columns, hidden: signal<readonly string[]>([]) }),
    },
    ...(columns.some((column) => column.hideable) ? [provideToolbarItem(ColumnsItem, 20)] : []),
  ];
}
