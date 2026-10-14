import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { catchError, throwError } from 'rxjs';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, ModalShell } from '@space/ui-modal';
import { Alert, Btn, Loading, Option, SaControl, Select, ToastService } from '@space/ui';

import {
  DISCOUNT_TYPES,
  DiscountType,
  PAYMENT_METHODS,
  PaymentMethod,
} from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { InvoicesApi, PaymentsApi } from '../data-access/accounting.api';
import {
  InvoiceRow,
  InvoiceSummary,
  discountAmountOf,
  isPayable,
} from '../data-access/accounting.models';

interface InvoiceModalData {
  invoiceId: ObjectId;
}

/**
 * The cashier screen for one invoice (API guide sections 6.1 and 6.2).
 *
 * Three actions live here, each its own endpoint: take a payment, apply a
 * discount, cancel the invoice. Money is recomputed server-side after each
 * one, so the summary is re-read rather than adjusted locally — the discount
 * preview is the only local arithmetic, and it is only a preview.
 *
 * A split payment is two records against the same invoice, which is why the
 * payment form takes one method at a time.
 */
@Component({
  selector: 'app-invoice-detail-modal',
  templateUrl: './invoice-detail-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Select,
    Option,
    Btn,
    Alert,
    Loading,
    HasPermDirective,
    MoneyPipe,
    StatusBadge,
  ],
})
export class InvoiceDetailModal {
  protected readonly PERM = PERM;
  protected readonly methods = PAYMENT_METHODS;
  protected readonly discountTypes = DISCOUNT_TYPES;

  private readonly invoicesApi = inject(InvoicesApi);
  private readonly paymentsApi = inject(PaymentsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly invoiceId = inject<InvoiceModalData>(DIALOG_DATA).invoiceId;

  protected readonly invoice = signal<InvoiceRow | null>(null);
  protected readonly summary = signal<InvoiceSummary | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** True once anything was written, so the list refreshes on close. */
  private readonly changed = signal(false);

  // ----- payment form ---------------------------------------------------------
  protected readonly paymentAmount = signal<number | null>(null);
  protected readonly paymentMethod = signal<PaymentMethod>('cash');
  protected readonly paymentReference = signal('');

  // ----- discount form --------------------------------------------------------
  protected readonly discountType = signal<DiscountType>('percentage');
  protected readonly discountValue = signal<number | null>(null);

  protected readonly payable = computed(() => isPayable(this.summary()));

  /** Issued with tax on. An invoice from before tax existed reads `none`, or nothing. */
  protected readonly taxed = computed(() => {
    const mode = this.summary()?.taxMode;
    return !!mode && mode !== 'none';
  });

  /** The value excluding tax — absent on a pre-tax invoice, where it is the total less the tax. */
  protected readonly netAmount = computed(() => {
    const s = this.summary();
    if (!s) return 0;
    return s.netAmount ?? s.total - (s.taxAmount ?? 0);
  });

  /** What the discount would take off, using the server's own arithmetic. */
  protected readonly discountPreview = computed(() => {
    const subtotal = this.summary()?.subtotal ?? 0;
    const value = this.discountValue();
    return value ? discountAmountOf(subtotal, this.discountType(), value) : 0;
  });

  constructor() {
    this.reload();
  }

  protected reload(): void {
    this.loading.set(true);
    this.invoicesApi.get(this.invoiceId).subscribe({
      next: (invoice) => this.invoice.set(invoice),
      error: (error: unknown) => this.fail(error),
    });
    this.invoicesApi.summary(this.invoiceId).subscribe({
      next: (summary) => {
        this.summary.set(summary);
        // Default the payment box to what is still owed — the common case.
        this.paymentAmount.set(summary.remainingAmount || null);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.fail(error);
        this.loading.set(false);
      },
    });
  }

  /** Record one payment by one method. */
  protected pay(): void {
    const amount = this.paymentAmount();
    if (!amount || amount <= 0 || this.busy()) return;

    this.busy.set(true);
    this.serverError.set(null);

    this.paymentsApi
      .create({
        invoice: this.invoiceId,
        amount,
        method: this.paymentMethod(),
        // Left out when blank: the server takes an absent reference, not a null one.
        ...(this.paymentReference().trim() ? { reference: this.paymentReference().trim() } : {}),
      })
      .subscribe({
        next: () => {
          this.done('lis.payments.saved');
          this.paymentReference.set('');
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  protected applyDiscount(): void {
    const value = this.discountValue();
    if (value === null || value < 0 || this.busy()) return;

    this.busy.set(true);
    this.serverError.set(null);

    this.invoicesApi
      .applyDiscount(this.invoiceId, {
        discountType: this.discountType(),
        discountValue: value,
      })
      .subscribe({
        next: () => this.done('lis.invoices.discountApplied'),
        error: (error: unknown) => this.fail(error),
      });
  }

  protected cancelInvoice(): void {
    void this.confirm
      .ask({
        titleKey: 'lis.invoices.cancelTitle',
        messageKey: 'lis.invoices.cancelMessage',
        color: 'error',
        action: () =>
          this.invoicesApi.cancel(this.invoiceId).pipe(
            catchError((error: unknown) => {
              this.fail(error);
              return throwError(() => error);
            }),
          ),
      })
      .then((ok) => {
        if (!ok) return;
        this.done('lis.invoices.cancelled');
      });
  }

  protected close(): void {
    this.dialogRef.close(this.changed());
  }

  /** A write succeeded: re-read the money, which the server just recomputed. */
  private done(messageKey: string): void {
    this.busy.set(false);
    this.changed.set(true);
    this.toaster.show({
      message: this.transloco.translate(messageKey),
      icon: 'circle-check',
      type: 'success',
    });
    this.reload();
  }

  private fail(error: unknown): void {
    this.busy.set(false);
    this.serverError.set(
      error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
    );
  }
}
