import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, Type, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Observable } from 'rxjs';
import { ApiValidationError } from '@space/core-http';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl, ToastService } from '@space/ui';

import { ObjectId } from '../../core/models/erp.models';

export interface RejectModalData {
  id: ObjectId;
  /** Anything with a `reject(id, reason?)` — leave requests and overtime claims. */
  api: Type<{ reject(id: ObjectId, rejectionReason?: string): Observable<unknown> }>;
  /** Copy differs per module: what releasing the request actually gives back. */
  ruleKey: string;
  rejectedToastKey: string;
}

/**
 * Refuse a request, with a reason.
 *
 * The reason is optional in both APIs but gets a modal rather than riding on a
 * confirm dialog, because it is the only place the refusal is ever explained —
 * a rejected request stays visible forever carrying whatever was written here.
 *
 * Shared between leave and overtime: both refuse only a PENDING request, both
 * take the same optional reason, and the only thing that differs is what the
 * rejection releases — which is why the explanatory copy is a parameter.
 */
@Component({
  selector: 'app-reject-request-modal',
  templateUrl: './reject-request-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, SaControl, Btn, Alert],
})
export class RejectRequestModal {
  protected readonly saving = signal(false);
  protected readonly problem = signal('');

  private readonly data = inject<RejectModalData>(DIALOG_DATA);
  protected readonly ruleKey = this.data.ruleKey;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(this.data.api);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.fb.group({ rejectionReason: this.fb.control('') });

  protected submit(): void {
    this.saving.set(true);
    this.problem.set('');

    const reason = this.form.controls.rejectionReason.value.trim();
    this.api
      .reject(this.data.id, reason || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.toaster.show({
            icon: 'circle-error',
            message: this.transloco.translate(this.data.rejectedToastKey),
            type: 'warning',
          });
          this.dialogRef.close(true);
        },
        // Only a pending request can be rejected; a second attempt is refused.
        error: (error: unknown) => {
          this.saving.set(false);
          this.problem.set(
            error instanceof ApiValidationError && error.message
              ? error.message
              : this.transloco.translate('factory.requests.notPending'),
          );
        },
      });
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
