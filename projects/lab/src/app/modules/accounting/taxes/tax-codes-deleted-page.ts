import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Badge, Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { TaxCodesApi } from '../data-access/accounting.api';
import { TaxCodeRow } from '../data-access/accounting.models';

/**
 * Deleted tax codes (`/taxes/deleted`) — API guide section 6.6.
 *
 * A restore is refused when a live code has taken the same code since; the
 * confirm keeps the dialog open on the server's reason rather than closing as
 * though it had worked.
 */
@Component({
  selector: 'app-tax-codes-deleted-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Toolbar, DataTable, Btn, Badge, HasPermDirective, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true">
        <app-toolbar>
          <sa-btn toolbar-end variant="edge" icon="arrow-left" [routerLink]="['/taxes']">
            {{ t('lis.taxes.title') }}
          </sa-btn>
        </app-toolbar>

        <ng-template #rowTpl let-row>
          <td class="font-mono text-xs text-ink">{{ row.code }}</td>
          <td class="text-ink">{{ row.name | localized }}</td>
          <td class="tabular-nums text-ink">{{ row.kind === 'standard' ? row.rate + '%' : '—' }}</td>
          <td>
            <sa-badge color="neutral">{{ t('lis.taxes.kind.' + row.kind) }}</sa-badge>
          </td>
          <td>
            <sa-btn *appHasPerm="PERM.taxCodesRestore" icon="reload" variant="edge"
              (clicked)="restore(row)" data-restore>
              {{ t('lis.taxes.restore') }}
            </sa-btn>
          </td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
  providers: [
    ...provideModal(),
    provideDataTable<TaxCodeRow>({
      fetch: (query) => inject(TaxCodesApi).deleted(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.taxes.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.taxes.fields.name' },
        { key: 'rate', labelKey: 'lis.taxes.fields.rate' },
        { key: 'kind', labelKey: 'lis.taxes.fields.kind' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.taxes.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.taxes.deletedEmptyTitle',
          descriptionKey: 'lis.taxes.deletedEmptyHint',
        },
        filtered: {
          titleKey: 'lis.taxes.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TaxCodesDeletedPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TaxCodesApi);
  private readonly store = injectDataTable<TaxCodeRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected restore(row: TaxCodeRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.taxes.restoreTitle',
        messageKey: 'lis.taxes.restoreMessage',
        color: 'success',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'circle-check',
          message: this.transloco.translate('lis.taxes.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
