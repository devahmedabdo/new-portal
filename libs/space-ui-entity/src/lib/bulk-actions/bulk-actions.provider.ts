import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  Injector,
  Provider,
  WritableSignal,
  computed,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
 
import { BulkActionsMenu } from './bulk-actions-menu'; 
import { PermissionsService } from '@space-core-permissions';
import { provideToolbarItem } from '../toolbar/toolbar-items-provider';

/**
 * A bulk operation offered on the selected rows. `value` is whatever
 * payload the declaring page hardcodes (e.g. `{ status: 1 }`) — it is
 * handed back untouched on pick, alongside the selection.
 */
export interface BulkAction<V = unknown> {
  id: string;
  /** Transloco key for the menu row. */
  labelKey: string;
  icon?: string;
  danger?: boolean;
  value?: V;
  /** Permission key gating this action (filtered out when not granted). */
  perm?: string;
}

/**
 * Row-selection capability a page provides to the list widgets. When
 * present, DataTable turns selectable automatically (checkbox column,
 * shared selection state) and the Toolbar shows the contributed
 * bulk-actions menu — no `[selectable]`/`[(selection)]`/
 * `<app-bulk-actions>` wiring.
 *
 * Declare it with `provideBulkActions(config)` (preferred); a component
 * with bespoke needs can still implement the interface itself and provide
 * `{ provide: BulkActionsProvider, useExisting: forwardRef(() => Page) }`.
 */
export interface BulkActionsHost<T = unknown> {
  readonly selection: WritableSignal<readonly T[]>;
  readonly actions: readonly BulkAction[];
  /** Row identity — keys the selection (and the table's row tracking). */
  trackBy(row: T): unknown;
  onAction(action: BulkAction, rows: readonly T[]): void;
}

export const BulkActionsProvider = new InjectionToken<BulkActionsHost>('BulkActionsProvider');

/** Everything one list declares about its bulk actions. */
export interface BulkActionsConfig<T> {
  /** The menu entries, permission-gated per action via `perm`. */
  actions: readonly BulkAction[];
  /** Row identity — keys the selection (and the table's row tracking). */
  trackBy: (row: T) => unknown;
  /**
   * Runs a picked action — the page's business (API fan-out, store
   * patches, clearing `host.selection` when done). Runs in the page's
   * injection context on EVERY call, so `inject()` works directly inside.
   */
  onAction: (action: BulkAction, rows: readonly T[], host: BulkActionsHost<T>) => void;
}

/**
 * The capability's toolbar control: the actions menu, self-served from the
 * host and permission-filtered. Contributed via provideToolbarItem — the
 * Toolbar renders it without knowing this capability exists.
 */
@Component({
  selector: 'app-bulk-actions-item',
  host: { class: 'contents' },
  imports: [BulkActionsMenu],
  template: `
    @if (actions().length) {
      <app-bulk-actions
        [actions]="actions()"
        [count]="count()"
        (action)="run($event)"
        (clear)="host.selection.set([])"
      />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BulkActionsItem {
  protected readonly host = inject(BulkActionsProvider);
  private readonly perms = inject(PermissionsService);

  /** Permission-filtered menu — nothing granted renders nothing. */
  protected readonly actions = computed(() =>
    this.host.actions.filter((a) => !a.perm || this.perms.hasAll([a.perm])),
  );
  protected readonly count = computed(() => this.host.selection().length);

  protected run(action: BulkAction): void {
    this.host.onAction(action, this.host.selection());
  }
}

/**
 * Declare a page's bulk-selection capability entirely in `providers` —
 * the selection signal lives in the provided host, not on the class, and
 * the actions menu is contributed to the page's Toolbar:
 *
 *   providers: [
 *     provideBulkActions<Row>({
 *       actions: [{ id: 'delete', perm: PERM.x, … }],
 *       trackBy: (row) => row.id,
 *       onAction: (action, rows, host) => { …inject(Api)… },
 *     }),
 *   ]
 */
export function provideBulkActions<T>(config: BulkActionsConfig<T>): Provider[] {
  return [
    provideToolbarItem(BulkActionsItem, 10),
    {
      provide: BulkActionsProvider,
      useFactory: () => {
        const injector = inject(Injector);
        const host: BulkActionsHost<T> = {
          selection: signal<readonly T[]>([]),
          actions: config.actions,
          trackBy: config.trackBy,
          onAction: (action, rows) =>
            runInInjectionContext(injector, () => config.onAction(action, rows, host)),
        };
        return host;
      },
    },
  ];
}
