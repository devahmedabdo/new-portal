import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { SuppliersApi } from './data-access/suppliers.api';
import { SupplierRow } from './data-access/suppliers.models';

/**
 * Deleted suppliers (`/suppliers/deleted`) — the restore queue.
 *
 * A deleted supplier releases its name and VAT number, so a restore is refused
 * (422 at `name` / `taxNumber`) when a live supplier has taken either since.
 * The confirm keeps the dialog open on the server's reason rather than closing
 * as though it had worked.
 */
@Component({
  selector: 'app-suppliers-deleted-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Toolbar, DataTable, Btn, HasPermDirective, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true">
        <app-toolbar>
          <sa-btn toolbar-end variant="edge" icon="arrow-left" [routerLink]="['/suppliers']">
            {{ t('lis.suppliers.title') }}
          </sa-btn>
        </app-toolbar>

        <ng-template #rowTpl let-row>
          <td class="font-mono text-xs text-ink-secondary">{{ row.code }}</td>
          <td>
            <div class="font-medium text-ink" data-row-name>{{ row.name }}</div>
            @if (row.contactPerson) {
              <div class="text-xs text-ink-secondary">{{ row.contactPerson }}</div>
            }
          </td>
          <td class="font-mono text-xs text-ink-secondary">{{ row.taxNumber || '—' }}</td>
          <td class="whitespace-nowrap text-ink-secondary">
            {{ row.deletedAt ? (row.deletedAt | date: 'short') : '—' }}
          </td>
          <td>
            <sa-btn *appHasPerm="PERM.suppliersRestore" icon="reload" variant="edge"
              (clicked)="restore(row)" data-restore>
              {{ t('common.restore') }}
            </sa-btn>
          </td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
  providers: [
    ...provideModal(),
    provideDataTable<SupplierRow>({
      fetch: (query) => inject(SuppliersApi).deleted(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.suppliers.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.suppliers.fields.name' },
        { key: 'taxNumber', labelKey: 'lis.suppliers.fields.taxNumber', hideable: true },
        { key: 'deletedAt', labelKey: 'lis.common.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.suppliers.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.suppliers.deletedEmptyTitle',
          descriptionKey: 'lis.suppliers.deletedEmptyHint',
        },
        filtered: {
          titleKey: 'lis.suppliers.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SuppliersDeletedPage {
  protected readonly PERM = PERM;

  private readonly api = inject(SuppliersApi);
  private readonly store = injectDataTable<SupplierRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  /** Back into the directory — unless a live supplier has its name or VAT number now. */
  protected restore(row: SupplierRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.suppliers.restoreTitle',
        messageKey: 'lis.suppliers.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('lis.suppliers.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
