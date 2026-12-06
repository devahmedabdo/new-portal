import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { forkJoin, map } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { ReportTemplatesApi } from '../data-access/reports.api';
import { ReportTemplateRow } from '../data-access/reports.models';

/**
 * Deleted report designs (`/report-templates/deleted`) — the restore queue.
 *
 * A design is soft-deleted from its list, and a test it printed prints with the
 * default meanwhile. Restoring it puts back the very design, the tests it
 * printed included. The API has no permanent delete for a design, so there is
 * none here.
 */
@Component({
  selector: 'app-deleted-report-templates-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Toolbar, DataTable, Btn, HasPermDirective, DatePipe, LocalizedPipe],
  providers: [
    ...provideModal(),
    provideDataTable<ReportTemplateRow>({
      fetch: (query) =>
        inject(ReportTemplatesApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'lis.reportTemplates.fields.name', fixed: true },
        { key: 'deletedAt', labelKey: 'lis.common.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.reportTemplates.searchPlaceholder' },

      bulkActions: {
        actions: [
          { id: 'restore', labelKey: 'common.restore', icon: 'reload', perm: PERM.reportTemplatesRestore },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(ReportTemplatesApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<ReportTemplateRow>();

          void confirm
            .ask({
              titleKey: 'lis.reportTemplates.restoreTitle',
              messageKey: 'lis.reportTemplates.restoreMessage',
              color: 'success',
              confirmKey: 'common.restore',
              action: () => forkJoin(rows.map((row) => api.restore(row._id))),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'reload',
                message: transloco.translate('lis.reportTemplates.restored'),
                type: 'success',
              });
              store.revalidate();
            });
        },
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.common.noDeletedTitle',
          descriptionKey: 'lis.reportTemplates.noDeletedHint',
        },
        filtered: {
          titleKey: 'lis.reportTemplates.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true">
        <app-toolbar>
          <sa-btn toolbar-end variant="edge" icon="arrow-left" [routerLink]="['/report-templates']">
            {{ t('lis.reportTemplates.title') }}
          </sa-btn>
        </app-toolbar>

        <ng-template #rowTpl let-row>
          <td class="px-4 py-3 text-ink">{{ row.name | localized }}</td>
          <td class="px-4 py-3 text-ink-secondary">
            {{ row.deletedAt ? (row.deletedAt | date: 'short') : '—' }}
          </td>
          <td class="px-4 py-3">
            <sa-btn *appHasPerm="PERM.reportTemplatesRestore" variant="edge" color="success" icon="reload"
              (clicked)="restore(row)" data-restore>
              {{ t('common.restore') }}
            </sa-btn>
          </td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
})
export class DeletedReportTemplatesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(ReportTemplatesApi);
  private readonly store = injectDataTable<ReportTemplateRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected restore(row: ReportTemplateRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.reportTemplates.restoreTitle',
        messageKey: 'lis.reportTemplates.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('lis.reportTemplates.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
