import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space-ui/modal';
import { Btn, Option, SaControl, Select, Selection, ToastService } from '@space-ui/ui';

import { Id } from '../../../core/models/hd.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CS_PERIODIC_STATUSES } from '../data-access/customer-success.models';

export interface FollowUpData {
  registerId: Id;
}

/**
 * Records the outcome of a routine check-in.
 *
 * `finish_periodic` is the consequential half: it closes the cycle and takes
 * the client out of the periodic queue until the next one is due. Leaving it
 * unticked records the attempt but keeps them in the queue, which is the right
 * default for a call that did not reach anyone.
 */
@Component({
  selector: 'app-follow-up-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Btn,
    SaControl,
    Select,
    Option,
    Selection,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('hd.cs.actions.followUp')" size="md" variant="top">
        <form [formGroup]="form" (ngSubmit)="submit()" class="grid gap-4">
          <sa-select
            formControlName="periodic_status"
            [required]="true"
            [label]="t('hd.cs.actions.fields.clientStatus')"
          >
            @for (status of statuses; track status) {
              <sa-option [value]="status" [label]="t('hd.cs.periodicStatus.' + status)"></sa-option>
            }
          </sa-select>

          <sa-control
            type="textarea"
            [rows]="4"
            formControlName="comment"
            [required]="true"
            [label]="t('hd.cs.actions.fields.followUpNote')"
            [placeholder]="t('hd.cs.actions.fields.followUpNotePlaceholder')"
          ></sa-control>

          <sa-selection formControlName="finish_periodic" type="checkbox">
            {{ t('hd.cs.actions.fields.finishPeriodic') }}
          </sa-selection>
          <span class="-mt-2 text-xs text-ink-muted">
            {{ t('hd.cs.actions.fields.finishPeriodicHint') }}
          </span>
        </form>

        <div modalFooter class="flex justify-end">
          <sa-btn variant="primary" color="success" icon="check-mark" [disabled]="form.invalid" [loading]="submitting()" (clicked)="submit()">
            {{ t('hd.cs.actions.followUp') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class FollowUpModal {
  protected readonly statuses = CS_PERIODIC_STATUSES;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CustomerSuccessApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject<FollowUpData>(DIALOG_DATA);

  protected readonly submitting = signal(false);

  protected readonly form = this.fb.group({
    periodic_status: this.fb.control<number | null>(null, Validators.required),
    comment: this.fb.control('', Validators.required),
    finish_periodic: this.fb.control(false),
  });

  protected submit(): void {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.submitting.set(true);

    this.api
      .completeFollowUp({
        register_id: this.data.registerId,
        periodic_status: value.periodic_status!,
        comment: value.comment,
        finish_periodic: value.finish_periodic,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (log) => {
          this.submitting.set(false);
          this.toaster.show({
            message: this.transloco.translate('hd.cs.actions.followUpDone'),
            icon: 'circle-check',
            type: 'success',
          });
          this.dialogRef.close(log ?? true);
        },
        error: () => this.submitting.set(false),
      });
  }
}
