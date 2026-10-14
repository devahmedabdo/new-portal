import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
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
import { PurchaseInvoicesApi } from '../data-access/receivables.api';
import {
  isSettled,
  PurchaseInvoiceRow,
  remainingOf,
} from '../data-access/receivables.models';
import { PurchaseInvoiceFormModal } from './purchase-invoice-form-modal';
import { PrintingService } from '../../../shared/print/printing.service';

/**
 * Supplier invoices (`/receivables/purchase-invoices`).
 *
 * ## What this document is FOR
 *
 * Every goods receipt credits "goods received not invoiced" — the material is
 * in the yard and the supplier's invoice has not come. Until this existed
 * **nothing ever debited that account**, so it grew for ever and could never be
 * reconciled against a supplier statement. Posting one books
 * `Dr GRNI / Cr Accounts payable`, and the liability becomes a named, ageable,
 * payable debt.
 *
 * ## The supplier's number is the column that matters
 *
 * `code` is ours and means nothing to them; `supplierInvoiceNo` is what they
 * will chase, what a statement is reconciled against, and the duplicate check.
 * So it sits beside the code rather than hidden behind a column toggle —
 * paying an invoice twice because it was keyed twice is the most expensive
 * mistake this screen prevents.
 *
 * ## `remaining` is derived, and `paidAmount` is not a counter
 *
 * `paidAmount` is recomputed server-side from the posted payments, so it falls
 * when one is cancelled. Never add to it locally after recording a payment —
 * revalidate and let the server answer.
 *
 * ## A posted invoice has no edit button
 *
 * It is a liability in the books. The correction is `cancel`, which writes a
 * reversing entry and keeps both rows, and it is refused while any payment
 * stands against the invoice.
 */
@Component({
  selector: 'app-purchase-invoices-page',
  templateUrl: './purchase-invoices-page.html',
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
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PurchaseInvoiceRow>({
      fetch: (query) => inject(PurchaseInvoicesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        {
          key: 'supplierInvoiceNo',
          labelKey: 'factory.purchaseInvoices.fields.supplierInvoiceNo',
        },
        { key: 'partner', labelKey: 'factory.purchaseInvoices.fields.partner' },
        { key: 'invoiceDate', labelKey: 'factory.purchaseInvoices.fields.invoiceDate' },
        {
          key: 'dueDate',
          labelKey: 'factory.purchaseInvoices.fields.dueDate',
          hideable: true,
        },
        { key: 'totalAmount', labelKey: 'factory.purchaseInvoices.fields.totalAmount' },
        { key: 'remaining', labelKey: 'factory.purchaseInvoices.fields.remaining' },
        { key: 'invoiceStatus', labelKey: 'factory.purchaseInvoices.fields.invoiceStatus' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.purchaseInvoices.searchPlaceholder' },
      filter: { active: true, columns: ['invoiceStatus'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.purchaseInvoices.emptyTitle',
          descriptionKey: 'factory.purchaseInvoices.emptyHint',
          actions: [
            {
              labelKey: 'factory.purchaseInvoices.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.purchaseInvoicesCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.purchaseInvoices.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PurchaseInvoicesPage {
  protected readonly PERM = PERM;
  protected readonly remaining = remainingOf;
  protected readonly settled = isSettled;

  private readonly api = inject(PurchaseInvoicesApi);
  private readonly store = injectDataTable<PurchaseInvoiceRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  /** Deep-linkable create/edit modal: `?purchaseInvoice=new` or `=<id>`. */
  protected readonly invoiceRoute = injectModalHost().bind({
    param: 'purchaseInvoice',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        PurchaseInvoiceFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  private readonly router = inject(Router);

  protected openNew(): void {
    this.invoiceRoute.open('new');
  }

  /**
   * A row opens the DETAILS page, whatever its status.
   *
   * It used to open the edit modal for a draft and do nothing at all for
   * anything else — so a posted invoice, which is most of them, was a row that
   * did not respond to being clicked. There was nowhere to see which deliveries
   * it billed, what it booked, or what had been paid against it.
   *
   * Editing is still the modal, reached from the details page and from the row's
   * own pencil: a posted invoice has nothing to edit, and the form would present
   * fields the server refuses.
   */
  protected openRow(row: PurchaseInvoiceRow): void {
    void this.router.navigate(['/receivables/purchase-invoices', row._id]);
  }

  /** The pencil, and the details page's Edit — drafts only. */
  protected openEdit(row: PurchaseInvoiceRow, event: Event): void {
    event.stopPropagation();
    if (row.invoiceStatus !== 'draft') return;
    this.invoiceRoute.open(row._id);
  }

  /** Commits it: `Dr GRNI / Cr Accounts payable`. */
  protected post(row: PurchaseInvoiceRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseInvoices.postTitle',
        messageKey: 'factory.purchaseInvoices.postMessage',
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
          message: this.transloco.translate('factory.purchaseInvoices.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * Reverses it.
   *
   * The message says what actually happens, because "cancel" reads like an
   * undo and this is not one: both entries stay in the books for ever.
   */
  protected cancel(row: PurchaseInvoiceRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseInvoices.cancelTitle',
        messageKey: 'factory.purchaseInvoices.cancelMessage',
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
          message: this.transloco.translate(
            'factory.purchaseInvoices.cancelled',
          ),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: PurchaseInvoiceRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseInvoices.deleteTitle',
        messageKey: 'factory.purchaseInvoices.deleteMessage',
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
          message: this.transloco.translate('factory.purchaseInvoices.deleted'),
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
  protected printDoc(row: PurchaseInvoiceRow, event: Event): void {
    event.stopPropagation();
    this.printing.printPurchaseInvoice(row._id);
  }

}
