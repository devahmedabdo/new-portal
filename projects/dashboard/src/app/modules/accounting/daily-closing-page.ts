import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, throwError } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { HasPermDirective } from '@space-core-permissions';
import { ConfirmService, provideModal } from '@space-ui/modal';
import { Alert, Badge, Breadcrumb, Btn, Card, Datepicker, Loading, PageTitle, provideBreadcrumb, ToastService } from '@space-ui/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { DailyClosingApi } from './data-access/accounting.api';
import { DailyClosingSummary } from './data-access/accounting.models';

/** `yyyy-MM-dd` for today, the date the summary opens on. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Daily closing (`/daily-closing`) — API guide section 6.4.
 *
 * Two endpoints: read the day's figures (`/summary?date=`, where `date` is
 * required), then close it (`/close`). Closing is irreversible, so it goes
 * through a confirm.
 */
@Component({
  selector: 'app-daily-closing-page',
  templateUrl: './daily-closing-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    Breadcrumb,
    PageTitle,
    Card,
    Btn,
    Badge,
    Alert,
    Loading,
    Datepicker,
    HasPermDirective,
    DatePipe,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.dailyClosing.title', link: ['/daily-closing'] }]),
  ],
})
export class DailyClosingPage {
  protected readonly PERM = PERM;

  private readonly api = inject(DailyClosingApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly date = signal<string>(today());
  protected readonly summary = signal<DailyClosingSummary | null>(null);
  protected readonly loading = signal(false);
  protected readonly closing = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Collected against invoiced — the number the cashier reconciles on. */
  protected readonly outstanding = computed(() => {
    const s = this.summary();
    return s ? s.totalInvoiced - s.totalCollected : 0;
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

  /** Close the day. Irreversible, so it asks first. */
  protected close(): void {
    void this.confirm
      .ask({
        titleKey: 'lis.dailyClosing.closeTitle',
        messageKey: 'lis.dailyClosing.closeMessage',
        color: 'warning',
        // The dialog holds the wait, so the page no longer needs a flag of its
        // own to know a close is in flight.
        action: () =>
          this.api.close().pipe(
            catchError((error: unknown) => {
              this.error.set(
                error instanceof ApiError
                  ? error.message
                  : this.transloco.translate('common.error'),
              );
              return throwError(() => error);
            }),
          ),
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
