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
import { SalesInvoicesApi } from '../data-access/receivables.api';
import {
  isSettled,
  SalesInvoiceRow,
  remainingOf,
} from '../data-access/receivables.models';
import { SalesInvoiceFormModal } from './sales-invoice-form-modal';
import { PrintingService } from '../../../shared/print/printing.service';

/**
 * Customer invoices (`/receivables/sales-invoices`).
 *
 * ## What this document is FOR
 *
 * A posted delivery note books the COST of what left the warehouse and nothing
 * else. Until this existed **nothing in the ERP ever credited a revenue
 * account**, so the income statement computed `net = revenue − expense` over
 * empty revenue accounts and reported a loss the size of everything the factory
 * had shipped — with the columns balancing and the figure looking plausible.
 *
 * Posting one books `Dr Accounts receivable / Cr Sales revenue`.
 *
 * ## The invoice number is OURS, and that is the difference from purchasing
 *
 * A supplier invoice is entered under THEIR number, which is the duplicate
 * check. Here the factory issues the document, so `code` is the number the
 * customer will chase — there is no second numbering to reconcile against.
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
  selector: 'app-sales-invoices-page',
  templateUrl: './sales-invoices-page.html',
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
    provideDataTable<SalesInvoiceRow>({
      fetch: (query) => inject(SalesInvoicesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'partner', labelKey: 'factory.salesInvoices.fields.partner' },
        { key: 'invoiceDate', labelKey: 'factory.salesInvoices.fields.invoiceDate' },
        {
          key: 'dueDate',
          labelKey: 'factory.salesInvoices.fields.dueDate',
          hideable: true,
        },
        { key: 'totalAmount', labelKey: 'factory.salesInvoices.fields.totalAmount' },
        { key: 'remaining', labelKey: 'factory.salesInvoices.fields.remaining' },
        { key: 'invoiceStatus', labelKey: 'factory.salesInvoices.fields.invoiceStatus' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.salesInvoices.searchPlaceholder' },
      filter: { active: true, columns: ['invoiceStatus'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.salesInvoices.emptyTitle',
          descriptionKey: 'factory.salesInvoices.emptyHint',
          actions: [
            {
              labelKey: 'factory.salesInvoices.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.salesInvoicesCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.salesInvoices.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SalesInvoicesPage {
  protected readonly PERM = PERM;
  protected readonly remaining = remainingOf;
  protected readonly settled = isSettled;

  private readonly api = inject(SalesInvoicesApi);
  private readonly store = injectDataTable<SalesInvoiceRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  /** Deep-linkable create/edit modal: `?salesInvoice=new` or `=<id>`. */
  protected readonly invoiceRoute = injectModalHost().bind({
    param: 'salesInvoice',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        SalesInvoiceFormModal,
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
    this.invoiceRoute.open('new');
  }

  protected openRow(row: SalesInvoiceRow): void {
    // A posted invoice has nothing to edit — the form would present fields the
    // server refuses. The correction is a cancellation.
    if (row.invoiceStatus !== 'draft') return;
    this.invoiceRoute.open(row._id);
  }

  /** Commits it: `Dr Accounts receivable / Cr Sales revenue`. */
  protected post(row: SalesInvoiceRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.salesInvoices.postTitle',
        messageKey: 'factory.salesInvoices.postMessage',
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
          message: this.transloco.translate('factory.salesInvoices.posted'),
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
  protected cancel(row: SalesInvoiceRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.salesInvoices.cancelTitle',
        messageKey: 'factory.salesInvoices.cancelMessage',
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
            'factory.salesInvoices.cancelled',
          ),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: SalesInvoiceRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.salesInvoices.deleteTitle',
        messageKey: 'factory.salesInvoices.deleteMessage',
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
          message: this.transloco.translate('factory.salesInvoices.deleted'),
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
  protected printDoc(row: SalesInvoiceRow, event: Event): void {
    event.stopPropagation();
    this.printing.printSalesInvoice(row._id);
  }

}
