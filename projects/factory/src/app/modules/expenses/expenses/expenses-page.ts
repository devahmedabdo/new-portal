import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Badge,
  Btn,
  Icon,
  Option,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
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
import { ExpensesApi } from '../data-access/expenses.api';
import {
  canAttach,
  ExpenseRow,
  isSettled,
  remainingOf,
} from '../data-access/expenses.models';
import { ExpenseAttachmentsModal } from './expense-attachments-modal';
import { ExpenseFormModal } from './expense-form-modal';
import { PrintingService } from '../../../shared/print/printing.service';

/**
 * Operating expenses (`/expenses/vouchers`).
 *
 * ## What this document is FOR
 *
 * Every other cost in this ERP arrives through a document — material through a
 * goods receipt and a purchase invoice, wages through a payroll run, spare
 * parts through a maintenance order. Electricity, water, fuel, rent, freight,
 * government fees and the whole of petty cash arrived through **nothing**: the
 * only way to record one was a hand-typed journal entry.
 *
 * ## The payee column is a partner OR a plain name
 *
 * `partnerId` is optional on purpose — a traffic fine and a stamp duty are paid
 * to bodies that are not suppliers and never will be. The column falls back to
 * `payeeName`, and neither is a bug.
 *
 * ## `remaining` means something only ON CREDIT
 *
 * A `paid` voucher settled itself at the till, so it shows no outstanding
 * figure at all rather than a zero that invites somebody to allocate a payment
 * to it — which the server refuses. Only a credit voucher can be settled.
 *
 * ## A posted voucher has no edit button
 *
 * It is in the books. The correction is `cancel`, which writes a reversing
 * entry and keeps both rows, and it is refused while any payment stands
 * against the voucher.
 */
@Component({
  selector: 'app-expenses-page',
  templateUrl: './expenses-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Badge,
    Btn,
    Icon,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ExpenseRow>({
      fetch: (query) => inject(ExpensesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'expenseDate', labelKey: 'factory.expenses.fields.expenseDate' },
        { key: 'payee', labelKey: 'factory.expenses.fields.payee' },
        {
          key: 'documentNo',
          labelKey: 'factory.expenses.fields.documentNo',
          hideable: true,
        },
        { key: 'totalAmount', labelKey: 'factory.expenses.fields.totalAmount' },
        { key: 'remaining', labelKey: 'factory.expenses.fields.remaining' },
        {
          key: 'attachments',
          labelKey: 'factory.expenses.fields.attachments',
          hideable: true,
        },
        { key: 'settlement', labelKey: 'factory.expenses.fields.settlement' },
        {
          key: 'expenseStatus',
          labelKey: 'factory.expenses.fields.expenseStatus',
        },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.expenses.searchPlaceholder' },
      filter: { active: true, columns: ['expenseStatus', 'settlement'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.expenses.emptyTitle',
          descriptionKey: 'factory.expenses.emptyHint',
          actions: [
            {
              labelKey: 'factory.expenses.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.expensesCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.expenses.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ExpensesPage {
  protected readonly PERM = PERM;
  protected readonly remaining = remainingOf;
  protected readonly settled = isSettled;
  protected readonly attachable = canAttach;

  private readonly api = inject(ExpensesApi);
  private readonly store = injectDataTable<ExpenseRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  /** Deep-linkable create/edit modal: `?expense=new` or `=<id>`. */
  protected readonly expenseRoute = injectModalHost().bind({
    param: 'expense',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ExpenseFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * The scans, on their own deep link: `?expenseFiles=<id>`.
   *
   * A separate modal from the form rather than a panel inside it, because the
   * form reaches DRAFTS only and the bill arrives after the voucher is posted.
   * Putting the uploader in the form would have made it unreachable in exactly
   * the case it exists for.
   */
  protected readonly filesRoute = injectModalHost().bind({
    param: 'expenseFiles',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ExpenseAttachmentsModal,
        { data: { expense: this.pending ?? { _id: value } } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        this.pending = null;
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * The row the files modal is about to open for.
   *
   * The modal wants the whole voucher — its payee, its status, its existing
   * scans — and a deep link carries only an id. Handing the row across avoids a
   * second fetch for something the list already has; a link opened cold falls
   * back to the id and the modal simply shows no scans until one is attached.
   */
  private pending: ExpenseRow | null = null;

  protected openFiles(row: ExpenseRow, event: Event): void {
    event.stopPropagation();
    this.pending = row;
    this.filesRoute.open(row._id);
  }

  protected openNew(): void {
    this.expenseRoute.open('new');
  }

  protected openRow(row: ExpenseRow): void {
    // A posted voucher has nothing to edit — the form would present fields the
    // server refuses. The correction is a cancellation.
    if (row.expenseStatus !== 'draft') return;
    this.expenseRoute.open(row._id);
  }

  /** The payee, whichever kind it is. Neither being set is a real state. */
  protected payeeOf(row: ExpenseRow): string {
    return row.partner?.name || row.payeeName || '—';
  }

  /** Commits it to the books. */
  protected post(row: ExpenseRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.expenses.postTitle',
        messageKey:
          row.settlement === 'paid'
            ? 'factory.expenses.postMessagePaid'
            : 'factory.expenses.postMessageCredit',
        color: 'primary',
        action: () =>
          this.api.post(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check',
          message: this.transloco.translate('factory.expenses.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * Reverses it.
   *
   * The message says what actually happens, because "cancel" reads like an undo
   * and this is not one: both entries stay in the books for ever.
   */
  protected cancel(row: ExpenseRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.expenses.cancelTitle',
        messageKey: 'factory.expenses.cancelMessage',
        color: 'warning',
        action: () =>
          this.api.cancel(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.expenses.cancelled'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: ExpenseRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.expenses.deleteTitle',
        messageKey: 'factory.expenses.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.expenses.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
  /**
   * Prints the document, from the row's id.
   *
   * The id and not the row: a list row is what the LIST endpoint projects, and
   * the printed document needs `lines[].item`, the full partner and — on a
   * receipt — the codes of what it settled, none of which a list carries.
   * `PrintingService` re-fetches by id for exactly that reason.
   */
  protected printDoc(row: ExpenseRow, event: Event): void {
    event.stopPropagation();
    this.printing.printExpense(row._id);
  }

}
