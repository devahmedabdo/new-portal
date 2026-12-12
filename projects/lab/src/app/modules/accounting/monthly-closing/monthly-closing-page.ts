import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Loading, ToastService } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { localDay } from '../data-access/accounting.models';
import { CommissionPaymentModal, CommissionPaymentData } from './commission-payment-modal';
import { MonthlyClosingApi } from './data-access/monthly-closing.api';
import {
  CommissionLine,
  CommissionParty,
  MonthlyClosingMonth,
  deviceZone,
  monthOf,
  shiftMonth,
} from './data-access/monthly-closing.models';

/**
 * The monthly closing (`/monthly-closing`) — one page per month.
 *
 * Above: the month's money — billed, collected, spent — and its PROFIT, which
 * sets what the doctors and their assistants EARNED for the month against it
 * (paid or not), so their payments are left out of the expenses there.
 * Below: every doctor's month — what he and his assistant earned, what has
 * been paid and what is left — with a payment for each. A payment is an
 * expense, so the daily closing counts it on the day it is dated.
 *
 * A month is closed once it is over: the close snapshots the figures and what
 * was earned, so a visit edited later moves nothing. What has been PAID stays
 * live — commissions are usually paid after the month.
 */
@Component({
  selector: 'app-monthly-closing-page',
  templateUrl: './monthly-closing-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Card,
    Btn,
    Badge,
    Alert,
    Loading,
    HasPermDirective,
    DatePipe,
    NgTemplateOutlet,
    MoneyPipe,
    LocalizedPipe,
  ],
  providers: [...provideModal()],
})
export class MonthlyClosingPage {
  protected readonly PERM = PERM;

  private readonly api = inject(MonthlyClosingApi);
  private readonly confirm = inject(ConfirmService);
  private readonly modals = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly zone = deviceZone();
  private readonly thisMonth = monthOf(localDay());

  /** Paying records an expense: both grants, as the server asks. */
  protected readonly canPay = ((permissions: PermissionsService) =>
    permissions.has(PERM.monthlyClosingUpdate) && permissions.has(PERM.expensesCreate))(inject(PermissionsService));

  /** Last month by default: the one to close and to pay. */
  protected readonly month = signal(shiftMonth(this.thisMonth, -1));
  protected readonly data = signal<MonthlyClosingMonth | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  /** The month as a date, for the heading (the 15th, so no zone can move it to another month). */
  protected readonly monthDate = computed(() => `${this.month()}-15T12:00:00`);
  protected readonly isLatest = computed(() => this.month() >= this.thisMonth);

  protected readonly rows = computed(() => this.data()?.commissions.rows ?? []);
  /** The assistant columns, only when some doctor of the month has one or earned them something. */
  protected readonly showAssistant = computed(() =>
    this.rows().some((row) => !!row.assistantName || row.assistantEarned > 0 || row.assistantPaid > 0),
  );

  constructor() {
    this.load();
  }

  protected step(months: number): void {
    const next = shiftMonth(this.month(), months);
    if (next > this.thisMonth) return;
    this.month.set(next);
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api
      .month(this.month(), this.zone)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.data.set(null);
          this.error.set(error instanceof ApiError ? error.message : this.transloco.translate('common.error'));
          this.loading.set(false);
        },
      });
  }

  /** Who closed a closed month, when the server populated it. */
  protected closerOf(data: MonthlyClosingMonth) {
    return data.closedBy && typeof data.closedBy === 'object' ? data.closedBy : null;
  }

  /** Not undone, so it asks first; the dialog holds the wait and a refusal. */
  protected close(): void {
    const month = this.month();
    void this.confirm
      .ask({
        titleKey: 'lis.monthlyClosing.closeTitle',
        messageKey: 'lis.monthlyClosing.closeMessage',
        color: 'warning',
        action: () => this.api.close(month, this.zone),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('lis.monthlyClosing.closed'),
          icon: 'circle-check',
          type: 'success',
        });
        this.load();
      });
  }

  /** Pays the doctor or the assistant — the modal shows what is left and what was paid. */
  protected pay(line: CommissionLine, party: CommissionParty): void {
    const data: CommissionPaymentData = {
      month: this.month(),
      tz: this.zone,
      line,
      party,
      onChange: (month) => this.data.set(month),
    };
    this.modals.open(CommissionPaymentModal, { data }, 'top');
  }
}
