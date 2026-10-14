import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Btn, ToastService, TooltipDirective } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { forkJoin, map } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { TestDefinitionsApi } from '../data-access/test-catalog.api';
import { TestDefinitionRow } from '../data-access/test-catalog.models';

/**
 * Deleted analyses (`/test-definitions/deleted`) — the restore queue.
 *
 * An analysis is soft-deleted: it leaves the catalogue, and everything hanging
 * off it — its parameters, their reference intervals, its interpretation rules,
 * its price on every list — stays exactly where it was. Rebuilding one from
 * memory means rebuilding all of that, so the restore is the whole point.
 *
 * Narrowed to `status === 'deleted'` on the way in: the endpoint is supposed to
 * return only those, and a live analysis under a "restore" heading would be
 * actively misleading.
 */
@Component({
  selector: 'app-deleted-tests-page',
  templateUrl: './deleted-tests-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    Btn,
    TooltipDirective,
    HasPermDirective,
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TestDefinitionRow>({
      fetch: (query) =>
        inject(TestDefinitionsApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'lis.tests.fields.name', fixed: true },
        { key: 'code', labelKey: 'lis.tests.fields.code' },
        { key: 'sampleType', labelKey: 'lis.tests.fields.sampleType' },
        { key: 'deletedAt', labelKey: 'lis.common.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.tests.searchPlaceholder' },

      bulkActions: {
        actions: [
          {
            id: 'restore',
            labelKey: 'common.restore',
            icon: 'reload',
            perm: PERM.testDefinitionsRestore,
          },
          {
            id: 'purge',
            labelKey: 'common.deleteForever',
            icon: 'delete',
            danger: true,
            perm: PERM.testDefinitionsHardDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(TestDefinitionsApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<TestDefinitionRow>();
          const purging = action.id === 'purge';

          void confirm
            .ask({
              titleKey: purging ? 'lis.tests.purgeTitle' : 'lis.tests.restoreTitle',
              messageKey: purging ? 'lis.tests.purgeMessage' : 'lis.tests.restoreMessage',
              color: purging ? 'error' : 'success',
              confirmKey: purging ? 'common.deleteForever' : 'common.restore',
              // No bulk endpoint on either side — one call per row, held
              // together so the dialog waits on all of them and stays open on
              // the one that refused.
              action: () =>
                forkJoin(
                  rows.map((row) =>
                    purging ? api.hardDelete(row._id) : api.restore(row._id),
                  ),
                ),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: purging ? 'delete' : 'reload',
                message: transloco.translate(purging ? 'lis.tests.purged' : 'lis.tests.restored'),
                type: purging ? 'error' : 'success',
              });
              store.revalidate();
            });
        },
      },


      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.common.noDeletedTitle',
          descriptionKey: 'lis.tests.noDeletedHint',
        },
        filtered: {
          titleKey: 'lis.tests.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedTestsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TestDefinitionsApi);
  private readonly store = injectDataTable<TestDefinitionRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  /**
   * Gone for good. Offered here and nowhere else: a row is soft-deleted from
   * its own list, and this is where somebody decides it is never coming back —
   * which is also the only way the code it holds is freed.
   */
  protected purge(row: { _id: string }): void {
    void this.confirm
      .ask({
        titleKey: 'lis.tests.purgeTitle',
        messageKey: 'lis.tests.purgeMessage',
        color: 'error',
        confirmKey: 'common.deleteForever',
        action: () => this.api.hardDelete(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.tests.purged'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  protected restore(row: TestDefinitionRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.tests.restoreTitle',
        messageKey: 'lis.tests.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('lis.tests.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
