import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Badge, Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { ExpensesApi } from '../data-access/accounting.api';
import { ExpenseRow } from '../data-access/accounting.models';

/**
 * Deleted expenses (`/expenses/deleted`) — API guide section 6.5.
 *
 * A restore puts the expense back into its day's figures, so a CLOSED day
 * refuses it like any other change: the confirm keeps the dialog open and shows
 * the server's reason, rather than closing as though it had worked.
 */
@Component({
  selector: 'app-expenses-deleted-page',
  templateUrl: './expenses-deleted-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    HasPermDirective,
    DatePipe,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ExpenseRow>({
      fetch: (query) => inject(ExpensesApi).deleted(query),

      headerKeys: [
        { key: 'expenseDate', labelKey: 'lis.expenses.fields.date', fixed: true },
        { key: 'code', labelKey: 'lis.expenses.fields.code' },
        { key: 'category', labelKey: 'lis.expenses.fields.category' },
        { key: 'amount', labelKey: 'lis.expenses.fields.amount' },
        { key: 'method', labelKey: 'lis.expenses.fields.method' },
        { key: 'payee', labelKey: 'lis.expenses.fields.payee', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.expenses.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.expenses.deletedEmptyTitle',
          descriptionKey: 'lis.expenses.deletedEmptyHint',
        },
        filtered: {
          titleKey: 'lis.expenses.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ExpensesDeletedPage {
  protected readonly PERM = PERM;

  private readonly api = inject(ExpensesApi);
  private readonly store = injectDataTable<ExpenseRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected categoryName(row: ExpenseRow): string {
    return typeof row.category === 'string' ? '—' : (row.category?.name ?? '—');
  }

  /** Back into the list and into its day's figures — unless that day is closed. */
  protected restore(row: ExpenseRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.expenses.restoreTitle',
        messageKey: 'lis.expenses.restoreMessage',
        color: 'success',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'circle-check',
          message: this.transloco.translate('lis.expenses.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
