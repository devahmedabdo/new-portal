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
import { LabParametersApi } from '../data-access/test-catalog.api';
import { LabParameterRow } from '../data-access/test-catalog.models';

/**
 * Deleted parameters (`/lab-parameters/deleted`) — the restore queue.
 *
 * A parameter is shared: every analysis that measures it points at this one
 * record, and so do its reference intervals, its formula and whatever it is
 * called on a report. Deleted by mistake, what comes back must be the SAME
 * record — a new one with the same name is a different id, and nothing that
 * pointed at the old one follows it.
 *
 * Narrowed to `status === 'deleted'` on the way in, as the analyses screen is.
 */
@Component({
  selector: 'app-deleted-parameters-page',
  templateUrl: './deleted-parameters-page.html',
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
    provideDataTable<LabParameterRow>({
      fetch: (query) =>
        inject(LabParametersApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'lis.parameters.fields.name', fixed: true },
        { key: 'code', labelKey: 'lis.parameters.fields.code' },
        { key: 'unit', labelKey: 'lis.parameters.fields.unit' },
        { key: 'deletedAt', labelKey: 'lis.common.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.parameters.searchPlaceholder' },

      bulkActions: {
        actions: [
          {
            id: 'restore',
            labelKey: 'common.restore',
            icon: 'reload',
            perm: PERM.labParametersRestore,
          },
          {
            id: 'purge',
            labelKey: 'common.deleteForever',
            icon: 'delete',
            danger: true,
            perm: PERM.labParametersHardDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(LabParametersApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<LabParameterRow>();
          const purging = action.id === 'purge';

          void confirm
            .ask({
              titleKey: purging ? 'lis.parameters.purgeTitle' : 'lis.parameters.restoreTitle',
              messageKey: purging ? 'lis.parameters.purgeMessage' : 'lis.parameters.restoreMessage',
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
                message: transloco.translate(purging ? 'lis.parameters.purged' : 'lis.parameters.restored'),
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
          descriptionKey: 'lis.parameters.noDeletedHint',
        },
        filtered: {
          titleKey: 'lis.parameters.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedParametersPage {
  protected readonly PERM = PERM;

  private readonly api = inject(LabParametersApi);
  private readonly store = injectDataTable<LabParameterRow>();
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
        titleKey: 'lis.parameters.purgeTitle',
        messageKey: 'lis.parameters.purgeMessage',
        color: 'error',
        confirmKey: 'common.deleteForever',
        action: () => this.api.hardDelete(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.parameters.purged'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  protected restore(row: LabParameterRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.parameters.restoreTitle',
        messageKey: 'lis.parameters.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('lis.parameters.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
