import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Btn, Loading, Option, Select } from '@space/ui';

import { PAYMENT_METHODS, PaymentMethod } from '../../../core/models/lis.enums';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { InvoiceRow, PaymentRow, isPaymentCancelled, refId } from '../../accounting/data-access/accounting.models';
import { invoiceCodes, livePayments, paymentDate } from '../data-access/patient-history';
import { TAB_PAGE } from './patient-visits-tab';

/**
 * Every payment the patient made, newest first, whichever invoice it settled.
 *
 * A payment names its invoice by id alone — `GET /payments` populates only who
 * took it — so the code shown is looked up among the patient's own invoices.
 * Read-only, as payments are everywhere: one is never edited, and a new one is
 * taken from its invoice.
 */
@Component({
  selector: 'app-patient-payments-tab',
  templateUrl: './patient-payments-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReactiveFormsModule, DatePipe, MoneyPipe, Badge, Btn, Loading, Select, Option],
})
export class PatientPaymentsTab {
  readonly payments = input<PaymentRow[] | null>(null);
  readonly invoices = input<InvoiceRow[] | null>(null);
  readonly loading = input(false);

  protected readonly methods = PAYMENT_METHODS;
  protected readonly dateOf = paymentDate;

  protected readonly method = new FormControl<PaymentMethod | ''>('', { nonNullable: true });
  private readonly methodValue = toSignal(this.method.valueChanges, { initialValue: this.method.value });

  protected readonly shown = signal(TAB_PAGE);

  private readonly codes = computed(() => invoiceCodes(this.invoices() ?? []));

  protected readonly filtered = computed(() => {
    const method = this.methodValue();
    const payments = this.payments() ?? [];
    return method ? payments.filter((payment) => payment.method === method) : payments;
  });

  protected readonly rows = computed(() => this.filtered().slice(0, this.shown()));

  /** What the rows in view add up to, whichever method is picked — a cancelled payment adds nothing. */
  protected readonly total = computed(() =>
    Math.round(livePayments(this.filtered()).reduce((sum, payment) => sum + (payment.amount || 0), 0) * 100) / 100,
  );

  protected readonly isCancelled = isPaymentCancelled;

  protected showMore(): void {
    this.shown.update((count) => count + TAB_PAGE);
  }

  protected invoiceCode(payment: PaymentRow): string {
    const id = refId(payment.invoice);
    if (!id) return '—';
    if (typeof payment.invoice !== 'string' && payment.invoice.code) return payment.invoice.code;
    return this.codes().get(id) ?? id;
  }

  protected takenBy(payment: PaymentRow): string | null {
    const user = payment.collectedBy ?? payment.createdBy;
    return user && typeof user !== 'string' ? user.username : null;
  }
}
