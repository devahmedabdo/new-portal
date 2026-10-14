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
import { PaymentsApi } from '../data-access/receivables.api';
import { PaymentRow } from '../data-access/receivables.models';
import { PaymentFormModal } from './payment-form-modal';
import { PrintingService } from '../../../shared/print/printing.service';

/**
 * Payments and receipts (`/receivables/payments`).
 *
 * ## One screen for both directions
 *
 * A payment and a receipt are the same document with the debit and the credit
 * exchanged — an amount, a date, a party, a method, and the invoices it
 * settles. Two screens would be the same form twice, drifting apart, with two
 * places to look for "what did we pay this supplier". So `direction` is a
 * column and a filter, and the badge colours are chosen only to be tellable
 * apart at a glance.
 *
 * ## Posting an allocation changes an invoice, and the invoice is the source
 *
 * `paidAmount` on an invoice is **recomputed** server-side from the posted
 * payments — never incremented — so cancelling one makes it fall. Nothing on
 * this screen should adjust an invoice figure locally; revalidate and let the
 * server answer.
 *
 * ## Cancelling is a reversing entry, not a delete
 *
 * The books keep both rows. Cancelling also re-runs the recomputation on every
 * invoice the payment touched, which is the whole reason that figure is summed
 * rather than accumulated.
 */
@Component({
  selector: 'app-payments-page',
  templateUrl: './payments-page.html',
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
    Btn,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PaymentRow>({
      fetch: (query) => inject(PaymentsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'direction', labelKey: 'factory.payments.fields.direction' },
        { key: 'partner', labelKey: 'factory.payments.fields.partner' },
        { key: 'paymentDate', labelKey: 'factory.payments.fields.paymentDate' },
        { key: 'amount', labelKey: 'factory.payments.fields.amount' },
        { key: 'method', labelKey: 'factory.payments.fields.method', hideable: true },
        {
          key: 'allocations',
          labelKey: 'factory.payments.fields.allocated',
          hideable: true,
        },
        { key: 'paymentStatus', labelKey: 'factory.payments.fields.paymentStatus' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.payments.searchPlaceholder' },
      filter: { active: true, columns: ['direction', 'paymentStatus'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.payments.emptyTitle',
          descriptionKey: 'factory.payments.emptyHint',
          actions: [
            {
              labelKey: 'factory.payments.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.paymentsCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.payments.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PaymentsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(PaymentsApi);
  private readonly store = injectDataTable<PaymentRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  /** Deep-linkable create/edit modal: `?payment=new` or `=<id>`. */
  protected readonly paymentRoute = injectModalHost().bind({
    param: 'payment',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        PaymentFormModal,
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
    this.paymentRoute.open('new');
  }

  protected openRow(row: PaymentRow): void {
    if (row.paymentStatus !== 'draft') return;
    this.paymentRoute.open(row._id);
  }

  /** How much of this payment is allocated to invoices. */
  protected allocated(row: PaymentRow): number {
    return (
      Math.round(
        (row.allocations ?? []).reduce(
          (sum, a) => sum + Number(a.amount ?? 0),
          0,
        ) * 100,
      ) / 100
    );
  }

  /**
   * True when money is sitting on account.
   *
   * Worth showing rather than hiding: an unallocated balance is a real state
   * and the thing somebody has to come back and finish, but it is invisible
   * unless the screen says so.
   */
  protected onAccount(row: PaymentRow): number {
    return Math.round((Number(row.amount ?? 0) - this.allocated(row)) * 100) / 100;
  }

  protected post(row: PaymentRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.payments.postTitle',
        messageKey: 'factory.payments.postMessage',
        color: 'primary',
        action: () =>
          this.api
            .post(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check',
          message: this.transloco.translate('factory.payments.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected cancel(row: PaymentRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.payments.cancelTitle',
        messageKey: 'factory.payments.cancelMessage',
        color: 'warning',
        action: () =>
          this.api
            .cancel(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.payments.cancelled'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: PaymentRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.payments.deleteTitle',
        messageKey: 'factory.payments.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.payments.deleted'),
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
  protected printDoc(row: PaymentRow, event: Event): void {
    event.stopPropagation();
    this.printing.printPayment(row._id);
  }

}
