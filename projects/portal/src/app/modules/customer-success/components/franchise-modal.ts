import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space-core-http';
import { applyServerErrors } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Alert, Btn, SaControl, ToastService } from '@space-ui/ui';

import { Uuid } from '../../../core/models/hd.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';

export interface FranchiseData {
  registerUuid: Uuid;
}

/**
 * Links another company to this one as a franchise.
 *
 * Two calls, one form: the first sends a confirmation code to the other
 * company's owner, the second redeems it. Both take the same company code, so
 * the second field simply appears once the first step has run.
 *
 * The legacy UI for this was unreachable — every card on its actions screen
 * opened the ticket form — so this flow has never actually been exercised. See
 * the note on `FRANCHISE_TEST_FLAG` in the API client before trusting it.
 */
@Component({
  selector: 'app-franchise-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Alert, Btn, SaControl],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('hd.cs.actions.attachFranchise')" size="md" variant="top">
        <form [formGroup]="form" (ngSubmit)="submit()" class="grid gap-4">
          @if (errorMessage(); as message) {
            <sa-alert color="error" icon="circle-error">{{ message }}</sa-alert>
          }

          <sa-alert color="primary" icon="circle-info">
            {{
              awaitingCode()
                ? t('hd.cs.actions.franchiseConfirmHint')
                : t('hd.cs.actions.franchiseRequestHint')
            }}
          </sa-alert>

          <sa-control
            formControlName="register"
            [required]="true"
            [readonly]="awaitingCode()"
            [label]="t('hd.cs.actions.fields.companyCode')"
            [placeholder]="t('hd.cs.actions.fields.companyCodePlaceholder')"
          ></sa-control>

          @if (awaitingCode()) {
            <sa-control
              formControlName="code"
              [required]="true"
              [label]="t('hd.cs.actions.fields.confirmCode')"
            ></sa-control>
          }
        </form>

        <div modalFooter class="flex items-center justify-end gap-2">
          @if (awaitingCode()) {
            <sa-btn variant="" (clicked)="resendCode()">
              {{ t('hd.cs.actions.requestCodeAgain') }}
            </sa-btn>
          }
          <sa-btn variant="primary" color="success" [loading]="submitting()" (clicked)="submit()">
            {{ awaitingCode() ? t('hd.cs.actions.confirm') : t('hd.cs.actions.requestCode') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class FranchiseModal {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CustomerSuccessApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject<FranchiseData>(DIALOG_DATA);

  protected readonly submitting = signal(false);
  protected readonly awaitingCode = signal(false);

  /**
   * What went wrong, when it was not a field.
   *
   * This flow refuses for reasons that are not validation — an unknown
   * company code, a code already redeemed, a company that is already a
   * franchise — and swallowing the error left the modal sitting there as
   * though the button had not been pressed.
   */
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly form = this.fb.group({
    register: this.fb.control('', Validators.required),
    code: this.fb.control(''),
  });

  protected submit(): void {
    if (this.submitting()) return;

    const code = this.form.get('code')!;
    if (this.awaitingCode() && !code.value.trim()) {
      code.markAsTouched();
      return;
    }
    if (this.form.get('register')!.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const register = this.form.getRawValue().register.trim();
    this.submitting.set(true);
    this.errorMessage.set(null);

    const request = this.awaitingCode()
      ? this.api.confirmFranchise(this.data.registerUuid, { register, code: code.value.trim() })
      : this.api.attachFranchise(this.data.registerUuid, { register });

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.submitting.set(false);
        if (this.awaitingCode()) {
          this.toast('hd.cs.actions.franchiseAttached', 'circle-check');
          this.dialogRef.close(true);
        } else {
          this.awaitingCode.set(true);
          this.toast('hd.cs.actions.codeSent', 'mail');
        }
      },
      error: (error: unknown) => {
        this.submitting.set(false);

        if (error instanceof ApiValidationError) {
          // 422 keys land on the field that caused them; anything the form
          // has no control for is shown above it rather than lost.
          applyServerErrors(this.form, error);
          const formLevel = this.form.errors?.['server'];
          this.errorMessage.set(typeof formLevel === 'string' ? formLevel : null);
          return;
        }

        if (error instanceof ApiError) this.errorMessage.set(error.message);
      },
    });
  }

  /** Back to step one, for a code that never arrived. */
  protected resendCode(): void {
    this.awaitingCode.set(false);
    this.form.get('code')!.setValue('');
  }

  private toast(key: string, icon: string): void {
    this.toaster.show({ message: this.transloco.translate(key), icon, type: 'success' });
  }
}
