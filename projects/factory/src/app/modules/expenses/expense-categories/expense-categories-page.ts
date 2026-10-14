import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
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
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ExpenseCategoriesApi } from '../data-access/expenses.api';
import { ExpenseCategoryRow, usableValue } from '../data-access/expenses.models';
import { ExpenseCategoryFormModal } from './expense-category-form-modal';

/**
 * Expense categories (`/expenses/categories`).
 *
 * ## What this catalogue is FOR
 *
 * It is the translation between a name a storekeeper recognises — *electricity*,
 * *diesel*, *rent* — and the account an accountant chose. Without it the only
 * way to record the electricity bill is a hand-typed journal entry, which needs
 * the permission to write ANY entry against ANY account plus the knowledge that
 * electricity is 5210. Neither is true of the person who opens the post.
 *
 * That is also why this is its own permission: whoever writes vouchers needs
 * `erp_expenses:create` and nothing here.
 *
 * ## The account column is the point of the row
 *
 * So it is not behind a column toggle. A category pointing at the wrong account
 * produces vouchers that balance perfectly while the income statement reports
 * the wrong figure — the server refuses a revenue or a liability account for
 * exactly that reason, and seeing the account on the row is how somebody
 * notices before it matters.
 *
 * ## Deactivate, do not delete
 *
 * A category with vouchers against it cannot be deleted: every posted voucher
 * names it for ever and a report that cannot resolve the name prints a blank
 * row rather than an error. The delete button stays, because an unused one is
 * genuinely deletable — the refusal explains itself when it comes.
 */
@Component({
  selector: 'app-expense-categories-page',
  templateUrl: './expense-categories-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    LocalizedPipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ExpenseCategoryRow>({
      fetch: (query) => inject(ExpenseCategoriesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        {
          key: 'account',
          labelKey: 'factory.expenseCategories.fields.account',
        },
        {
          key: 'department',
          labelKey: 'factory.expenseCategories.fields.department',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.expenseCategories.searchPlaceholder' },
      filter: { active: true, columns: ['isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.expenseCategories.emptyTitle',
          descriptionKey: 'factory.expenseCategories.emptyHint',
          actions: [
            {
              labelKey: 'factory.expenseCategories.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.expenseCategoriesCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.expenseCategories.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ExpenseCategoriesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(ExpenseCategoriesApi);
  private readonly store = injectDataTable<ExpenseCategoryRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?expenseCategory=new` or `=<id>`. */
  protected readonly categoryRoute = injectModalHost().bind({
    param: 'expenseCategory',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ExpenseCategoryFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected openNew(): void {
    this.categoryRoute.open('new');
  }

  protected openRow(row: ExpenseCategoryRow): void {
    this.categoryRoute.open(row._id);
  }

  protected remove(row: ExpenseCategoryRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.expenseCategories.deleteTitle',
        messageKey: 'factory.expenseCategories.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.expenseCategories.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
