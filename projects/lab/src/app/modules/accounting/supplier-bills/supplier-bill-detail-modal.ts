import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { ConfirmService, ModalService, ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Datepicker, Loading, Option, SaControl, Select, ToastService } from '@space/ui';
import { forkJoin } from 'rxjs';

import { EXPENSE_METHODS, ExpenseMethod } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { SupplierRef, supplierOf } from '../../suppliers/data-access/suppliers.models';
import { ExpensesApi } from '../data-access/accounting.api';
import { ExpenseRow, expenseDay, localDay } from '../data-access/accounting.models';
import { SupplierBillsApi } from './data-access/supplier-bills.api';
import { SupplierBillRow, billBadge, billRemaining } from './data-access/supplier-bills.models';
import { SupplierBillFormModal } from './supplier-bill-form-modal';

export interface SupplierBillDetailData {
  billId: ObjectId;
  /**
   * Called the moment money moves or the bill changes — so the page behind the
   * dialog (the owed totals, the list) refreshes while it is still open,
   * rather than only once it is closed, and however it is closed.
   */
  onChange?: () => void;
}

/**
 * One supplier bill: what it is for, what has been paid, what is LEFT — and
 * paying it (API guide §6.5.2).
 *
 * A payment is an EXPENSE: it is counted by the daily closing on the day it is
 * dated, and refused on a day already closed (the server says so at the date).
 * The figures are re-read after every payment rather than adjusted here — the
 * server recounts the bill from its payments, and that is the figure to show.
 */
