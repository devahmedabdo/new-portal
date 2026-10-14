import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Datepicker, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { AttendanceDevicesApi } from '../data-access/hr.api';
import {
  AttendanceDeviceProbe,
  AttendancePullResult,
} from '../data-access/hr.models';

export interface DevicePullData {
  id: ObjectId;
  name: string;
}

/**
 * Read a window of punches off a terminal the ERP dials.
 *
 * ## Why the result is a screen and not a toast
 *
 * A pull answers four different questions at once, and three of them are
 * invisible in a success message:
 *
 * - **How many events the reader held**, against how many of them were actual
 *   punches. The gap is people the device did not recognise, and a rising gap
 *   is the first sign that somebody's finger has stopped working — long before
 *   they complain that their attendance is wrong.
 * - **What ingestion did with each punch**: a `failed` row is an employee whose
 *   `deviceUserId` is not set, which is a one-field fix the operator can make
 *   immediately if they are told whose number it was.
 * - **The terminal's clock.** See below.
 *
 * ## The clock is shown before the pull, not only after it
 *
 * The probe runs when the modal opens, so the skew is on screen while somebody
 * is still choosing a date range. A terminal that is months out produces a full
 * set of perfectly plausible rows filed under the wrong days — the server
 * refuses past ten minutes, and this shows the number so the refusal is
 * expected rather than mysterious.
 */
@Component({
  selector: 'app-device-pull-modal',
  templateUrl: './device-pull-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Datepicker,
    Badge,
    Btn,
    Alert,
  ],
})
export class DevicePullModal {
  protected readonly data = inject<DevicePullData>(DIALOG_DATA);

  protected readonly probing = signal(true);
  protected readonly pulling = signal(false);
  protected readonly probe = signal<AttendanceDeviceProbe | null>(null);
  protected readonly result = signal<AttendancePullResult | null>(null);
  protected readonly problem = signal('');

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(AttendanceDevicesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Defaults to today, which is what "somebody just punched and I want to see
   * it" means — the reason the button exists at all. A wider catch-up is a
   * range somebody types.
   */
  protected readonly form = this.fb.group({
    from: this.fb.control(today(), Validators.required),
    to: this.fb.control(today(), Validators.required),
    ignoreClockSkew: this.fb.control(false),
  });

  /** Minutes, as a positive number — the direction is a separate message. */
  protected readonly skew = computed(() => {
    const minutes = this.probe()?.clockSkewMinutes;
    return minutes === undefined ? null : Math.abs(minutes);
  });

  protected readonly deviceAhead = computed(
    () => (this.probe()?.clockSkewMinutes ?? 0) > 0,
  );

  /**
   * Whether the clock is far enough out to matter.
   *
   * Mirrors `PULL_MAX_CLOCK_SKEW_MINUTES` on the server, which is the threshold
   * that actually refuses. A stricter number here would warn about pulls that
   * succeed; a looser one would stay quiet about pulls that are refused, and
   * the second is what makes people stop trusting the screen.
   */
  protected readonly clockIsOut = computed(() => (this.skew() ?? 0) > 10);

  /** The attempts the reader turned away — events that named nobody. */
  protected readonly rejected = computed(() => {
    const result = this.result();
    return result ? result.events - result.total : 0;
  });

  constructor() {
    this.api
      .probe(this.data.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (probe) => {
          this.probe.set(probe);
          this.probing.set(false);
        },
        error: (error: unknown) => {
          this.probing.set(false);
          this.fail(error);
        },
      });
  }

  protected run(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    this.pulling.set(true);
    this.problem.set('');

    this.api
      .pull(this.data.id, {
        from: `${v.from}T00:00:00`,
        // The whole of the end day, not its midnight — a range of one day that
        // stopped at 00:00:00 would return nothing and look like a dead reader.
        to: `${v.to}T23:59:59`,
        ignoreClockSkew: v.ignoreClockSkew,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.pulling.set(false);
          this.result.set(result);
          this.toaster.show({
            icon: 'check-mark',
            message: this.transloco.translate('factory.attendanceDevices.pulled'),
            type: 'success',
          });
        },
        error: (error: unknown) => {
          this.pulling.set(false);
          this.fail(error);
        },
      });
  }

  /** Closes with whether anything landed, so the list refreshes only if so. */
  protected close(): void {
    this.dialogRef.close(!!this.result());
  }

  private fail(error: unknown): void {
    this.problem.set(
      error instanceof ApiValidationError && error.message
        ? error.message
        : this.transloco.translate('common.error'),
    );
  }
}

/** `yyyy-MM-dd` in LOCAL time — `toISOString()` would shift the day. */
function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
