import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { ExpenseCategoriesApi } from '../data-access/accounting.api';
import { ExpenseCategoryRow } from '../data-access/accounting.models';
import { ExpenseCategoryFormModal } from './expense-category-form-modal';

/**
 * Expense categories (`/expenses/categories`) — API guide section 6.5.
 *
 * The headings spending is filed and totalled under. Deleting one leaves the
 * expenses already under it untouched; retiring it keeps it out of new ones.
 */
@Component({
  selector: 'app-expense-categories-page',
  templateUrl: './expense-categories-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ExpenseCategoryRow>({
      fetch: (query) => inject(ExpenseCategoriesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.expenseCategories.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.expenseCategories.fields.name' },
        { key: 'description', labelKey: 'lis.expenseCategories.fields.description', hideable: true },
        { key: 'isActive', labelKey: 'lis.expenseCategories.fields.isActive' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.expenseCategories.searchPlaceholder' },
      filter: { active: true, columns: ['isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.expenseCategories.emptyTitle',
          descriptionKey: 'lis.expenseCategories.emptyHint',
          actions: [
            {
              labelKey: 'lis.expenseCategories.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.expensesCreate,
              run: () =>
                inject(ModalService).open(ExpenseCategoryFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.expenseCategories.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ExpenseCategoriesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(ExpenseCategoriesApi);
  private readonly store = injectDataTable<ExpenseCategoryRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit: `?category=new` or `?category=<id>`. */
  protected readonly categoryRoute = injectModalHost().bind({
    param: 'category',
    open: (value: unknown) => {
      const ref = this.modalService.open(ExpenseCategoryFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** Soft delete. The expenses already filed under it keep their heading. */
  protected remove(row: ExpenseCategoryRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.expenseCategories.deleteTitle',
        messageKey: 'lis.expenseCategories.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.expenseCategories.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