@Component({
  selector: 'app-supplier-bill-detail-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    DatePipe,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Select,
    Option,
    Datepicker,
    Btn,
    Badge,
    Alert,
    Loading,
    HasPermDirective,
    MoneyPipe,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.supplierBills.detail')" [subtitle]="bill()?.code ?? ''" size="lg" variant="top" [busy]="busy()">
        @if (loading() && !bill()) {
          <sa-loading></sa-loading>
        } @else if (bill(); as b) {
          @if (serverError(); as message) {
            <sa-alert color="error" class="mb-4 block" data-bill-error>{{ message }}</sa-alert>
          }

          <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="truncate text-lg font-semibold text-ink" data-bill-supplier>{{ supplier()?.name ?? '—' }}</p>
              <p class="text-xs text-ink-secondary">
                {{ b.billDate | date: 'mediumDate' : 'UTC' }}
                @if (b.reference) { · <span class="font-mono">{{ b.reference }}</span> }
                @if (b.dueDate) { · {{ t('lis.supplierBills.fields.dueDate') }} {{ b.dueDate | date: 'mediumDate' : 'UTC' }} }
              </p>
            </div>
            <div class="flex items-center gap-2">
              <sa-badge [color]="badge().color" data-bill-status>{{ t('lis.supplierBills.status.' + badge().key) }}</sa-badge>
              <sa-btn *appHasPerm="PERM.supplierBillsUpdate" icon="edit" variant="edge" [title]="t('common.edit')"
                (clicked)="edit()" data-bill-edit></sa-btn>
            </div>
          </div>

          <!-- The money, exactly as the server counted it. -->
          <dl class="mb-5 grid gap-3 sm:grid-cols-3" data-bill-figures>
            <div class="rounded-lg border border-edge p-3">
              <dt class="text-xs text-ink-secondary">{{ t('lis.supplierBills.fields.amount') }}</dt>
              <dd class="text-lg font-semibold tabular-nums text-ink">{{ b.amount | money }}</dd>
            </div>
            <div class="rounded-lg border border-edge p-3">
              <dt class="text-xs text-ink-secondary">{{ t('lis.supplierBills.fields.paid') }}</dt>
              <dd class="text-lg font-semibold tabular-nums text-success-700 dark:text-success-300">{{ b.paidAmount | money }}</dd>
            </div>
            <div class="rounded-lg border border-edge p-3">
              <dt class="text-xs text-ink-secondary">{{ t('lis.supplierBills.fields.remaining') }}</dt>
              <dd class="text-lg font-semibold tabular-nums" [class.text-error-700]="remaining() > 0" data-bill-remaining>
                {{ remaining() | money }}
              </dd>
            </div>
          </dl>

          @if (remaining() > 0 && canPay) {
            <!-- A payment is an expense, dated the day the money went. -->
            <section class="mb-5 rounded-lg border border-edge p-3" data-bill-pay>
              <h4 class="mb-2 text-sm font-medium text-ink">{{ t('lis.supplierBills.pay') }}</h4>
              <div class="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <sa-control type="number" [min]="0" [max]="remaining()" [label]="t('lis.supplierBills.fields.paymentAmount')"
                  [ngModel]="payAmount()" [ngModelOptions]="{ standalone: true }" (ngModelChange)="payAmount.set($event)"
                  [hint]="t('lis.supplierBills.leftToPay', { amount: (remaining() | money) })" data-pay-amount></sa-control>
                <sa-select [label]="t('lis.expenses.fields.method')" [ngModel]="payMethod()" [ngModelOptions]="{ standalone: true }"
                  (ngModelChange)="payMethod.set($event)">
                  @for (method of methods; track method) {
                    <sa-option [value]="method" [label]="t('lis.paymentMethod.' + method)"></sa-option>
                  }
                </sa-select>
                <sa-datepicker [range]="false" [label]="t('lis.expenses.fields.date')" [ngModel]="payDate()"
                  [ngModelOptions]="{ standalone: true }" (ngModelChange)="payDate.set($event)"></sa-datepicker>
                <sa-control [label]="t('lis.expenses.fields.reference')" [ngModel]="payReference()"
                  [ngModelOptions]="{ standalone: true }" (ngModelChange)="payReference.set($event)"></sa-control>
              </div>
              <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p class="text-xs text-ink-secondary">{{ t('lis.supplierBills.payHint') }}</p>
                <div class="flex gap-2">
                  <sa-btn variant="edge" (clicked)="payAll()" data-pay-all>{{ t('lis.supplierBills.payAll') }}</sa-btn>
                  <sa-btn variant="primary" color="success" icon="money" [loading]="busy()" [disabled]="!payable()"
                    (clicked)="pay()" data-pay-submit>{{ t('lis.supplierBills.recordPayment') }}</sa-btn>
                </div>
              </div>
            </section>
          }

          <section data-bill-payments>
            <h4 class="mb-2 text-sm font-medium text-ink">{{ t('lis.supplierBills.payments') }}</h4>
            <ul class="divide-y divide-edge rounded-lg border border-edge text-sm">
              @for (payment of payments(); track payment._id) {
                <li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2" data-bill-payment>
                  <span class="text-xs text-ink-secondary">{{ payment.expenseDate | date: 'mediumDate' : 'UTC' }}</span>
                  <sa-badge color="neutral">{{ t('lis.paymentMethod.' + payment.method) }}</sa-badge>
                  <span class="font-mono text-xs text-ink-secondary">{{ payment.code }}</span>
                  @if (payment.reference) {
                    <span class="font-mono text-xs text-ink-secondary">{{ payment.reference }}</span>
                  }
                  <span class="ms-auto font-medium tabular-nums text-ink">{{ payment.amount | money }}</span>
                  <!-- Cancelling deletes the payment's expense: the amount goes back onto the bill. -->
                  <sa-btn *appHasPerm="PERM.expensesDelete" icon="delete" color="error" size="sm"
                    [title]="t('lis.supplierBills.cancelPayment')" [attr.aria-label]="t('lis.supplierBills.cancelPayment')"
                    (clicked)="cancelPayment(payment)" data-payment-cancel></sa-btn>
                </li>
              } @empty {
                <li class="px-3 py-6 text-center text-xs text-ink-secondary" data-bill-no-payments>{{ t('lis.supplierBills.noPayments') }}</li>
              }
            </ul>
            <p class="mt-2 text-xs text-ink-secondary">{{ t('lis.supplierBills.paymentsHint') }}</p>
          </section>

          @if (b.notes) {
            <p class="mt-4 whitespace-pre-line text-sm text-ink-secondary">{{ b.notes }}</p>
          }
        }

        <div modalFooter class="flex w-full items-center">
          <sa-btn class="ms-auto" (clicked)="close()">{{ t('common.back') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class SupplierBillDetailModal {
  protected readonly PERM = PERM;
  protected readonly methods = EXPENSE_METHODS;

  private readonly api = inject(SupplierBillsApi);
  private readonly expensesApi = inject(ExpensesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly modals = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject<SupplierBillDetailData>(DIALOG_DATA);
  private readonly billId = this.data.billId;

  /** Paying records an expense: both grants, as the server asks. */
  protected readonly canPay = ((permissions: PermissionsService) =>
    permissions.has(PERM.supplierBillsUpdate) && permissions.has(PERM.expensesCreate))(inject(PermissionsService));

  protected readonly bill = signal<SupplierBillRow | null>(null);
  protected readonly payments = signal<ExpenseRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** Something was written: the list behind refreshes on close. */
  private readonly changed = signal(false);

  protected readonly payAmount = signal<number | null>(null);
  protected readonly payMethod = signal<ExpenseMethod>('cash');
  protected readonly payDate = signal(localDay());
  protected readonly payReference = signal('');

  protected readonly supplier = computed(() => supplierOf(this.bill()?.supplier as SupplierRef));
  protected readonly remaining = computed(() => {
    const bill = this.bill();
    return bill ? billRemaining(bill) : 0;
  });
  protected readonly badge = computed(() => billBadge(this.bill() ?? { amount: 0, paidAmount: 0, billStatus: 'unpaid' }, localDay()));
  /** More than is left is refused by the server; stopped here first. */
  protected readonly payable = computed(() => {
    const amount = Number(this.payAmount()) || 0;
    return amount > 0 && amount <= this.remaining() && !this.busy();
  });

  constructor() {
    this.reload();
  }

  protected reload(): void {
    this.loading.set(true);
    forkJoin({ bill: this.api.get(this.billId), payments: this.api.payments(this.billId) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ bill, payments }) => {
          this.bill.set(bill);
          this.payments.set(payments ?? []);
          // The common case: pay what is left.
          this.payAmount.set(billRemaining(bill) || null);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.fail(error);
          this.loading.set(false);
        },
      });
  }

  protected payAll(): void {
    this.payAmount.set(this.remaining() || null);
  }

  protected pay(): void {
    if (!this.payable()) return;
    this.busy.set(true);
    this.serverError.set(null);
    const reference = this.payReference().trim();
    this.api
      .pay(this.billId, {
        amount: Number(this.payAmount()),
        method: this.payMethod(),
        expenseDate: expenseDay(this.payDate()),
        ...(reference ? { reference } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.changed.set(true);
          this.data.onChange?.();
          this.payReference.set('');
          this.toaster.show({
            message: this.transloco.translate('lis.supplierBills.paid'),
            icon: 'circle-check',
            type: 'success',
          });
          this.reload();
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  /**
   * Cancels one payment: deletes its EXPENSE, which gives the amount back to
   * the bill (the server recounts it) and takes it out of that day's figures.
   *
   * A payment dated on a day already CLOSED is refused — the closing counted
   * that cash — and the confirm keeps the server's reason on screen. Deleted
   * expenses can be restored from the expenses' deleted list, which puts the
   * payment back on the bill while it still has room.
   */
  protected cancelPayment(payment: ExpenseRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.supplierBills.cancelPaymentTitle',
        messageKey: 'lis.supplierBills.cancelPaymentMessage',
        color: 'error',
        action: () => this.expensesApi.remove(payment._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.changed.set(true);
        this.data.onChange?.();
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.supplierBills.paymentCancelled'),
          type: 'error',
        });
        this.reload();
      });
  }

  protected edit(): void {
    this.modals
      .open(SupplierBillFormModal, { data: { value: this.billId } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (!saved) return;
        this.changed.set(true);
        this.data.onChange?.();
        this.reload();
      });
  }

  protected close(): void {
    this.dialogRef.close(this.changed());
  }

  /** The server's words — a field's own message (the closed day, the overpayment) when it named one. */
  private fail(error: unknown): void {
    this.busy.set(false);
    const field =
      error instanceof ApiValidationError ? (Object.values(error.errors ?? {}).flat()[0] ?? null) : null;
    this.serverError.set(
      field ?? (error instanceof ApiError ? error.message : this.transloco.translate('common.error')),
    );
  }
}
