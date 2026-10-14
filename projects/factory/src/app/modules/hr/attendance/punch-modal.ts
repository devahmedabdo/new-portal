import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { Alert, Btn, Datepicker, Option, SaControl, Select, ToastService } from '@space/ui';
import { ModalShell } from '@space/ui-modal';

import { ObjectId } from '../../../core/models/erp.models';
import { AttendanceApi } from '../data-access/hr.api';
import { PunchPayload } from '../data-access/hr.models';

export interface PunchModalData {
  /** Which half of the day this records. */
  direction: 'in' | 'out';
}

/**
 * Record an arrival or a departure — the live path.
 *
 * `at` is optional and defaults to NOW, which is what a wall terminal sends. A
 * clerk fixing a missed punch supplies it, so the field is offered but left
 * empty.
 *
 * WHICH DAY THE PUNCH LANDS ON IS THE SERVER'S DECISION, and it is not always
 * the calendar day. For a shift crossing midnight the boundary is the midpoint
 * of the off-shift gap, so a 07:40 clock-out files against the day the night
 * shift started — using the shift's end time instead would file it on the wrong
 * day, which is precisely the overtime case that matters. This form sends the
 * instant and nothing else.
 *
 * A SECOND CHECK-IN IS REFUSED rather than overwriting the first: moving an
 * arrival time silently rewrites the lateness. Correcting one is a edit on the
 * row itself, not another punch.
 */
@Component({
  selector: 'app-punch-modal',
  templateUrl: './punch-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Datepicker,
    Select,
    Option,
    Btn,
    Alert,
  ],
})
export class PunchModal {
  protected readonly direction = inject<PunchModalData>(DIALOG_DATA).direction;
  protected readonly saving = signal(false);
  protected readonly problem = signal('');

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(AttendanceApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.fb.group({
    employeeId: this.fb.control<ObjectId | null>(null, Validators.required),
    // Empty means now — the terminal's own behaviour.
    at: this.fb.control(''),
    deviceId: this.fb.control(''),
    notes: this.fb.control(''),
  });

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    const payload: PunchPayload = {
      employeeId: v.employeeId as ObjectId,
      // `source` is left off: the server defaults it to `manual`, which is what
      // anything typed through this API is by definition.
      ...(v.at.trim() ? { at: v.at.trim() } : {}),
      ...(v.deviceId.trim() ? { deviceId: v.deviceId.trim() } : {}),
      ...(this.direction === 'in' && v.notes.trim() ? { notes: v.notes.trim() } : {}),
    };

    this.saving.set(true);
    this.problem.set('');

    const call =
      this.direction === 'in' ? this.api.checkIn(payload) : this.api.checkOut(payload);

    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate(
            this.direction === 'in' ? 'factory.punch.checkedIn' : 'factory.punch.checkedOut',
          ),
          type: 'success',
        });
        this.dialogRef.close(true);
      },
      /*
       * The refusals here are the interesting part — checking in twice, or out
       * with nothing open — and 422 is silent globally, so they are rendered in
       * the modal rather than vanishing. The server's message is already
       * translated, so it is shown verbatim.
       */
      error: (error: unknown) => {
        this.saving.set(false);
        this.problem.set(
          error instanceof ApiValidationError && error.message
            ? error.message
            : this.transloco.translate('common.error'),
        );
      },
    });
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
