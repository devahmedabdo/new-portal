import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Option, Select } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, provideDataTable, Toolbar } from '@space/ui-entity';

import { PAYMENT_METHODS } from '../../../core/models/lis.enums';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { PaymentsApi } from '../data-access/accounting.api';
import { PaymentRow, isPaymentCancelled } from '../data-access/accounting.models';

/**
 * Payments (`/payments`) — API guide section 6.2.
 *
 * A read-only ledger: payments are recorded from the invoice screen (one
 * record per method) and are never edited or deleted afterwards. A CANCELLED
 * one (from the visit screen) stays listed, struck through and marked.
 */
@Component({
  selector: 'app-payments-page',
  templateUrl: './payments-page.html',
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
    Badge,
    DatePipe,
    MoneyPipe,
  ],
  providers: [
    provideDataTable<PaymentRow>({
      fetch: (query) => inject(PaymentsApi).list(query),

      headerKeys: [
        { key: 'createdAt', labelKey: 'lis.payments.fields.date', fixed: true },
        { key: 'invoice', labelKey: 'lis.payments.fields.invoice' },
        { key: 'amount', labelKey: 'lis.payments.fields.amount' },
        { key: 'method', labelKey: 'lis.payments.fields.method' },
        { key: 'reference', labelKey: 'lis.payments.fields.reference', hideable: true },
        { key: 'createdBy', labelKey: 'lis.payments.fields.takenBy', hideable: true },
      ],

      limiter: true,
      search: { placeholder: 'lis.payments.searchPlaceholder' },
      filter: { active: true, columns: ['method'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.payments.emptyTitle',
          descriptionKey: 'lis.payments.emptyHint',
        },
        filtered: {
          titleKey: 'lis.payments.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PaymentsPage {
  protected readonly methods = PAYMENT_METHODS;
  protected readonly isCancelled = isPaymentCancelled;

  /** The invoice code when populated, otherwise the raw reference. */
  protected invoiceLabel(payment: PaymentRow): string {
    const value = payment.invoice;
    return typeof value === 'string' ? value : (value.code ?? value._id);
  }
}
