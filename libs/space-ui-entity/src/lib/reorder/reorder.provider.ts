import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  Injector,
  Provider,
  Signal,
  WritableSignal,
  computed,
  effect,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Observable, isObservable } from 'rxjs';

import { provideToolbarItem } from '../toolbar/toolbar-items-provider';
import { TooltipDirective, Icon, Btn } from '@space-ui/ui';
import { injectDataTable } from '../data-table-token';

/**
 * Row-reorder capability: rows become draggable by their grip handle
 * (vertical axis only). Drops STAGE the new order in the store — moved
 * rows show a warning tint — and the contributed toolbar button commits
 * the displayed order through the page's `onReorder`. The host owns the
 * whole save lifecycle: progress on the button while the request runs,
 * staged state cleared on success, kept on error.
 *
 * Standalone DataTable usage (no providers) doesn't need any of this —
 * bind `[reorderable]="true"` and handle the `(reorder)` output instead.
 */
export interface ReorderHost<T = unknown> {
  /** trackBy keys of rows moved since the last save — row tint + button. */
  readonly moved: WritableSignal<ReadonlySet<unknown>>;
  /** Commit request in flight — the save button shows progress. */
  readonly saving: WritableSignal<boolean>;
  /** Staged order awaiting save. */
  readonly dirty: Signal<boolean>;
  /** A drop happened: stage the new display order. */
  reorder(rows: readonly T[], movedKey: unknown): void;
  /** Commit the displayed order through the page's `onReorder`. */
  commit(): void;
}

export const ReorderProvider = new InjectionToken<ReorderHost>(
  'ReorderProvider',
);

/** What one list declares about row reordering. */
export interface ReorderConfig<T> {
  /**
   * Pushes the displayed order (rows in their NEW order) to the backend.
   * Return the request (Observable or Promise) — the host shows progress
   * on the save button while it runs and clears the staged state when it
   * completes (kept on error, so the user can retry). Runs in the page's
   * injection context on EVERY call, so `inject()` works directly inside.
   */
  onReorder: (
    rows: readonly T[],
  ) => Observable<unknown> | Promise<unknown> | void;
}

/** The capability's toolbar control: commit the staged order (dirty only). */
@Component({
  selector: 'app-reorder-item',
  host: { class: 'contents' },
  imports: [TranslocoDirective, Btn, TooltipDirective],
  template: `
    <ng-container *transloco="let t">
      @if (host.dirty() || host.saving()) {
        <sa-btn
          icon="check" variant="edge"
          [saTooltip]="t('table.saveOrder')"
          [loading]="host.saving()"
          [attr.aria-label]="t('table.saveOrder')"
          (click)="host.commit()"
        >
        </sa-btn>
      }
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReorderItem {
  protected readonly host = inject(ReorderProvider);
}

/**
 * Declare row reordering entirely in `providers` (requires the list
 * store — drops stage into `store.items`). Used via the `reorder` key of
 * `provideDataTable`:
 *
 *   provideDataTable({ …, reorder: { onReorder: (rows) => inject(Api).saveOrder(rows) } })
 */
export function provideReorder<T>(config: ReorderConfig<T>): Provider[] {
  return [
    provideToolbarItem(ReorderItem, 30),
    {
      provide: ReorderProvider,
      useFactory: () => {
        const injector = inject(Injector);
        const store = injectDataTable<T>();
        const moved = signal<ReadonlySet<unknown>>(new Set());
        const saving = signal(false);

        // Any fetch (refresh, page, search, filters) replaces the rows —
        // the staged order and its row tints are gone with them.
        effect(() => {
          if (store.fetching()) moved.set(new Set());
        });

        const done = () => {
          moved.set(new Set());
          saving.set(false);
        };
        const fail = () => saving.set(false);

        const host: ReorderHost<T> = {
          moved,
          saving,
          dirty: computed(() => moved().size > 0),
          reorder: (rows, movedKey) => {
            store.items.set([...rows]);
            moved.update((keys) => new Set(keys).add(movedKey));
          },
          commit: () => {
            if (saving()) return;
            const request = runInInjectionContext(injector, () =>
              config.onReorder(store.items()),
            );
            if (request instanceof Promise) {
              saving.set(true);
              request.then(done, fail);
            } else if (isObservable(request)) {
              saving.set(true);
              request.subscribe({ complete: done, error: fail });
            } else {
              done(); // synchronous onReorder — nothing to wait for
            }
          },
        };
        return host;
      },
    },
  ];
}
