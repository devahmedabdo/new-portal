import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalService } from '@space/ui-modal';
import { Btn, Loading, Option, Select } from '@space/ui';

import { INVOICE_STATUSES, InvoiceStatus } from '../../../core/models/lis.enums';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { InvoiceRow } from '../../accounting/data-access/accounting.models';
import { InvoiceDetailModal } from '../../accounting/invoices/invoice-detail-modal';
import { TAB_PAGE } from './patient-visits-tab';

/** "Still owed" — the filter a cashier reaches for — beside the statuses themselves. */
type InvoiceFilter = InvoiceStatus | 'owed' | '';

/**
 * The patient's invoices, newest first. A row opens the same cashier modal the
 * invoices list does — payment, discount, cancel — and when it changed
 * anything the page reads the history again, so the figures above, the charts
 * and the payments tab move with it.
 *
 * A cancelled invoice is listed, dimmed, and counted in none of the figures.
 */
@Component({
  selector: 'app-patient-invoices-tab',
  templateUrl: './patient-invoices-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReactiveFormsModule, DatePipe, MoneyPipe, Btn, Loading, Select, Option, StatusBadge],
})
export class PatientInvoicesTab {
  readonly invoices = input<InvoiceRow[] | null>(null);
  readonly loading = input(false);
  /** An invoice was paid, discounted or cancelled from here. */
  readonly changed = output<void>();

  protected readonly statuses = INVOICE_STATUSES;

  private readonly modals = inject(ModalService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly status = new FormControl<InvoiceFilter>('', { nonNullable: true });
  private readonly statusValue = toSignal(this.status.valueChanges, { initialValue: this.status.value });

  protected readonly shown = signal(TAB_PAGE);

  protected readonly filtered = computed(() => {
    const status = this.statusValue();
    const invoices = this.invoices() ?? [];
    if (status === 'owed') {
      return invoices.filter((invoice) => invoice.status !== 'cancelled' && invoice.remainingAmount > 0);
    }
    return status ? invoices.filter((invoice) => invoice.status === status) : invoices;
  });

  protected readonly rows = computed(() => this.filtered().slice(0, this.shown()));

  protected showMore(): void {
    this.shown.update((count) => count + TAB_PAGE);
  }

  protected open(invoice: InvoiceRow): void {
    this.modals
      .open(InvoiceDetailModal, { data: { invoiceId: invoice._id } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((changed) => {
        if (changed) this.changed.emit();
      });
  }

  protected visitCode(invoice: InvoiceRow): string | null {
    const visit = invoice.visit;
    return visit && typeof visit !== 'string' ? visit.code : null;
  }
}
