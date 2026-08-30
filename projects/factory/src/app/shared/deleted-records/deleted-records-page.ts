import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Type, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map, Observable } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ListQuery, Paginated } from '@space-core-http';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService } from '@space-ui/modal';
import { Btn, ToastService, TooltipDirective } from '@space-ui/ui';
import {
  DataTable,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space-ui-entity';

import { LocalizedText, ObjectId } from '../../core/models/erp.models';
import { PermKey } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../status-badge/status-badge';

/**
 * The shape every soft-deleted record with a code and a name shares.
 *
 * Inventory (units, categories, items, warehouses) and the HR organisation
 * records (departments, sections, positions, employees) all carry both, which
 * is exactly what a restore queue needs to show — so they share one screen
 * instead of a dozen near-identical ones.
 *
 * `name` is widened to accept a plain string because an employee's is one,
 * while every configuration record's is bilingual. `localize()` passes a string
 * through unchanged, so the same cell renders both.
 *
 * Users and roles deliberately do NOT reuse this: they are keyed by `username`
 * and have no code, so folding them in would mean a column that is blank half
 * the time.
 */
export interface DeletedRecordRow {
  _id: ObjectId;
  code?: string;
  name: LocalizedText | string;
  status?: string;
  deletedAt?: string | null;
}

/**
 * What a module contributes to the shared screen, via its route `data`.
 *
 * The crumbs and the title are NOT here — they come from `pageHead({ … })` on
 * the same route, which the shell renders. This carries only what the screen
 * cannot get from the router.
 */
export interface DeletedRecordsConfig {
  /** The module client — anything with `deleted()` and `restore()`. */
  api: Type<{
    deleted(query?: ListQuery): Observable<Paginated<DeletedRecordRow>>;
    restore(id: ObjectId): Observable<unknown>;
  }>;
  restorePerm: PermKey;
  restoredToastKey: string;
}

/** Read the config the route attached. */
function deletedConfig(): DeletedRecordsConfig {
  const config = inject(ActivatedRoute).snapshot.data['deleted'] as
    | DeletedRecordsConfig
    | undefined;
  if (!config) {
    throw new Error('[DeletedRecordsPage] route is missing its `data.deleted` config');
  }
  return config;
}

/**
 * The restore queue for any inventory module (`GET /<module>/deleted`).
 *
 * Nothing in the ERP is ever destroyed permanently — there is no hard-delete
 * endpoint and no `hard_delete` permission code — so a delete is always
 * recoverable and this is where it is recovered.
 *
 * Rows are narrowed to `status === 'deleted'` on the way in. The endpoint is
 * supposed to return only those, and when it does the filter is a no-op, but a
 * live record showing up under a "restore" heading would be actively
 * misleading.
 */
@Component({
  selector: 'app-deleted-records-page',
  templateUrl: './deleted-records-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    provideDataTable<DeletedRecordRow>({
      fetch: (query) =>
        inject(deletedConfig().api)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'deletedAt', labelKey: 'factory.common.fields.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.deleted.search' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.deleted.emptyTitle',
          descriptionKey: 'factory.deleted.emptyHint',
        },
        filtered: {
          titleKey: 'factory.deleted.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedRecordsPage {
  protected readonly config = deletedConfig();

  private readonly api = inject(this.config.api);
  private readonly store = injectDataTable<DeletedRecordRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected restore(row: DeletedRecordRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.deleted.restoreTitle',
        messageKey: 'factory.deleted.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
      })
      .then((ok) => {
        if (!ok) return;
        this.api
          .restore(row._id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(() => {
            this.toaster.show({
              icon: 'reload',
              message: this.transloco.translate(this.config.restoredToastKey),
              type: 'success',
            });
            this.store.revalidate();
          });
      });
  }
}
