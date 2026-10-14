import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Option, SaControl, Select, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { LeaveBalancesApi } from '../data-access/hr.api';
import { OpenYearResult } from '../data-access/hr.models';

/**
 * Open a leave year for one employee — the normal way to set somebody up.
 *
 * One balance per BALANCE-TRACKING leave type, each seeded from that type's
 * `defaultDays`. Types that track no balance get no row, by design: there is no
 * entitlement to run out of.
 *
 * IT IS IDEMPOTENT, and the screen says so rather than warning about running it
 * twice. A type that already has a row for the year is left exactly as it is —
 * including an entitlement somebody raised by hand — which is precisely what
 * makes re-running it the way to backfill after adding a leave type mid-year.
 * The result reports created and existing separately so the outcome is visible.
 */
@Component({
  selector: 'app-open-year-modal',
  templateUrl: './open-year-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Select,
    Option,
    Btn,
    Alert,
  ],
})
export class OpenYearModal {
  protected readonly saving = signal(false);
  protected readonly result = signal<OpenYearResult | null>(null);

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(LeaveBalancesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.fb.group({
    employeeId: this.fb.control<ObjectId | null>(null, Validators.required),
    year: this.fb.control<number | string>(new Date().getFullYear(), Validators.required),
  });

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { employeeId, year } = this.form.getRawValue();
    const parsed = Number(year);
    if (!Number.isFinite(parsed)) return;

    this.saving.set(true);
    this.api
      .openYear(employeeId as ObjectId, Math.trunc(parsed))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          this.result.set(res);
          this.toaster.show({
            icon: 'check-mark',
            message: this.transloco.translate('factory.leaveBalances.openYearDone', {
              created: res.created,
              existing: res.existing,
            }),
            type: 'success',
          });
        },
        error: () => this.saving.set(false),
      });
  }

  /** Closes with `true` only when something was written, so the list re-reads. */
  protected close(): void {
    this.dialogRef.close((this.result()?.created ?? 0) > 0);
  }
}
