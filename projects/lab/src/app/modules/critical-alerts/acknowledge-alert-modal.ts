import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { applyServerErrors } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Option, SaControl, Select, ToastService } from '@space/ui';

import { NOTIFICATION_CHANNELS } from '../../core/models/lis.enums';
import { CriticalAlertsApi } from '../results/data-access/results.api';
import { CriticalAlertRow } from '../results/data-access/results.models';

interface AlertModalData {
  alert: CriticalAlertRow;
  /** `acknowledge` = we reached someone; `fail` = nobody could be reached. */
  mode: 'acknowledge' | 'fail';
}

/**
 * Close out one critical alert (API guide section 5.7).
 *
 * Acknowledging records WHO took the call and through which channel — that
 * name is the regulatory evidence, so it is required. Marking failed requires
 * a note instead, describing what was attempted. Either way the transition is
 * one-way: acknowledging twice returns 400.
 */
@Component({
  selector: 'app-acknowledge-alert-modal',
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
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="isAcknowledge() ? t('lis.alerts.acknowledge') : t('lis.alerts.markFailed')"
        [subtitle]="subtitle()" size="sm" variant="top" [busy]="saving()">

        <sa-alert [color]="isAcknowledge() ? 'primary' : 'warning'" class="mb-4">
          {{ isAcknowledge() ? t('lis.alerts.acknowledgeHint') : t('lis.alerts.failHint') }}
        </sa-alert>

        @if (serverError(); as message) {
          <sa-alert color="error" class="mb-4">{{ message }}</sa-alert>
        }

        <form [formGroup]="form" class="grid gap-4">
          @if (isAcknowledge()) {
            <sa-select formControlName="channel" [required]="true"
              [label]="t('lis.alerts.fields.channel')">
              @for (channel of channels; track channel) {
                <sa-option [value]="channel" [label]="t('lis.channel.' + channel)"></sa-option>
              }
            </sa-select>

            <sa-control formControlName="receivedByName" [required]="true"
              [label]="t('lis.alerts.fields.receivedBy')"
              [hint]="t('lis.alerts.fields.receivedByHint')"></sa-control>
          }

          <sa-control type="textarea" [rows]="3" formControlName="notes"
            [required]="!isAcknowledge()"
            [label]="t('lis.alerts.fields.notes')"></sa-control>
        </form>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" [color]="isAcknowledge() ? 'success' : 'warning'"
            [loading]="saving()" [disabled]="form.invalid" (clicked)="submit()">
            {{ t('common.save') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class AcknowledgeAlertModal {
  private readonly api = inject(CriticalAlertsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly data = inject<AlertModalData>(DIALOG_DATA);

  protected readonly channels = NOTIFICATION_CHANNELS;
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly isAcknowledge = computed(() => this.data.mode === 'acknowledge');

  protected readonly subtitle = computed(() => {
    const alert = this.data.alert;
    return alert.value ? `${alert.value}` : '';
  });

  protected readonly form = this.fb.group({
    channel: this.fb.control<string>(
      'phone_call',
      this.data.mode === 'acknowledge' ? Validators.required : [],
    ),
    receivedByName: this.fb.control(
      '',
      this.data.mode === 'acknowledge' ? Validators.required : [],
    ),
    // Required only when marking failed — the note IS the evidence there.
    notes: this.fb.control('', this.data.mode === 'fail' ? Validators.required : []),
  });

  protected submit(): void {
    if (this.form.invalid || this.saving()) return;
    const { channel, receivedByName, notes } = this.form.getRawValue();
    const id = this.data.alert._id;

    this.saving.set(true);
    this.serverError.set(null);

    const request = this.isAcknowledge()
      ? this.api.acknowledge(id, {
          channel: channel as (typeof NOTIFICATION_CHANNELS)[number],
          receivedByName,
          notes: notes || null,
        })
      : this.api.markFailed(id, { notes });

    request.subscribe({
      next: () => {
        this.toaster.show({
          message: this.transloco.translate(
            this.isAcknowledge() ? 'lis.alerts.acknowledged' : 'lis.alerts.failed',
          ),
          icon: this.isAcknowledge() ? 'circle-check' : 'circle-warning',
          type: this.isAcknowledge() ? 'success' : 'warning',
        });
        this.dialogRef.close(true);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.showFailure(error);
      },
    });
  }

  /**
   * A 422 lands on its fields — each message under the control it is about —
   * and only what names no field of this form goes in the banner.
   */
  private showFailure(error: unknown): void {
    if (error instanceof ApiValidationError) {
      applyServerErrors(this.form, error);
      this.serverError.set((this.form.errors?.['server'] as string | undefined) ?? null);
      return;
    }
    this.serverError.set(
      error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
    );
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
