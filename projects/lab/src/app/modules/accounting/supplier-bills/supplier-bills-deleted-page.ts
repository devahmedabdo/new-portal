import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { SupplierRef, supplierOf } from '../../suppliers/data-access/suppliers.models';
import { SupplierBillsApi } from './data-access/supplier-bills.api';
import { SupplierBillRow } from './data-access/supplier-bills.models';

/**
 * Deleted supplier bills (`/supplier-bills/deleted`). A bill was deleted only
 * with no payments on it, so restoring one brings back a debt with nothing paid.
 */
@Component({
  selector: 'app-supplier-bills-deleted-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, RouterLink, Toolbar, DataTable, Btn, HasPermDirective, MoneyPipe],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true">
        <app-toolbar>
          <sa-btn toolbar-end variant="edge" icon="arrow-left" [routerLink]="['/supplier-bills']">
            {{ t('lis.supplierBills.title') }}
          </sa-btn>
        </app-toolbar>

        <ng-template #rowTpl let-row>
          <td class="font-mono text-xs text-ink-secondary">{{ row.code }}</td>
          <td class="text-ink">{{ supplierOf(row)?.name ?? '—' }}</td>
          <td class="text-ink-secondary">{{ row.billDate | date: 'mediumDate' : 'UTC' }}</td>
          <td class="tabular-nums text-ink">{{ row.amount | money }}</td>
          <td>
            <sa-btn *appHasPerm="PERM.supplierBillsRestore" icon="reload" variant="edge"
              (clicked)="restore(row)" data-restore>
              {{ t('lis.supplierBills.restore') }}
            </sa-btn>
          </td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
  providers: [
    ...provideModal(),
    provideDataTable<SupplierBillRow>({
      fetch: (query) => inject(SupplierBillsApi).deleted(query),
      headerKeys: [
        { key: 'code', labelKey: 'lis.supplierBills.fields.code', fixed: true },
        { key: 'supplier', labelKey: 'lis.supplierBills.fields.supplier' },
        { key: 'billDate', labelKey: 'lis.supplierBills.fields.billDate' },
        { key: 'amount', labelKey: 'lis.supplierBills.fields.amount' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'lis.supplierBills.searchPlaceholder' },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.supplierBills.deletedEmptyTitle',
          descriptionKey: 'lis.supplierBills.deletedEmptyHint',
        },
        filtered: { titleKey: 'lis.supplierBills.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
})
export class SupplierBillsDeletedPage {
  protected readonly PERM = PERM;

  private readonly api = inject(SupplierBillsApi);
  private readonly store = injectDataTable<SupplierBillRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected supplierOf(row: SupplierBillRow): SupplierRef | null {
    return supplierOf(row.supplier as SupplierRef);
  }

  protected restore(row: SupplierBillRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.supplierBills.restoreTitle',
        messageKey: 'lis.supplierBills.restoreMessage',
        color: 'success',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('lis.supplierBills.restored'), type: 'success' });
        this.store.revalidate();
      });
  }
}
