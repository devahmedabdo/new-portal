import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space-core-translate';
import { ModalService, provideModal } from '@space-ui/modal';
import { Breadcrumb, Option, PageTitle, provideBreadcrumb, Select } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { INVOICE_STATUSES } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { InvoicesApi } from './data-access/accounting.api';
import { InvoiceRow } from './data-access/accounting.models';
import { InvoiceDetailModal } from './invoice-detail-modal';

/**
 * Invoices (`/invoices`) — API guide section 6.1.
 *
 * There is no create action: an invoice is issued automatically by the visit
 * transaction. Everything the cashier does — take a payment, apply a discount,
 * cancel — happens in the detail modal.
 */
@Component({
  selector: 'app-invoices-page',
  templateUrl: './invoices-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Breadcrumb,
    PageTitle,
    Select,
    Option,
    LocalizedPipe,
    DatePipe,
    MoneyPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.invoices.title', link: ['/invoices'] }]),
    provideDataTable<InvoiceRow>({
      fetch: (query) => inject(InvoicesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.invoices.fields.code', fixed: true },
        { key: 'patient', labelKey: 'lis.invoices.fields.patient' },
        { key: 'total', labelKey: 'lis.invoices.fields.total' },
        { key: 'paidAmount', labelKey: 'lis.invoices.fields.paid', hideable: true },
        { key: 'remainingAmount', labelKey: 'lis.invoices.fields.remaining' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'createdAt', labelKey: 'lis.invoices.fields.issuedAt', hideable: true },
      ],

      limiter: true,
      search: { placeholder: 'lis.invoices.searchPlaceholder' },
      filter: { active: true, columns: ['status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.invoices.emptyTitle',
          descriptionKey: 'lis.invoices.emptyHint',
        },
        filtered: {
          titleKey: 'lis.invoices.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class InvoicesPage {
  protected readonly PERM = PERM;
  protected readonly statuses = INVOICE_STATUSES;

  private readonly store = injectDataTable<InvoiceRow>();
  private readonly modalService = inject(ModalService);

  /** The embedded patient name, when the list populated the reference. */
  protected patientName(invoice: InvoiceRow): string | null {
    const value = invoice.patient;
    if (!value || typeof value === 'string') return null;
    return value.name;
  }

  protected open(invoice: InvoiceRow): void {
    this.modalService
      .open(InvoiceDetailModal, { data: { invoiceId: invoice._id } }, 'top')
      .closed.subscribe((changed) => {
        if (changed) this.store.revalidate();
      });
  }
}
