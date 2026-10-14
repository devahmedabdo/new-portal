import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { Btn, ToastService, TooltipDirective } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { forkJoin, map } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TemplateTestsApi } from '../data-access/catalogue-templates.api';
import { TemplateTestRow } from '../data-access/catalogue-templates.models';

/**
 * Deleted catalogue analyses (`/catalogue/tests/deleted`) — the restore queue.
 *
 * A template analysis carries its parameters, their order, the sections a
 * report groups them under and its interpretation rules. Deleting one hides all
 * of that; restoring brings it back whole, which is why this screen exists
 * rather than a note saying to build it again.
 *
 * A laboratory that already IMPORTED the analysis keeps its own copy either
 * way — an import is a copy, so nothing here reaches a tenant.
 */
@Component({
  selector: 'app-deleted-template-tests-page',
  templateUrl: './deleted-template-tests-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    provideDataTable<TemplateTestRow>({
      fetch: (query) =>
        inject(TemplateTestsApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        { key: 'sampleType', labelKey: 'portal.catalogue.tests.fields.sampleType' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'deletedAt', labelKey: 'portal.catalogue.tests.fields.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.tests.searchPlaceholder' },

      bulkActions: {
        actions: [
          {
            id: 'restore',
            labelKey: 'common.restore',
            icon: 'reload',
            perm: PERM.catalogueRestore,
          },
          {
            id: 'purge',
            labelKey: 'common.deleteForever',
            icon: 'delete',
            danger: true,
            perm: PERM.catalogueHardDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(TemplateTestsApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<TemplateTestRow>();
          const purging = action.id === 'purge';

          void confirm
            .ask({
              titleKey: purging ? 'portal.catalogue.tests.purgeTitle' : 'portal.catalogue.tests.restoreTitle',
              messageKey: purging ? 'portal.catalogue.tests.purgeMessage' : 'portal.catalogue.tests.restoreMessage',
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
                message: transloco.translate(purging ? 'portal.catalogue.tests.purged' : 'portal.catalogue.tests.restored'),
                type: purging ? 'error' : 'success',
              });
              store.revalidate();
            });
        },
      },


      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.tests.noDeletedTitle',
          descriptionKey: 'portal.catalogue.tests.noDeletedHint',
        },
        filtered: {
          titleKey: 'portal.catalogue.tests.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedTemplateTestsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TemplateTestsApi);
  private readonly store = injectDataTable<TemplateTestRow>();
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
        titleKey: 'portal.catalogue.tests.purgeTitle',
        messageKey: 'portal.catalogue.tests.purgeMessage',
        color: 'error',
        confirmKey: 'common.deleteForever',
        action: () => this.api.hardDelete(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.tests.purged'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  protected restore(row: TemplateTestRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.tests.restoreTitle',
        messageKey: 'portal.catalogue.tests.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('portal.catalogue.tests.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
