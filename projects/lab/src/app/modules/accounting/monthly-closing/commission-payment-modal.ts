import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Datepicker, Loading, Option, SaControl, Select, ToastService } from '@space/ui';

import { EXPENSE_METHODS, ExpenseMethod } from '../../../core/models/lis.enums';
import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { ExpensesApi } from '../data-access/accounting.api';
import { ExpenseRow, expenseDay, localDay } from '../data-access/accounting.models';
import { MonthlyClosingApi } from './data-access/monthly-closing.api';
import { CommissionLine, CommissionParty, MonthlyClosingMonth, leftFor } from './data-access/monthly-closing.models';

export interface CommissionPaymentData {
  month: string;
  tz: string;
  line: CommissionLine;
  party: CommissionParty;
  /** Called with the recounted month the moment a payment is made, so the page behind refreshes at once. */
  onChange?: (month: MonthlyClosingMonth) => void;
}

/**
 * Paying one doctor's — or his assistant's — commission for a month, and the
 * payments already made for it.
 *
 * A payment is an EXPENSE: counted by the daily closing on the day it is
 * dated, refused on a day already closed (the server says so at the date), and
 * cancelled by deleting it. What is earned, paid and left are the server's,
 * re-read after every change rather than adjusted here.
 */
@Component({
  selector: 'app-commission-payment-modal',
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
      <sa-modal-shell [title]="t('lis.monthlyClosing.payTitle.' + party)" [subtitle]="payee()" size="lg" variant="top" [busy]="busy()">
        @if (serverError(); as message) {
          <sa-alert color="error" class="mb-4 block" data-commission-error>{{ message }}</sa-alert>
        }

        @if (party === 'assistant') {
          <p class="mb-3 text-xs text-ink-secondary">{{ t('lis.monthlyClosing.assistantOf', { doctor: line().doctor.name }) }}</p>
        }

        <dl class="mb-5 grid gap-3 sm:grid-cols-3" data-commission-figures>
          <div class="rounded-lg border border-edge p-3">
            <dt class="text-xs text-ink-secondary">{{ t('lis.monthlyClosing.columns.earned') }}</dt>
            <dd class="text-lg font-semibold tabular-nums text-ink">{{ earned() | money }}</dd>
          </div>
          <div class="rounded-lg border border-edge p-3">
            <dt class="text-xs text-ink-secondary">{{ t('lis.monthlyClosing.columns.paid') }}</dt>
            <dd class="text-lg font-semibold tabular-nums text-success-700 dark:text-success-300">{{ paid() | money }}</dd>
          </div>
          <div class="rounded-lg border border-edge p-3">
            <dt class="text-xs text-ink-secondary">{{ t('lis.monthlyClosing.columns.left') }}</dt>
            <dd class="text-lg font-semibold tabular-nums" [class.text-warning-700]="remaining() > 0"
              [class.text-error-700]="remaining() < 0" data-commission-left>
              {{ remaining() | money }}
            </dd>
          </div>
        </dl>

        @if (left() > 0) {
          <section class="mb-5 rounded-lg border border-edge p-3" data-commission-pay>
            <h4 class="mb-2 text-sm font-medium text-ink">{{ t('lis.monthlyClosing.pay') }}</h4>
            <div class="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <sa-control type="number" [min]="0" [max]="left()" [label]="t('lis.monthlyClosing.amount')"
                [ngModel]="payAmount()" [ngModelOptions]="{ standalone: true }" (ngModelChange)="payAmount.set($event)"
                [hint]="t('lis.monthlyClosing.leftToPay', { amount: (left() | money) })" data-pay-amount></sa-control>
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
              <p class="text-xs text-ink-secondary">{{ t('lis.monthlyClosing.payHint') }}</p>
              <div class="flex gap-2">
                <sa-btn variant="edge" (clicked)="payAll()" data-pay-all>{{ t('lis.monthlyClosing.payAll') }}</sa-btn>
                <sa-btn variant="primary" color="success" icon="money" [loading]="busy()" [disabled]="!payable()"
                  (clicked)="pay()" data-pay-submit>{{ t('lis.monthlyClosing.recordPayment') }}</sa-btn>
              </div>
            </div>
          </section>
        }

        <section data-commission-payments>
          <h4 class="mb-2 text-sm font-medium text-ink">{{ t('lis.monthlyClosing.payments') }}</h4>
          @if (loading()) {
            <sa-loading></sa-loading>
          } @else {
            <ul class="divide-y divide-edge rounded-lg border border-edge text-sm">
              @for (payment of payments(); track payment._id) {
                <li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2" data-commission-payment>
                  <span class="text-xs text-ink-secondary">{{ payment.expenseDate | date: 'mediumDate' : 'UTC' }}</span>
                  <sa-badge color="neutral">{{ t('lis.paymentMethod.' + payment.method) }}</sa-badge>
                  <span class="font-mono text-xs text-ink-secondary">{{ payment.code }}</span>
                  @if (payment.reference) {
                    <span class="font-mono text-xs text-ink-secondary">{{ payment.reference }}</span>
                  }
                  <span class="ms-auto font-medium tabular-nums text-ink">{{ payment.amount | money }}</span>
                  <!-- Cancelling deletes the payment's expense: the amount is owed again. -->
                  <sa-btn *appHasPerm="PERM.expensesDelete" icon="delete" color="error" size="sm"
                    [title]="t('lis.monthlyClosing.cancelPayment')" [attr.aria-label]="t('lis.monthlyClosing.cancelPayment')"
                    (clicked)="cancelPayment(payment)" data-payment-cancel></sa-btn>
                </li>
              } @empty {
                <li class="px-3 py-6 text-center text-xs text-ink-secondary" data-no-payments>{{ t('lis.monthlyClosing.noPayments') }}</li>
              }
            </ul>
          }
          <p class="mt-2 text-xs text-ink-secondary">{{ t('lis.monthlyClosing.paymentsHint') }}</p>
        </section>

        <div modalFooter class="flex w-full items-center">
          <sa-btn class="ms-auto" (clicked)="close()">{{ t('common.back') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class CommissionPaymentModal {
  protected readonly PERM = PERM;
  protected readonly methods = EXPENSE_METHODS;

  private readonly api = inject(MonthlyClosingApi);
  private readonly expensesApi = inject(ExpensesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly dialogRef = inject(DialogRef);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject<CommissionPaymentData>(DIALOG_DATA);

  protected readonly party = this.data.party;
  protected readonly line = signal<CommissionLine>(this.data.line);
  protected readonly payments = signal<ExpenseRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly payAmount = signal<number | null>(leftFor(this.data.line, this.data.party) || null);
  protected readonly payMethod = signal<ExpenseMethod>('cash');
  protected readonly payDate = signal(localDay());
  protected readonly payReference = signal('');

  protected readonly payee = computed(() =>
    this.party === 'doctor' ? this.line().doctor.name : (this.line().assistantName ?? '—'),
  );
  protected readonly earned = computed(() =>
    this.party === 'doctor' ? this.line().doctorEarned : this.line().assistantEarned,
  );
  protected readonly paid = computed(() => (this.party === 'doctor' ? this.line().doctorPaid : this.line().assistantPaid));
  protected readonly remaining = computed(() =>
    this.party === 'doctor' ? this.line().doctorRemaining : this.line().assistantRemaining,
  );
  /** What may still be paid — never below 0. */
  protected readonly left = computed(() => leftFor(this.line(), this.party));
  /** More than is left is refused by the server; stopped here first. */
  protected readonly payable = computed(() => {
    const amount = Number(this.payAmount()) || 0;
    return amount > 0 && amount <= this.left() && !this.busy();
  });

  constructor() {
    this.loadPayments();
  }

  protected payAll(): void {
    this.payAmount.set(this.left() || null);
  }

  protected pay(): void {
    if (!this.payable()) return;
    this.busy.set(true);
    this.serverError.set(null);
    const reference = this.payReference().trim();
    this.api
      .pay({
        month: this.data.month,
        tz: this.data.tz,
        doctor: this.line().doctor._id,
        party: this.party,
        amount: Number(this.payAmount()),
        method: this.payMethod(),
        expenseDate: expenseDay(this.payDate()),
        ...(reference ? { reference } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ line, month }) => {
          this.busy.set(false);
          this.line.set(line);
          this.data.onChange?.(month);
          this.payReference.set('');
          this.payAmount.set(leftFor(line, this.party) || null);
          this.toaster.show({
            message: this.transloco.translate('lis.monthlyClosing.paid'),
            icon: 'circle-check',
            type: 'success',
          });
          this.loadPayments();
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  /**
   * Cancels one payment by deleting its EXPENSE — the amount is owed again. A
   * payment dated on a closed DAY is refused (that day's closing counted the
   * cash), and the confirm keeps the server's reason on screen.
   */
  protected cancelPayment(payment: ExpenseRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.monthlyClosing.cancelPaymentTitle',
        messageKey: 'lis.monthlyClosing.cancelPaymentMessage',
        color: 'error',
        action: () => this.expensesApi.remove(payment._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.monthlyClosing.paymentCancelled'),
          type: 'error',
        });
        // The line is recounted from the month: read it again, with the payments.
        this.refreshLine();
      });
  }

  protected close(): void {
    this.dialogRef.close();
  }

  private loadPayments(): void {
    this.loading.set(true);
    this.api
      .payments(this.data.month, { doctor: this.line().doctor._id, party: this.party })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (payments) => {
          this.payments.set(payments ?? []);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.fail(error);
          this.loading.set(false);
        },
      });
  }

  private refreshLine(): void {
    this.api
      .month(this.data.month, this.data.tz)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (month) => {
          const line = month.commissions.rows.find((row) => row.doctor._id === this.line().doctor._id);
          if (line) this.line.set(line);
          // No row: nothing earned and nothing paid any more.
          else this.line.set({ ...this.line(), doctorPaid: 0, doctorRemaining: 0, assistantPaid: 0, assistantRemaining: 0, payments: 0 });
          this.payAmount.set(this.left() || null);
          this.data.onChange?.(month);
          this.loadPayments();
        },
        error: (error: unknown) => this.fail(error),
      });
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
