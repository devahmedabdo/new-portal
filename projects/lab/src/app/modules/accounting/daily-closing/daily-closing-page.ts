import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Datepicker, Loading, ToastService } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { DailyClosingApi } from '../data-access/accounting.api';
import { DailyClosingSummary, localDay } from '../data-access/accounting.models';

/**
 * Daily closing (`/daily-closing`) — API guide section 6.4.
 *
 * Reads one day's figures and closes today. An open day shows the same figures
 * worked out live, so the drawer is reconciled BEFORE it is closed: cash taken,
 * cash paid out (expenses, 6.5), and what the drawer should therefore hold.
 * A closed day shows the snapshot the close took, which nothing edited since
 * can move, and who took it.
 *
 * The server closes only TODAY, so the close is offered on today while it is
 * still open. Closing is irreversible, so it goes through a confirm.
 */
@Component({
  selector: 'app-daily-closing-page',
  templateUrl: './daily-closing-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    Card,
    Btn,
    Badge,
    Alert,
    Loading,
    Datepicker,
    HasPermDirective,
    DatePipe,
    MoneyPipe,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
  ],
})
export class DailyClosingPage {
  protected readonly PERM = PERM;

  private readonly api = inject(DailyClosingApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly date = signal<string>(localDay());
  protected readonly summary = signal<DailyClosingSummary | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  /** The close is offered on today only, and only while it is open. */
  protected readonly canClose = computed(
    () => this.date() === localDay() && this.summary()?.status === 'open',
  );

  /** The takings by method, in the order a cashier counts them. */
  protected readonly byMethod = computed(() => {
    const s = this.summary();
    if (!s) return [];
    return [
      { method: 'cash', amount: s.totalCash ?? 0 },
      { method: 'card', amount: s.totalCard ?? 0 },
      { method: 'bank_transfer', amount: s.totalBankTransfer ?? 0 },
    ];
  });

  constructor() {
    this.load();
  }

  protected pickDate(value: string | null): void {
    if (!value) return;
    this.date.set(value);
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);

    this.api
      .summary(this.date())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => {
          this.summary.set(summary);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.summary.set(null);
          this.error.set(
            error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
          );
          this.loading.set(false);
        },
      });
  }

  /** Who closed a closed day, when the server populated it. */
  protected closerOf(summary: DailyClosingSummary) {
    return summary.closedBy && typeof summary.closedBy === 'object' ? summary.closedBy : null;
  }

  /**
   * Close the day. Irreversible, so it asks first — and the dialog holds the
   * wait AND a refusal ("already closed"), keeping the figures on the page
   * rather than swapping them for an error banner behind the dialog.
   */
  protected close(): void {
    void this.confirm
      .ask({
        titleKey: 'lis.dailyClosing.closeTitle',
        messageKey: 'lis.dailyClosing.closeMessage',
        color: 'warning',
        action: () => this.api.close(),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('lis.dailyClosing.closed'),
          icon: 'circle-check',
          type: 'success',
        });
        this.load();
      });
  }
}
