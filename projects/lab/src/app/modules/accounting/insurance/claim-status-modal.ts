import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { applyServerErrors } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Option, SaControl, Select, ToastService } from '@space/ui';

import { INSURANCE_CLAIM_STATUSES, InsuranceClaimStatus } from '../../../core/models/lis.enums';
import { InsuranceClaimsApi } from '../data-access/accounting.api';
import { InsuranceClaimRow } from '../data-access/accounting.models';

interface ClaimModalData {
  claim: InsuranceClaimRow;
}

/**
 * Move a claim through its status flow (API guide section 6.3).
 *
 * `rejectionReason` is only meaningful on a rejection, so the field appears —
 * and becomes required — only when `rejected` is picked.
 */
@Component({
  selector: 'app-claim-status-modal',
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
      <sa-modal-shell [title]="t('lis.claims.changeStatus')" size="sm" variant="top" [busy]="saving()">
        @if (serverError(); as message) {
          <sa-alert color="error" class="mb-4">{{ message }}</sa-alert>
        }

        <form [formGroup]="form" class="grid gap-4">
          <sa-select formControlName="status" [required]="true" [label]="t('common.status')">
            @for (status of statuses; track status) {
              <sa-option [value]="status" [label]="t('lis.claim.' + status)"></sa-option>
            }
          </sa-select>

          @if (isRejection()) {
            <sa-control type="textarea" [rows]="3" formControlName="rejectionReason"
              [required]="true" [label]="t('lis.claims.fields.rejectionReason')"></sa-control>
          }

          <sa-control type="textarea" [rows]="2" formControlName="notes"
            [label]="t('lis.claims.fields.notes')"></sa-control>
        </form>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="success" [loading]="saving()" [disabled]="form.invalid"
            (clicked)="submit()">{{ t('common.save') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class ClaimStatusModal {
  private readonly api = inject(InsuranceClaimsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly claim = inject<ClaimModalData>(DIALOG_DATA).claim;

  protected readonly statuses = INSURANCE_CLAIM_STATUSES;
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly form = this.fb.group({
    status: this.fb.control<string>(this.claim.status, Validators.required),
    rejectionReason: this.fb.control<string>(this.claim.rejectionReason ?? ''),
    notes: this.fb.control<string>(this.claim.notes ?? ''),
  });

  /** Tracks the picked status so the reason field can appear for rejections. */
  private readonly picked = signal<string>(this.claim.status);
  protected readonly isRejection = computed(() => this.picked() === 'rejected');

  constructor() {
    this.form.get('status')?.valueChanges.subscribe((status: string) => {
      this.picked.set(status);
      const reason = this.form.get('rejectionReason');
      // The reason is the record of WHY a claim failed — required there only.
      reason?.setValidators(status === 'rejected' ? [Validators.required] : []);
      reason?.updateValueAndValidity();
    });
  }

  protected submit(): void {
    if (this.form.invalid || this.saving()) return;
    const { status, rejectionReason, notes } = this.form.getRawValue();

    this.saving.set(true);
    this.serverError.set(null);

    this.api
      .setStatus(this.claim._id, {
        status: status as InsuranceClaimStatus,
        rejectionReason: status === 'rejected' ? rejectionReason : null,
        notes: notes || null,
      })
      .subscribe({
        next: () => {
          this.toaster.show({
            message: this.transloco.translate('lis.claims.statusChanged'),
            icon: 'circle-check',
            type: 'success',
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
